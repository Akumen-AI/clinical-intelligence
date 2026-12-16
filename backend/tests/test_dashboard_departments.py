"""GET /dashboards/departments: the department filter options, scoped to the caller."""
from uuid import uuid4

from fastapi.testclient import TestClient

from app.core.security import create_access_token, get_password_hash
from app.main import app
from app.models.department import Department
from app.models.patient import Patient
from app.models.user import User, UserRole
from app.models.visit import Visit
from tests.test_patient_rbac_endpoints import db_session  # noqa: F401  (fixture)


def _client(db, role, department_access=None):
    user_id = uuid4()
    email = f"{user_id}@example.com"
    db.add(User(id=user_id, email=email, password_hash=get_password_hash("testpassword123"),
                role=role, patient_access=[], department_access=department_access or []))
    db.commit()
    token = create_access_token(data={"sub": str(user_id), "role": role.value, "email": email})
    client = TestClient(app)
    client.headers.update({"Authorization": f"Bearer {token}"})
    return client


def _seed(db):
    suffix = uuid4().hex[:6]
    configured, visited = f"Configured-{suffix}", f"Visited-{suffix}"
    patient_id = str(uuid4())
    db.add(Department(name=configured))
    db.add(Patient(patient_id=patient_id, mrn=f"MRN-{suffix}", name="Dept Patient"))
    db.commit()
    db.add(Visit(patient_id=patient_id, department=visited))
    db.commit()
    return configured, visited


def test_admin_sees_configured_and_visited_departments(db_session):  # noqa: F811
    configured, visited = _seed(db_session)
    res = _client(db_session, UserRole.HOSPITAL_ADMIN).get("/api/v1/dashboards/departments")
    assert res.status_code == 200
    body = res.json()
    assert body["can_view_all"] is True
    assert configured in body["departments"] and visited in body["departments"]
    assert body["departments"] == sorted(body["departments"])


def test_department_head_sees_only_own_departments(db_session):  # noqa: F811
    configured, _ = _seed(db_session)
    res = _client(db_session, UserRole.DEPARTMENT_HEAD, ["Cardiology"]).get("/api/v1/dashboards/departments")
    assert res.status_code == 200
    assert res.json() == {"departments": ["Cardiology"], "can_view_all": False}


def test_other_roles_denied(db_session):  # noqa: F811
    for role in (UserRole.NURSE, UserRole.DOCTOR, UserRole.COMPLIANCE, UserRole.IT):
        res = _client(db_session, role).get("/api/v1/dashboards/departments")
        assert res.status_code == 403, role
