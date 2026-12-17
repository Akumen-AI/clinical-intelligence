"""Record quality (duplicates, completeness) and compliance (audit, corrections) screens' API."""
import uuid
from datetime import datetime, timezone

from app.models.audit_log import AuditLogEntry
from app.models.clinical_entities import Medication
from app.models.correction_log import CorrectionLog
from app.models.document import Document
from app.models.extracted_field import ExtractedField
from app.models.patient import Patient
from app.models.patient_duplicate_flag import PatientDuplicateFlag
from app.models.visit import Visit
from tests.conftest import TestingSessionLocal


def _tag():
    return uuid.uuid4().hex[:8]


def _pair(department=None):
    """Two near-identical patients, a pending flag between them, and one medication on B."""
    db = TestingSessionLocal()
    a, b = str(uuid.uuid4()), str(uuid.uuid4())
    doc_id, field_id = str(uuid.uuid4()), str(uuid.uuid4())
    db.add_all([
        Patient(patient_id=a, name="Maria Lopez", dob="1970-02-03", sex="F", mrn="MRN700001", status="active"),
        Patient(patient_id=b, name="Maria  Lopes", dob="1970-02-03", sex="F", mrn="MRN700999", status="active"),
        Document(document_id=doc_id, filename="m.pdf", raw_uri="uploads/m.pdf", filetype="pdf", status="verified", patient_id=b),
        ExtractedField(field_id=field_id, document_id=doc_id, field_name="medication", raw_value="Metformin 500 mg",
                       confidence_score=0.9, verification_status="verified"),
    ])
    db.flush()
    db.add(Medication(patient_id=b, source_field_id=field_id, raw_text="Metformin 500 mg"))
    if department:
        db.add_all([
            Visit(patient_id=a, department=department, visit_date=datetime(2026, 1, 5)),
            Visit(patient_id=b, department=department, visit_date=datetime(2026, 1, 6)),
        ])
    flag = PatientDuplicateFlag(id=uuid.uuid4(), patient_a_id=a, patient_b_id=b, similarity_score=0.93,
                                match_reasons=["name", "dob", "partial_id"], status="pending")
    db.add(flag)
    db.commit()
    flag_id = str(flag.id)
    db.close()
    return flag_id, a, b


# --- Duplicates -----------------------------------------------------------------------------

def test_duplicate_detail_compares_both_records_and_counts_what_moves(client_as):
    flag_id, a, b = _pair()
    admin = client_as("hospital_admin")
    resp = admin.get(f"/api/v1/duplicates/{flag_id}")
    assert resp.status_code == 200
    body = resp.json()
    assert body["patient_a"]["name"] == "Maria Lopez"
    assert body["patient_b"]["records"]["medications"] == 1
    assert "diagnoses" not in body["patient_b"]["records"]  # AC-3: never read
    assert body["comparison"] == {"name": "similar", "dob": "same", "sex": "same", "mrn": "similar"}

    listed = admin.get("/api/v1/duplicates").json()
    item = next(f for f in listed if f["id"] == flag_id)
    assert item["patient_b"]["mrn"] == "MRN700999"


def test_duplicate_detail_needs_access_to_both_patients(client_as):
    flag_id, a, _ = _pair()
    doctor = client_as("doctor", patient_access=[a])
    assert doctor.get(f"/api/v1/duplicates/{flag_id}").status_code == 403


def test_not_a_duplicate_records_the_reason_and_cannot_be_repeated(client_as):
    flag_id, a, b = _pair()
    admin = client_as("hospital_admin")
    resp = admin.post(f"/api/v1/duplicates/{flag_id}/ignore", json={"reason": "Twins, different first names on ID"})
    assert resp.status_code == 200
    assert resp.json()["status"] == "ignored"
    db = TestingSessionLocal()
    entry = db.query(AuditLogEntry).filter(AuditLogEntry.target_entity == f"duplicate_flag:{flag_id}").first()
    db.close()
    assert "Twins, different first names on ID" in entry.rationale

    assert admin.post(f"/api/v1/duplicates/{flag_id}/ignore").status_code == 409
    assert admin.post(f"/api/v1/duplicates/{flag_id}/merge", json={"keep_patient_id": a}).status_code == 409


def test_merge_then_merge_again_is_refused(client_as):
    flag_id, a, b = _pair()
    admin = client_as("hospital_admin")
    assert admin.post(f"/api/v1/duplicates/{flag_id}/merge", json={"keep_patient_id": a}).status_code == 200
    assert admin.post(f"/api/v1/duplicates/{flag_id}/merge", json={"keep_patient_id": b}).status_code == 409


# --- Completeness ---------------------------------------------------------------------------

def test_completeness_overview_lists_gaps_for_the_department(client_as):
    dept = f"Ward {_tag()}"
    _, a, b = _pair(department=dept)
    admin = client_as("hospital_admin")
    checklists = admin.get("/api/v1/completeness/checklists").json()
    assert {c["id"] for c in checklists} >= {"general", "respiratory"}

    resp = admin.get("/api/v1/completeness/overview", params={"department": dept, "complaint_type": "general"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["enabled"] is True
    assert body["patients_checked"] == 2
    # B has a medication on record, so A is missing more and comes first.
    assert [p["patient_id"] for p in body["patients"]] == [a, b]
    assert "Current medications" in body["patients"][0]["missing_fields"]
    assert "Current medications" not in body["patients"][1]["missing_fields"]
    counts = {g["label"]: g["count"] for g in body["missing_by_field"]}
    assert counts["Current medications"] == 1
    assert counts["Onset date"] == 2


def test_completeness_overview_access(client_as):
    dept = f"Ward {_tag()}"
    _pair(department=dept)
    params = {"department": dept}
    assert client_as("doctor").get("/api/v1/completeness/overview", params=params).status_code == 403
    assert client_as("department_head", department_access=["Elsewhere"], email=f"head-{_tag()}@test.clinic.org").get("/api/v1/completeness/overview", params=params).status_code == 403
    head = client_as("department_head", department_access=[dept])
    assert head.get("/api/v1/completeness/overview", params=params).json()["patients_checked"] == 2


def test_turning_completeness_off_by_department_name(client_as):
    dept = f"Ward {_tag()}"
    _pair(department=dept)
    head = client_as("department_head", department_access=[dept])
    assert head.put("/api/v1/completeness/settings", json={"department": "Not mine", "enabled": False}).status_code == 403
    resp = head.put("/api/v1/completeness/settings", json={"department": dept, "enabled": False})
    assert resp.status_code == 200
    overview = head.get("/api/v1/completeness/overview", params={"department": dept}).json()
    assert overview["enabled"] is False and overview["patients"] == []
    db = TestingSessionLocal()
    assert db.query(AuditLogEntry).filter(AuditLogEntry.target_entity == f"department:{dept}").count() == 1
    db.close()
    assert head.put("/api/v1/completeness/settings", json={"department": dept, "enabled": True}).status_code == 200
    assert head.get("/api/v1/completeness/overview", params={"department": dept}).json()["enabled"] is True


# --- Audit log ------------------------------------------------------------------------------

def test_audit_log_names_the_actor_and_filters_by_patient(client_as):
    patient = f"p-{_tag()}"
    admin = client_as("hospital_admin", email=f"admin-{_tag()}@test.clinic.org")
    flag_id, a, _ = _pair()
    admin.post(f"/api/v1/duplicates/{flag_id}/ignore", json={"reason": "checked"})

    compliance = client_as("compliance")
    rows = compliance.get("/api/v1/audit-log", params={"patient_id": a}).json()
    assert rows and all(r["patient_id"] == a for r in rows)
    assert rows[0]["actor_email"].startswith("admin-")
    assert rows[0]["actor_role"] == "hospital_admin"
    assert "ignore_duplicate_flag" in compliance.get("/api/v1/audit-log/actions").json()
    assert any((x["email"] or "").startswith("admin-") for x in compliance.get("/api/v1/audit-log/actors").json())
    assert compliance.get("/api/v1/audit-log", params={"patient_id": patient}).json() == []
    assert admin.get("/api/v1/audit-log/actions").status_code == 403


# --- Correction log -------------------------------------------------------------------------

def _corrections(reviewer_id):
    db = TestingSessionLocal()
    doc_id = uuid.uuid4()
    db.add(Document(document_id=str(doc_id), filename="c.pdf", raw_uri="uploads/c.pdf", filetype="pdf", status="extracted"))
    for name, action, before, after in [("medication", "edit", "Metfromin", "Metformin"), ("dob", "accept", "1970-02-03", "1970-02-03"), ("allergy", "reject", "Nuts", None)]:
        fid = uuid.uuid4()
        db.add(ExtractedField(field_id=str(fid), document_id=str(doc_id), field_name=name, raw_value=before, confidence_score=0.6, verification_status="extracted"))
        db.add(CorrectionLog(extracted_field_id=fid, document_id=doc_id, action=action, before_value=before, after_value=after,
                             field_name=name, confidence_score=0.6, reviewer_id=reviewer_id, reviewer_role="nurse",
                             reviewed_at=datetime.now(timezone.utc), notes="checked against chart"))
    db.commit()
    db.close()
    return doc_id


def test_correction_log_hides_clinical_values_from_compliance(client_as):
    from app.models.user import User, UserRole
    reviewer = uuid.uuid4()
    db = TestingSessionLocal()
    db.add(User(id=reviewer, email=f"nurse-{_tag()}@test.clinic.org", role=UserRole.NURSE))
    db.commit()
    db.close()
    doc_id = _corrections(reviewer)

    compliance = client_as("compliance")
    rows = [r for r in compliance.get("/api/v1/correction-logs").json() if r["document_id"] == str(doc_id)]
    assert len(rows) == 3
    edit = next(r for r in rows if r["action"] == "edit")
    assert edit["value_changed"] is True and edit["values_visible"] is False
    assert edit["before_value"] is None and edit["after_value"] is None and edit["notes"] is None
    assert edit["reviewer_email"].startswith("nurse-")
    assert len(compliance.get("/api/v1/correction-logs", params={"action": "reject", "field_name": "allerg"}).json()) >= 1

    admin = client_as("hospital_admin")
    rows = [r for r in admin.get("/api/v1/correction-logs").json() if r["document_id"] == str(doc_id)]
    edit = next(r for r in rows if r["action"] == "edit")
    assert edit["values_visible"] is True and edit["after_value"] == "Metformin"

    summary = compliance.get("/api/v1/correction-logs/summary").json()
    assert summary["total"] >= 3 and summary["edited"] >= 1 and summary["rejected"] >= 1
    assert client_as("nurse").get("/api/v1/correction-logs").status_code == 403


# --- Upload log -----------------------------------------------------------------------------

def test_upload_log_filters_by_result_and_file_name(client_as):
    from app.models.upload_log import UploadLog, UploadLogStatus
    tag = _tag()
    db = TestingSessionLocal()
    db.add_all([
        UploadLog(filename=f"scan-{tag}-ok.pdf", status=UploadLogStatus.ACCEPTED.value, http_status=201),
        UploadLog(filename=f"scan-{tag}-bad.exe", status=UploadLogStatus.REJECTED.value, reason="File type not allowed", http_status=415),
    ])
    db.commit()
    db.close()
    compliance = client_as("compliance")
    refused = compliance.get("/api/v1/documents/upload-logs", params={"status": "rejected", "filename": tag}).json()
    assert [r["filename"] for r in refused] == [f"scan-{tag}-bad.exe"]
    both = compliance.get("/api/v1/documents/upload-logs", params={"filename": tag}).json()
    assert len(both) == 2
    assert client_as("nurse").get("/api/v1/documents/upload-logs").status_code == 403


# --- Bed numbers ----------------------------------------------------------------------------

def test_admins_set_bed_numbers_and_everyone_else_can_only_read(client_as):
    from app.models.bed_capacity import BedCapacity
    admin = client_as("hospital_admin")
    resp = admin.put("/api/v1/dashboards/beds", json={"hospital": 220, "departments": {"Cardiology": 40, "Neurology": None}})
    assert resp.status_code == 200, resp.text
    assert resp.json() == {"hospital": 220, "departments": {"Cardiology": 40}}
    head = client_as("department_head", department_access=["Cardiology"], email=f"head-{_tag()}@test.clinic.org")
    assert head.get("/api/v1/dashboards/beds").json()["departments"] == {"Cardiology": 40}
    assert head.put("/api/v1/dashboards/beds", json={"hospital": 1}).status_code == 403
    assert client_as("nurse").get("/api/v1/dashboards/beds").status_code == 403
    assert admin.put("/api/v1/dashboards/beds", json={"hospital": 0}).status_code == 422
    assert admin.put("/api/v1/dashboards/beds", json={"departments": {"Cardiology": 2.5}}).status_code == 422
    db = TestingSessionLocal()
    entry = db.query(AuditLogEntry).filter(AuditLogEntry.action_type == "bed_numbers_updated").order_by(AuditLogEntry.timestamp.desc()).first()
    assert entry.context["after"]["hospital"] == 220
    db.query(BedCapacity).delete()
    db.commit()
    db.close()
