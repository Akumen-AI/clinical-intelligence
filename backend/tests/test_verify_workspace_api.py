"""Backend behaviour the Verify workspace relies on.

- A nurse who registers a new patient while verifying an unmatched document can then link
  the document to that patient (previously 403: the creator had no access to the record).
- A rejection can carry a reason, which is recorded in the audit log.
"""
import json
import uuid
from datetime import datetime, timezone

from app.models.audit_log import AuditLogEntry
from app.models.document import Document
from app.models.pending_review import PendingReview, ReviewStatus
from app.models.user import User, UserRole
from tests.test_patient_rbac_endpoints import db_session, get_auth_client  # noqa: F401  (fixture)


def _pending(db, field_name, value, confidence=0.6):
    doc_id = str(uuid.uuid4())
    db.add(Document(document_id=doc_id, filename="scan.png", raw_uri="uploads/scan.png", filetype="png", status="unlinked"))
    review_id = str(uuid.uuid4())
    db.add(PendingReview(
        id=review_id, document_id=doc_id, field_name=field_name, extracted_value=value,
        confidence_score=confidence, status=ReviewStatus.PENDING, created_at=datetime.now(timezone.utc),
    ))
    db.commit()
    return doc_id, review_id


def test_nurse_can_link_a_document_to_a_patient_they_register(db_session):  # noqa: F811
    nurse = get_auth_client(db_session, UserRole.NURSE)
    doc_id, review_id = _pending(db_session, "patient_assignment", json.dumps({"name": "Ada Example", "dob": "1950-01-02"}))

    created = nurse.post("/api/v1/patients", json={"name": "Ada Example", "dob": "1950-01-02", "mrn": f"MRN-{uuid.uuid4().hex[:6]}"})
    assert created.status_code == 201
    patient_id = created.json()["patient_id"]

    db_session.expire_all()
    user = db_session.query(User).filter(User.role == UserRole.NURSE).order_by(User.created_at.desc()).first()
    assert patient_id in user.patient_access

    linked = nurse.patch(f"/api/v1/review/pending/{review_id}", json={"action": "approve", "corrected_value": patient_id})
    assert linked.status_code == 200, linked.text
    db_session.expire_all()
    assert db_session.query(Document).filter(Document.document_id == doc_id).one().patient_id == patient_id

    audit = db_session.query(AuditLogEntry).filter(
        AuditLogEntry.action_type == "patient_created", AuditLogEntry.patient_id == patient_id).one()
    assert "access" in audit.rationale


def test_rejection_reason_is_audited(db_session):  # noqa: F811
    nurse = get_auth_client(db_session, UserRole.NURSE)
    _, review_id = _pending(db_session, "medications", json.dumps([{"medication_name": "Metformin"}]))

    res = nurse.patch(f"/api/v1/review/pending/{review_id}", json={"action": "reject", "reason": "Illegible"})
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "REJECTED"

    entry = db_session.query(AuditLogEntry).filter(AuditLogEntry.target_entity == f"pending_review:{review_id}").one()
    assert entry.rationale.endswith(": Illegible")


def test_rejection_reason_is_optional_and_bounded(db_session):  # noqa: F811
    nurse = get_auth_client(db_session, UserRole.NURSE)
    _, first = _pending(db_session, "vitals", "{}")
    assert nurse.patch(f"/api/v1/review/pending/{first}", json={"action": "reject"}).status_code == 200
    _, second = _pending(db_session, "vitals", "{}")
    too_long = nurse.patch(f"/api/v1/review/pending/{second}", json={"action": "reject", "reason": "x" * 201})
    assert too_long.status_code == 422
