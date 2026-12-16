"""GET /documents: each row says who the document is about and how many fields await review."""
import uuid
from datetime import datetime, timezone

from app.models.document import Document
from app.models.patient import Patient
from app.models.pending_review import PendingReview, ReviewStatus
from app.models.user import UserRole
from tests.test_patient_rbac_endpoints import db_session, get_auth_client  # noqa: F401  (fixture)


def test_rows_carry_patient_and_pending_fields(db_session):  # noqa: F811
    patient_id, linked, unlinked = str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())
    db_session.add(Patient(patient_id=patient_id, mrn=f"MRN-{patient_id[:6]}", name="Listed Patient"))
    db_session.add(Document(document_id=linked, patient_id=patient_id, filename="linked.png", raw_uri="u/linked.png", filetype="png", status="extracted"))
    db_session.add(Document(document_id=unlinked, filename="unlinked.png", raw_uri="u/unlinked.png", filetype="png", status="unlinked"))
    db_session.flush()
    for name in ("medications", "vitals"):
        db_session.add(PendingReview(id=str(uuid.uuid4()), document_id=linked, field_name=name, extracted_value="{}",
                                     confidence_score=0.5, status=ReviewStatus.PENDING, created_at=datetime.now(timezone.utc)))
    db_session.commit()

    nurse = get_auth_client(db_session, UserRole.NURSE, patient_access=[patient_id])
    rows = {d["document_id"]: d for d in nurse.get("/api/v1/documents", params={"limit": 500}).json()}
    assert rows[linked]["patient_name"] == "Listed Patient"
    assert rows[linked]["pending_fields"] == 2
    assert rows[unlinked]["patient_id"] is None
    assert rows[unlinked]["pending_fields"] == 0


def test_reading_fields_never_extracts_or_changes_status(db_session):  # noqa: F811
    from app.models.extracted_field import ExtractedField
    doc_id = str(uuid.uuid4())
    db_session.add(Document(document_id=doc_id, filename="faint.png", raw_uri="u/faint.png", filetype="png",
                            status="failed", rejection_reason="Scan too faint"))
    db_session.commit()
    admin = get_auth_client(db_session, UserRole.HOSPITAL_ADMIN)
    res = admin.get(f"/api/v1/documents/{doc_id}/fields")
    assert res.status_code == 200
    assert res.json()["field_records"] == []
    db_session.expire_all()
    doc = db_session.query(Document).filter(Document.document_id == doc_id).one()
    assert str(getattr(doc.status, "value", doc.status)).lower() == "failed"
    assert db_session.query(ExtractedField).filter(ExtractedField.document_id == doc_id).count() == 0
