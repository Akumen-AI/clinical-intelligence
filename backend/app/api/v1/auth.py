"""Authentication: login, refresh rotation, logout, profile, password change.

Sessions are cookie based (HttpOnly access + refresh tokens, plus a readable CSRF token
for the double-submit check in ``app/core/csrf.py``). See docs/security.md.
"""
import secrets
import uuid
from datetime import datetime, timezone, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, status, Response, Request
from pydantic import BaseModel, EmailStr
from sqlalchemy.orm import Session
from jose import jwt, JWTError

from app.database import get_db
from app.models.user import User
from app.models.refresh_token import RefreshToken
from app.core.security import (
    verify_password,
    get_password_hash,
    create_access_token,
    create_refresh_token,
    get_current_user,
    SECRET_KEY,
    ALGORITHM,
    REFRESH_TOKEN_EXPIRE_DAYS,
    ACCESS_TOKEN_EXPIRE_MINUTES,
)
from app.core.passwords import PasswordPolicyError, validate_password
from app.config import settings
from app.core.rate_limit import limiter
from app.services import audit_service

router = APIRouter()

# Valid bcrypt hash of "dummy": verified for unknown accounts so timing does not leak
# which emails exist.
_DUMMY_HASH = "$2b$12$IC/WyYgxqoDCjM0icEJTpuRJgI3p1NHdenjjl6Z8s6zBxbGawN2ce"
_GENERIC_LOGIN_ERROR = "Incorrect email or password"

CSRF_COOKIE = "csrf_token"


def _cookie_options() -> dict:
    return dict(secure=settings.COOKIE_SECURE, samesite="lax", path="/")


def _set_auth_cookies(response: Response, access_token: str, refresh_token: str) -> None:
    """Issue HttpOnly auth cookies and a readable CSRF token (double-submit)."""
    opts = _cookie_options()
    refresh_age = REFRESH_TOKEN_EXPIRE_DAYS * 24 * 60 * 60
    response.set_cookie("access_token", access_token, max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60, httponly=True, **opts)
    response.set_cookie("refresh_token", refresh_token, max_age=refresh_age, httponly=True, **opts)
    response.set_cookie(CSRF_COOKIE, secrets.token_urlsafe(32), max_age=refresh_age, httponly=False, **opts)


def _clear_auth_cookies(response: Response) -> None:
    for name in ("access_token", "refresh_token", CSRF_COOKIE):
        response.delete_cookie(name, path="/")


def revoke_user_sessions(db: Session, user_id) -> int:
    """Revoke every refresh token of a user (logout everywhere). Caller commits."""
    return db.query(RefreshToken).filter(
        RefreshToken.user_id == user_id, RefreshToken.revoked.is_(False)
    ).update({"revoked": True}, synchronize_session=False)


def _issue_session(db: Session, response: Response, user: User) -> None:
    payload = {"sub": str(user.id)}
    access_token = create_access_token(payload)
    refresh_token, jti = create_refresh_token(payload)
    db.add(RefreshToken(
        user_id=user.id,
        token_jti=jti,
        expires_at=datetime.now(timezone.utc) + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS),
    ))
    db.commit()
    _set_auth_cookies(response, access_token, refresh_token)


def _aware(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is not None and dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    message: str = "Authenticated successfully"


@router.post("/login", response_model=TokenResponse)
@limiter.limit("5/minute")
def login(login_data: LoginRequest, response: Response, request: Request, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == login_data.email).first()
    now = datetime.now(timezone.utc)

    if not user or not user.password_hash:
        verify_password(login_data.password, _DUMMY_HASH)
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=_GENERIC_LOGIN_ERROR)

    locked = _aware(user.locked_until) is not None and _aware(user.locked_until) > now
    password_ok = verify_password(login_data.password, user.password_hash)

    # Locked, disabled and wrong-password all look identical to the caller.
    if locked or not password_ok or not user.is_active:
        if not locked and not password_ok:
            user.failed_login_count = (user.failed_login_count or 0) + 1
            if user.failed_login_count >= settings.LOGIN_MAX_FAILED_ATTEMPTS:
                user.locked_until = now + timedelta(minutes=settings.LOGIN_LOCKOUT_MINUTES)
                user.failed_login_count = 0
                db.commit()
                audit_service.write_entry(
                    db=db, actor_user_id=user.id, action_type="account_locked",
                    target_entity=f"user:{user.id}", patient_id=None, outcome="success",
                    rationale=f"Locked for {settings.LOGIN_LOCKOUT_MINUTES} min after repeated failed logins",
                )
            else:
                db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=_GENERIC_LOGIN_ERROR)

    user.failed_login_count = 0
    user.locked_until = None
    _issue_session(db, response, user)
    return TokenResponse()


@router.post("/refresh", response_model=TokenResponse)
def refresh(request: Request, response: Response, db: Session = Depends(get_db)):
    token = request.cookies.get("refresh_token")
    if not token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="No refresh token")

    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
    except JWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Could not validate credentials")
    if payload.get("type") != "refresh" or not payload.get("sub") or not payload.get("jti"):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid token payload")

    db_token = db.query(RefreshToken).filter(RefreshToken.token_jti == payload["jti"]).first()
    if not db_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token not found")

    if db_token.revoked:
        # Reuse of a rotated token: treat as theft and end every session of this user.
        revoke_user_sessions(db, db_token.user_id)
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token revoked")

    if _aware(db_token.expires_at) < datetime.now(timezone.utc):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token expired")

    db_user = db.query(User).filter(User.id == db_token.user_id).first()
    if not db_user or not db_user.is_active:
        revoke_user_sessions(db, db_token.user_id)
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found or disabled")

    db_token.revoked = True  # rotation
    _issue_session(db, response, db_user)
    return TokenResponse()


@router.post("/logout", response_model=TokenResponse)
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    token = request.cookies.get("refresh_token")
    if token:
        try:
            jti = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM]).get("jti")
            if jti:
                db.query(RefreshToken).filter(RefreshToken.token_jti == jti).update({"revoked": True})
                db.commit()
        except JWTError:
            pass
    _clear_auth_cookies(response)
    return TokenResponse(message="Logged out")


class UserProfileResponse(BaseModel):
    id: str
    email: str
    role: str
    patient_access: list[str]
    department_access: list[str] = []
    must_change_password: bool = False


@router.get("/me", response_model=UserProfileResponse)
def get_me(current_user=Depends(get_current_user)):
    # get_current_user reloads the user from the database on every request.
    return UserProfileResponse(
        id=str(current_user.id),
        email=current_user.email,
        role=current_user.role,
        patient_access=current_user.patient_access,
        department_access=current_user.department_access,
        must_change_password=current_user.must_change_password,
    )


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str


@router.post("/change-password", response_model=TokenResponse)
def change_password(
    payload: ChangePasswordRequest,
    response: Response,
    current_user=Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Change your own password. Ends every other session and issues a fresh one."""
    user = db.query(User).filter(User.id == current_user.id).first()
    if not user or not user.password_hash or not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Current password is incorrect.")
    if payload.new_password == payload.current_password:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="New password must differ from the current one.")
    try:
        validate_password(payload.new_password, user.email)
    except PasswordPolicyError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc))

    user.password_hash = get_password_hash(payload.new_password)
    user.must_change_password = False
    user.password_changed_at = datetime.now(timezone.utc)
    revoke_user_sessions(db, user.id)
    db.commit()
    audit_service.write_entry(
        db=db, actor_user_id=user.id, action_type="password_changed",
        target_entity=f"user:{user.id}", patient_id=None, outcome="success",
        rationale="User changed their own password; other sessions revoked",
    )
    _issue_session(db, response, user)
    return TokenResponse(message="Password changed")
