"""CSRF double-submit, account lockout, short-lived tokens and forced password change."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from jose import jwt

from app.core.security import ALGORITHM, SECRET_KEY, get_password_hash
from app.main import app
from app.models.audit_log import AuditLogEntry
from app.models.user import User, UserRole
from tests.conftest import TestingSessionLocal

PASSWORD = "Correct-Horse-Battery-9"


@pytest.fixture
def account():
    db = TestingSessionLocal()
    user = User(id=uuid.uuid4(), email=f"{uuid.uuid4().hex[:8]}@example.com", role=UserRole.HOSPITAL_ADMIN,
                password_hash=get_password_hash(PASSWORD))
    db.add(user)
    db.commit()
    email, uid = user.email, user.id
    db.close()
    return email, uid


def _login(email, password=PASSWORD):
    c = TestClient(app, base_url="https://testserver")
    return c, c.post("/api/v1/auth/login", json={"email": email, "password": password})


def test_cookie_session_needs_csrf_header_for_state_changes(account):
    c, r = _login(account[0])
    assert r.status_code == 200 and c.cookies.get("csrf_token")
    body = {"threshold": 0.8}
    assert c.put("/api/v1/review/config/threshold", json=body).status_code == 403
    assert c.put("/api/v1/review/config/threshold", json=body, headers={"X-CSRF-Token": "forged"}).status_code == 403
    ok = c.put("/api/v1/review/config/threshold", json=body, headers={"X-CSRF-Token": c.cookies["csrf_token"]})
    assert ok.status_code == 200
    # Reads are never blocked.
    assert c.get("/api/v1/auth/me").status_code == 200


def test_bearer_requests_are_not_subject_to_csrf(client):
    assert client.put("/api/v1/review/config/threshold", json={"threshold": 0.8}).status_code == 200


def test_access_token_is_short_lived(account):
    c, _ = _login(account[0])
    claims = jwt.decode(c.cookies["access_token"], SECRET_KEY, algorithms=[ALGORITHM])
    lifetime = claims["exp"] - datetime.now(timezone.utc).timestamp()
    assert 0 < lifetime <= 15 * 60 + 5


def test_lockout_after_repeated_failures(account):
    email, uid = account
    for _ in range(5):
        assert _login(email, "wrong-password-xx")[1].status_code == 401
    # Correct password is refused while locked, with the same generic message.
    _, r = _login(email)
    assert r.status_code == 401 and r.json()["detail"] == "Incorrect email or password"
    db = TestingSessionLocal()
    assert db.query(AuditLogEntry).filter(AuditLogEntry.action_type == "account_locked",
                                          AuditLogEntry.target_entity == f"user:{uid}").count() == 1
    # Once the lock expires the account works again.
    db.query(User).filter(User.id == uid).update({"locked_until": datetime.now(timezone.utc) - timedelta(minutes=1)})
    db.commit()
    db.close()
    assert _login(email)[1].status_code == 200


def test_forced_password_change_blocks_everything_but_auth(account):
    email, uid = account
    db = TestingSessionLocal()
    db.query(User).filter(User.id == uid).update({"must_change_password": True})
    db.commit()
    db.close()
    c, r = _login(email)
    assert r.status_code == 200
    me = c.get("/api/v1/auth/me").json()
    assert me["must_change_password"] is True
    assert c.get("/api/v1/patients").status_code == 403
    csrf = {"X-CSRF-Token": c.cookies["csrf_token"]}
    weak = c.post("/api/v1/auth/change-password", json={"current_password": PASSWORD, "new_password": "short"}, headers=csrf)
    assert weak.status_code == 422
    good = c.post("/api/v1/auth/change-password",
                  json={"current_password": PASSWORD, "new_password": "A-much-better-passphrase-42"}, headers=csrf)
    assert good.status_code == 200
    assert c.get("/api/v1/patients").status_code == 200
