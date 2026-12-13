"""Admin user and access management (/api/v1/admin/users)."""
import uuid

from fastapi.testclient import TestClient

from app.main import app
from app.models.audit_log import AuditLogEntry
from app.models.patient import Patient
from app.models.refresh_token import RefreshToken
from tests.conftest import TestingSessionLocal


def _patient(db):
    pid = str(uuid.uuid4())
    db.add(Patient(patient_id=pid, mrn=f"A-{pid[:6]}", name="Access Patient"))
    db.commit()
    return pid


def _audit_actions(db):
    return {a for (a,) in db.query(AuditLogEntry.action_type).all()}


def test_only_admins_can_manage_users(client_as):
    for role in ("doctor", "nurse", "compliance", "it", "department_head"):
        assert client_as(role).get("/api/v1/admin/users").status_code == 403


def test_create_user_then_first_login_forces_password_change(client):
    db = TestingSessionLocal()
    pid = _patient(db)
    r = client.post("/api/v1/admin/users", json={"email": "new.nurse@example.com", "role": "nurse", "patient_access": [pid]})
    assert r.status_code == 201
    body = r.json()
    temp, user_id = body["temporary_password"], body["user"]["id"]
    assert body["user"]["must_change_password"] is True and body["user"]["patient_access"] == [pid]

    c = TestClient(app, base_url="https://testserver")
    assert c.post("/api/v1/auth/login", json={"email": "new.nurse@example.com", "password": temp}).status_code == 200
    assert c.get(f"/api/v1/patients/{pid}").status_code == 403  # must change password first
    csrf = {"X-CSRF-Token": c.cookies["csrf_token"]}
    assert c.post("/api/v1/auth/change-password", headers=csrf,
                  json={"current_password": temp, "new_password": "Nurse-Chosen-Passphrase-7"}).status_code == 200
    assert c.get(f"/api/v1/patients/{pid}").status_code == 200  # granted patient now visible
    assert {"user_created", "password_changed"} <= _audit_actions(db)
    assert client.get(f"/api/v1/admin/users/{user_id}").json()["must_change_password"] is False
    db.close()


def test_duplicate_email_and_unknown_patient_are_rejected(client):
    client.post("/api/v1/admin/users", json={"email": "dup@example.com", "role": "doctor"})
    assert client.post("/api/v1/admin/users", json={"email": "dup@example.com", "role": "doctor"}).status_code == 409
    assert client.post("/api/v1/admin/users", json={"email": "x@example.com", "role": "doctor",
                                                    "patient_access": ["missing"]}).status_code == 404


def test_grant_and_revoke_patient_access_is_audited(client):
    db = TestingSessionLocal()
    pid = _patient(db)
    uid = client.post("/api/v1/admin/users", json={"email": "doc@example.com", "role": "doctor"}).json()["user"]["id"]
    assert client.post(f"/api/v1/admin/users/{uid}/patients/{pid}").json()["patient_access"] == [pid]
    assert client.delete(f"/api/v1/admin/users/{uid}/patients/{pid}").json()["patient_access"] == []
    granted = db.query(AuditLogEntry).filter(AuditLogEntry.action_type == "patient_access_granted").one()
    assert granted.patient_id == pid
    assert "patient_access_revoked" in _audit_actions(db)
    db.close()


def test_disable_and_role_change_end_sessions(client):
    r = client.post("/api/v1/admin/users", json={"email": "victim@example.com", "role": "nurse"}).json()
    uid, temp = r["user"]["id"], r["temporary_password"]
    c = TestClient(app, base_url="https://testserver")
    c.post("/api/v1/auth/login", json={"email": "victim@example.com", "password": temp})
    assert client.patch(f"/api/v1/admin/users/{uid}", json={"is_active": False}).json()["is_active"] is False
    db = TestingSessionLocal()
    assert all(t.revoked for t in db.query(RefreshToken).filter(RefreshToken.user_id == uuid.UUID(uid)).all())
    db.close()
    assert c.post("/api/v1/auth/refresh").status_code == 401


def test_admin_cannot_lock_themselves_out(client):
    me = client.get("/api/v1/auth/me").json()["id"]
    assert client.patch(f"/api/v1/admin/users/{me}", json={"is_active": False}).status_code == 400
    assert client.patch(f"/api/v1/admin/users/{me}", json={"role": "nurse"}).status_code == 400


def test_reset_password_and_unlock(client):
    uid = client.post("/api/v1/admin/users", json={"email": "forgot@example.com", "role": "nurse"}).json()["user"]["id"]
    r = client.post(f"/api/v1/admin/users/{uid}/reset-password")
    assert r.status_code == 200 and len(r.json()["temporary_password"]) >= 12
    assert client.post(f"/api/v1/admin/users/{uid}/unlock").status_code == 200


def test_list_is_paginated_with_total(client):
    for i in range(3):
        client.post("/api/v1/admin/users", json={"email": f"list{i}@example.com", "role": "it"})
    r = client.get("/api/v1/admin/users", params={"role": "it", "limit": 2})
    assert r.status_code == 200 and len(r.json()) == 2 and r.headers["X-Total-Count"] == "3"
