"""User and access administration (hospital_admin only, via RBAC_MATRIX "/api/v1/admin").

Every change is audited. Disabling a user, changing their role or resetting their
password ends all of their sessions immediately.
"""
import uuid
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, ConfigDict, EmailStr
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.api.v1.auth import revoke_user_sessions
from app.core.passwords import generate_temporary_password
from app.core.security import get_password_hash
from app.database import get_db
from app.models.patient import Patient
from app.models.user import User, UserRole
from app.services import audit_service

router = APIRouter(prefix="/admin/users", tags=["User Administration"])


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: str
    role: UserRole
    is_active: bool
    patient_access: List[str]
    department_access: List[str]
    must_change_password: bool
    locked_until: Optional[datetime] = None
    created_at: datetime


class UserCreate(BaseModel):
    email: EmailStr
    role: UserRole
    department_access: List[str] = []
    patient_access: List[str] = []


class UserUpdate(BaseModel):
    role: Optional[UserRole] = None
    is_active: Optional[bool] = None
    department_access: Optional[List[str]] = None


class UserWithPassword(BaseModel):
    user: UserOut
    temporary_password: str


def _get(db: Session, user_id: uuid.UUID) -> User:
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="User not found.")
    return user


def _audit(db: Session, request: Request, action: str, user: User, rationale: str, patient_id: Optional[str] = None, context=None):
    audit_service.write_entry(
        db=db, actor_user_id=request.state.user.id, action_type=action,
        target_entity=f"user:{user.id}", patient_id=patient_id, outcome="success",
        rationale=rationale, context=context,
    )


def _check_patients_exist(db: Session, patient_ids: List[str]) -> None:
    if not patient_ids:
        return
    found = {pid for (pid,) in db.query(Patient.patient_id).filter(Patient.patient_id.in_(patient_ids)).all()}
    missing = sorted(set(patient_ids) - found)
    if missing:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Unknown patient(s): {', '.join(missing)}")


@router.get("", response_model=List[UserOut])
def list_users(
    response: Response,
    search: Optional[str] = None,
    role: Optional[UserRole] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    """Users, newest first. Total in ``X-Total-Count``."""
    query = db.query(User)
    if search:
        query = query.filter(User.email.ilike(f"%{search}%"))
    if role:
        query = query.filter(User.role == role)
    response.headers["X-Total-Count"] = str(query.count())
    return query.order_by(User.created_at.desc()).offset(skip).limit(limit).all()


@router.get("/{user_id}", response_model=UserOut)
def get_user(user_id: uuid.UUID, db: Session = Depends(get_db)):
    return _get(db, user_id)


@router.post("", response_model=UserWithPassword, status_code=status.HTTP_201_CREATED)
def create_user(payload: UserCreate, request: Request, db: Session = Depends(get_db)):
    """Create a user with a one-time temporary password (shown once; must be changed at first login)."""
    if db.query(User).filter(User.email == payload.email).first():
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A user with this email already exists.")
    _check_patients_exist(db, payload.patient_access)
    temp = generate_temporary_password()
    user = User(
        email=payload.email, role=payload.role, password_hash=get_password_hash(temp),
        patient_access=sorted(set(payload.patient_access)), department_access=sorted(set(payload.department_access)),
        must_change_password=True, is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    _audit(db, request, "user_created", user, f"Created {payload.role.value} account",
           context={"role": payload.role.value, "patients": len(user.patient_access),
                    "departments": user.department_access})
    return UserWithPassword(user=UserOut.model_validate(user), temporary_password=temp)


@router.patch("/{user_id}", response_model=UserOut)
def update_user(user_id: uuid.UUID, payload: UserUpdate, request: Request, db: Session = Depends(get_db)):
    user = _get(db, user_id)
    is_self = str(user.id) == str(request.state.user.id)
    changes = {}
    end_sessions = False

    if payload.role is not None and payload.role != user.role:
        if is_self:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot change your own role.")
        changes["role"] = {"from": user.role.value, "to": payload.role.value}
        user.role = payload.role
        end_sessions = True
    if payload.is_active is not None and payload.is_active != user.is_active:
        if is_self and not payload.is_active:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="You cannot disable your own account.")
        changes["is_active"] = payload.is_active
        user.is_active = payload.is_active
        end_sessions = end_sessions or not payload.is_active
    if payload.department_access is not None:
        new = sorted(set(payload.department_access))
        if new != sorted(user.department_access or []):
            changes["department_access"] = new
            user.department_access = new

    if not changes:
        return user
    if end_sessions:
        revoke_user_sessions(db, user.id)
    db.commit()
    db.refresh(user)
    action = "user_role_changed" if "role" in changes else (
        "user_deactivated" if changes.get("is_active") is False else "user_updated")
    _audit(db, request, action, user, f"Updated user: {', '.join(changes)}", context=changes)
    return user


@router.post("/{user_id}/reset-password", response_model=UserWithPassword)
def reset_password(user_id: uuid.UUID, request: Request, db: Session = Depends(get_db)):
    """Issue a new temporary password, end all sessions, force a change at next login."""
    user = _get(db, user_id)
    temp = generate_temporary_password()
    user.password_hash = get_password_hash(temp)
    user.must_change_password = True
    user.failed_login_count = 0
    user.locked_until = None
    revoke_user_sessions(db, user.id)
    db.commit()
    db.refresh(user)
    _audit(db, request, "user_password_reset", user, "Admin reset password; sessions revoked")
    return UserWithPassword(user=UserOut.model_validate(user), temporary_password=temp)


@router.post("/{user_id}/unlock", response_model=UserOut)
def unlock_user(user_id: uuid.UUID, request: Request, db: Session = Depends(get_db)):
    user = _get(db, user_id)
    user.locked_until = None
    user.failed_login_count = 0
    db.commit()
    db.refresh(user)
    _audit(db, request, "user_unlocked", user, "Admin cleared login lockout")
    return user


@router.post("/{user_id}/patients/{patient_id}", response_model=UserOut)
def grant_patient_access(user_id: uuid.UUID, patient_id: str, request: Request, db: Session = Depends(get_db)):
    user = _get(db, user_id)
    _check_patients_exist(db, [patient_id])
    if patient_id not in (user.patient_access or []):
        user.patient_access = sorted(set(user.patient_access or []) | {patient_id})
        db.commit()
        db.refresh(user)
        _audit(db, request, "patient_access_granted", user, "Granted access to patient", patient_id=patient_id)
    return user


@router.delete("/{user_id}/patients/{patient_id}", response_model=UserOut)
def revoke_patient_access(user_id: uuid.UUID, patient_id: str, request: Request, db: Session = Depends(get_db)):
    user = _get(db, user_id)
    if patient_id in (user.patient_access or []):
        user.patient_access = [p for p in user.patient_access if p != patient_id]
        db.commit()
        db.refresh(user)
        _audit(db, request, "patient_access_revoked", user, "Revoked access to patient", patient_id=patient_id)
    return user

