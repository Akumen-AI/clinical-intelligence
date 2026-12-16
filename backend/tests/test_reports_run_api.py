"""POST /reports/run: a report from explicit (edited) filters, no language model involved."""
import uuid
from datetime import datetime

from app.models.document import Document
from app.models.patient import Patient
from app.models.user import UserRole
from app.models.visit import Visit
from tests.test_patient_rbac_endpoints import db_session, get_auth_client  # noqa: F401  (fixture)


def _visits(db, department, dates):
    for d in dates:
        pid, doc = str(uuid.uuid4()), str(uuid.uuid4())
        db.add(Patient(patient_id=pid, mrn=f"MRN-{pid[:6]}", name="Report Patient"))
        db.add(Document(document_id=doc, patient_id=pid, filename="r.png", raw_uri="u/r.png", filetype="png", status="committed"))
        db.flush()
        db.add(Visit(patient_id=pid, document_id=doc, department=department, visit_date=datetime.fromisoformat(d)))
    db.commit()


def test_runs_edited_filters_with_grouping(db_session):  # noqa: F811
    dept = f"Ward-{uuid.uuid4().hex[:6]}"
    _visits(db_session, dept, ["2026-03-02", "2026-03-20", "2026-04-11"])
    admin = get_auth_client(db_session, UserRole.HOSPITAL_ADMIN)
    res = admin.post("/api/v1/reports/run", json={"filters": {"department": dept}, "group_by": "month"})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["resolved_filters"] == {"department": dept, "group_by": "month"}
    assert body["data"] == [{"label": "2026-03", "count": 2}, {"label": "2026-04", "count": 1}]
    assert body["chart_type"] == "line"


def test_unknown_keys_are_dropped_and_bad_values_refused(db_session):  # noqa: F811
    admin = get_auth_client(db_session, UserRole.HOSPITAL_ADMIN)
    ok = admin.post("/api/v1/reports/run", json={"filters": {"department": "X", "sql": "drop table"}})
    assert ok.status_code == 200
    assert "sql" not in ok.json()["resolved_filters"]
    assert admin.post("/api/v1/reports/run", json={"filters": {"date_from": "last tuesday"}}).status_code == 422
    assert admin.post("/api/v1/reports/run", json={"filters": {}, "group_by": "patient_name"}).status_code == 422


def test_only_report_roles_may_run(db_session):  # noqa: F811
    nurse = get_auth_client(db_session, UserRole.NURSE)
    assert nurse.post("/api/v1/reports/run", json={"filters": {}}).status_code == 403
