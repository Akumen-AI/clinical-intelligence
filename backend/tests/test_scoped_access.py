"""Department-head scoping, compliance audit visibility and disabled-account handling."""
import uuid
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.core.security import create_access_token, get_password_hash
from app.models.audit_log import AuditLogEntry
from app.models.patient import Patient
from app.models.user import User, UserRole
from app.models.visit import Visit
from tests.conftest import TestingSessionLocal


def _client_for(db, role, **attrs):
    user = User(id=uuid.uuid4(), email=f"{uuid.uuid4()}@test.clinic.org", role=role,
                patient_access=attrs.get("patient_access", []),
                department_access=attrs.get("department_access", []),
                password_hash=get_password_hash("correct-password"),
                is_active=attrs.get("is_active", True))
    db.add(user)
    db.commit()
    c = TestClient(app)
    c.headers.update({"Authorization": f"Bearer {create_access_token({'sub': str(user.id)})}"})
    return c, user


@pytest.fixture
def db():
    session = TestingSessionLocal()
    yield session
    session.close()


@pytest.fixture
def cardiology_patient(db):
    pid = str(uuid.uuid4())
    db.add(Patient(patient_id=pid, mrn=f"C-{pid[:6]}", name="Cardio Patient"))
    db.add(Visit(visit_id=str(uuid.uuid4()), patient_id=pid, department="Cardiology",
                 visit_date=datetime(2026, 8, 1, tzinfo=timezone.utc)))
    db.commit()
    return pid


def test_department_head_reads_notes_for_patient_in_own_department(db, cardiology_patient):
    client, _ = _client_for(db, UserRole.DEPARTMENT_HEAD, department_access=["Cardiology"])
    assert client.get(f"/api/v1/notes/{cardiology_patient}").status_code == 200


def test_department_head_denied_for_patient_outside_department(db, cardiology_patient):
    client, _ = _client_for(db, UserRole.DEPARTMENT_HEAD, department_access=["Oncology"])
    assert client.get(f"/api/v1/notes/{cardiology_patient}").status_code == 403


def test_department_head_cannot_write_notes(db, cardiology_patient):
    client, _ = _client_for(db, UserRole.DEPARTMENT_HEAD, department_access=["Cardiology"])
    res = client.post("/api/v1/notes", json={"patient_id": cardiology_patient, "content": "x"})
    assert res.status_code == 403


def test_department_head_sees_duplicate_flags_only_within_department(db, cardiology_patient):
    from app.models.patient_duplicate_flag import PatientDuplicateFlag
    other = str(uuid.uuid4())
    db.add(Patient(patient_id=other, mrn=f"O-{other[:6]}", name="Other Patient"))
    db.add(Visit(visit_id=str(uuid.uuid4()), patient_id=other, department="Oncology"))
    twin = str(uuid.uuid4())
    db.add(Patient(patient_id=twin, mrn=f"T-{twin[:6]}", name="Cardio Patient"))
    db.add(Visit(visit_id=str(uuid.uuid4()), patient_id=twin, department="Cardiology"))
    in_dept = PatientDuplicateFlag(id=str(uuid.uuid4()), patient_a_id=cardiology_patient, patient_b_id=twin, similarity_score=0.9, match_reasons=[])
    cross = PatientDuplicateFlag(id=str(uuid.uuid4()), patient_a_id=cardiology_patient, patient_b_id=other, similarity_score=0.9, match_reasons=[])
    db.add_all([in_dept, cross])
    db.commit()

    client, _ = _client_for(db, UserRole.DEPARTMENT_HEAD, department_access=["Cardiology"])
    ids = {f["id"] for f in client.get("/api/v1/duplicates").json()}
    assert str(in_dept.id) in ids
    assert str(cross.id) not in ids
    # Cannot reconcile a pair that includes a patient outside the department.
    assert client.post(f"/api/v1/duplicates/{cross.id}/ignore").status_code == 403


def test_compliance_sees_audit_log_entries(db):
    db.add(AuditLogEntry(actor_user_id=uuid.uuid4(), action_type="document_uploaded",
                         target_entity="document:x", patient_id=None))
    db.add(AuditLogEntry(actor_user_id=uuid.uuid4(), action_type="rag_query",
                         target_entity="patient:y", patient_id="y"))
    db.commit()
    client, _ = _client_for(db, UserRole.COMPLIANCE)
    res = client.get("/api/v1/audit-log")
    assert res.status_code == 200
    assert len(res.json()) >= 2


def test_inactive_user_cannot_log_in(db):
    _, user = _client_for(db, UserRole.NURSE, is_active=False)
    res = TestClient(app).post("/api/v1/auth/login", json={"email": user.email, "password": "correct-password"})
    assert res.status_code == 401
    assert res.json()["detail"] == "Incorrect email or password"


def test_disabled_user_cannot_refresh(db):
    _, user = _client_for(db, UserRole.NURSE)
    c = TestClient(app, base_url="https://testserver")
    assert c.post("/api/v1/auth/login", json={"email": user.email, "password": "correct-password"}).status_code == 200

    db_user = db.query(User).filter(User.id == user.id).first()
    db_user.is_active = False
    db.commit()

    res = c.post("/api/v1/auth/refresh")
    assert res.status_code == 401
    from app.models.refresh_token import RefreshToken
    db.expire_all()
    assert all(t.revoked for t in db.query(RefreshToken).filter(RefreshToken.user_id == user.id).all())


def test_threshold_readable_by_reviewers(db):
    client, _ = _client_for(db, UserRole.NURSE)
    assert client.get("/api/v1/review/config/threshold").status_code == 200
