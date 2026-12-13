"""Scheduled reports API and runner (FR-29)."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.models.document import Document
from app.models.patient import Patient
from app.models.report_run import ReportRun
from app.models.scheduled_report import ScheduledReport
from app.models.visit import Visit
from app.tasks.report_tasks import run_scheduled_reports
from tests.conftest import TestingSessionLocal


@pytest.fixture
def visits():
    """Two committed visits in different departments."""
    db = TestingSessionLocal()
    ids = {}
    for dept in ("Cardiology", "Oncology"):
        pid, did = str(uuid.uuid4()), str(uuid.uuid4())
        db.add(Patient(patient_id=pid, mrn=f"R-{pid[:6]}", name=f"{dept} patient"))
        db.add(Document(document_id=did, patient_id=pid, filename="r.pdf", raw_uri="uploads/r.pdf",
                        filetype="pdf", status="committed"))
        db.flush()
        db.add(Visit(visit_id=str(uuid.uuid4()), patient_id=pid, document_id=did, department=dept,
                     visit_date=datetime(2026, 8, 1, tzinfo=timezone.utc)))
        ids[dept] = pid
    db.commit()
    db.close()
    return ids


def _create(c, fmt="csv", schedule="0 7 * * 1"):
    return c.post("/api/v1/reports/schedules", json={"title": "Weekly census", "filters": {}, "schedule": schedule,
                                                     "output_format": fmt})


def test_create_validates_cron_frequency_and_filters(client):
    assert _create(client, schedule="not cron").status_code == 422
    assert _create(client, schedule="* * * * *").status_code == 422  # more often than hourly
    bad = client.post("/api/v1/reports/schedules", json={"title": "x", "filters": {"sql": "drop"}, "schedule": "0 7 * * *"})
    assert bad.status_code == 422
    ok = _create(client)
    assert ok.status_code == 201
    nxt = datetime.fromisoformat(ok.json()["next_run_at"])
    assert nxt.weekday() == 0 and nxt.hour == 7  # next Monday 07:00 UTC


@pytest.mark.parametrize("fmt,magic", [("csv", b"\xef\xbb\xbfReport"), ("xlsx", b"PK"), ("pdf", b"%PDF")])
def test_due_schedule_produces_a_downloadable_file(client, visits, fmt, magic):
    sid = _create(client, fmt=fmt).json()["id"]
    db = TestingSessionLocal()
    db.query(ScheduledReport).filter(ScheduledReport.id == sid).update(
        {"next_run_at": datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=1)})
    db.commit()
    db.close()
    assert run_scheduled_reports.delay().get()["ran"] >= 1
    runs = client.get("/api/v1/reports/runs", params={"schedule_id": sid}).json()
    assert runs and runs[0]["status"] == "success" and runs[0]["row_count"] == 2
    f = client.get(f"/api/v1/reports/runs/{runs[0]['id']}/file")
    assert f.status_code == 200 and f.content.startswith(magic)
    # The next run moved forward to the following cron slot.
    assert datetime.fromisoformat(client.get("/api/v1/reports/schedules").json()[0]["next_run_at"]) > datetime.now(timezone.utc).replace(tzinfo=None)


def test_schedule_runs_in_the_owners_scope(client_as, visits):
    head = client_as("department_head", department_access=["Cardiology"])
    sid = _create(head).json()["id"]
    head.post(f"/api/v1/reports/schedules/{sid}/run")
    runs = head.get("/api/v1/reports/runs", params={"schedule_id": sid}).json()
    assert runs[0]["status"] == "success" and runs[0]["row_count"] == 1  # Cardiology only


def test_other_users_cannot_see_or_download_schedules(client_as, visits):
    doctor = client_as("doctor")
    sid = _create(doctor).json()["id"]
    doctor.post(f"/api/v1/reports/schedules/{sid}/run")
    run_id = doctor.get("/api/v1/reports/runs").json()[0]["id"]
    other = client_as("doctor", email="other.doctor@test.clinic.org")
    assert other.get("/api/v1/reports/schedules").json() == []
    assert other.get(f"/api/v1/reports/runs/{run_id}/file").status_code == 404
    assert other.delete(f"/api/v1/reports/schedules/{sid}").status_code == 404
    assert client_as("nurse").get("/api/v1/reports/schedules").status_code == 403


def test_disabled_owner_deactivates_schedule(client, visits):
    from app.models.user import User
    sid = _create(client).json()["id"]
    db = TestingSessionLocal()
    sched = db.query(ScheduledReport).filter(ScheduledReport.id == sid).one()
    db.query(User).filter(User.id == uuid.UUID(sched.user_id)).update({"is_active": False})
    db.query(ScheduledReport).filter(ScheduledReport.id == sid).update({"next_run_at": datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=1)})
    db.commit()
    run_scheduled_reports.delay()
    db.expire_all()
    sched = db.query(ScheduledReport).filter(ScheduledReport.id == sid).one()
    assert sched.is_active is False and "disabled" in sched.failure_state
    assert db.query(ReportRun).filter(ReportRun.schedule_id == sid).one().status == "failed"
    db.close()


def test_delete_removes_schedule_runs_and_files(client, visits):
    import os
    from app.utils.paths import resolve_storage_path
    sid = _create(client).json()["id"]
    client.post(f"/api/v1/reports/schedules/{sid}/run")
    db = TestingSessionLocal()
    path = resolve_storage_path(db.query(ReportRun).filter(ReportRun.schedule_id == sid).one().file_uri)
    db.close()
    assert os.path.exists(path)
    assert client.delete(f"/api/v1/reports/schedules/{sid}").status_code == 204
    assert not os.path.exists(path)
