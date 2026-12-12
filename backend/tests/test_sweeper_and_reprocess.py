"""Stuck-document sweeper (C9) and reprocess action (C10)."""
import io
import uuid
from datetime import datetime, timedelta, timezone

from PIL import Image

from app.models.audit_log import AuditLogEntry
from app.models.document import Document
from app.models.pending_review import PendingReview, ReviewStatus
from app.tasks.maintenance_tasks import sweep_stuck_documents
from tests.conftest import TestingSessionLocal


def _doc(db, status, minutes_ago):
    doc_id = str(uuid.uuid4())
    ts = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(minutes=minutes_ago)
    db.add(Document(document_id=doc_id, filename="s.pdf", raw_uri="uploads/s.pdf", filetype="pdf",
                    status=status, uploaded_at=ts, updated_at=ts))
    db.commit()
    return doc_id


def test_sweeper_fails_only_stale_non_terminal_documents():
    db = TestingSessionLocal()
    stuck = _doc(db, "classifying", 90)
    fresh = _doc(db, "classifying", 2)
    done = _doc(db, "extracted", 90)
    assert sweep_stuck_documents.delay().get() == {"swept": 1}
    db.expire_all()
    statuses = {d.document_id: d.status for d in db.query(Document).all()}
    assert statuses[stuck] == "failed" and statuses[fresh] == "classifying" and statuses[done] == "extracted"
    assert "timed out" in db.get(Document, stuck).rejection_reason
    assert db.query(AuditLogEntry).filter(AuditLogEntry.action_type == "document_processing_timed_out").count() == 1
    db.close()


def test_reprocess_reruns_a_failed_document(client, mocker):
    db = TestingSessionLocal()
    doc_id = _doc(db, "failed", 5)
    db.add(PendingReview(id=str(uuid.uuid4()), document_id=doc_id, field_name="medications",
                         extracted_value="x", confidence_score=0.3, status=ReviewStatus.PENDING))
    db.commit()
    task = mocker.patch("app.tasks.document_tasks.process_document_task.delay")
    r = client.post(f"/api/v1/documents/{doc_id}/reprocess")
    assert r.status_code == 202 and r.json()["status"] == "QUEUED"
    task.assert_called_once()
    db.expire_all()
    assert db.query(PendingReview).filter(PendingReview.document_id == doc_id).count() == 0
    assert db.query(AuditLogEntry).filter(AuditLogEntry.action_type == "document_reprocess_requested").count() == 1
    db.close()


def test_reprocess_refuses_documents_that_are_fine(client):
    db = TestingSessionLocal()
    doc_id = _doc(db, "extracted", 5)
    db.close()
    assert client.post(f"/api/v1/documents/{doc_id}/reprocess").status_code == 409


def test_doctors_cannot_reprocess(client_as):
    db = TestingSessionLocal()
    doc_id = _doc(db, "failed", 5)
    db.close()
    assert client_as("doctor").post(f"/api/v1/documents/{doc_id}/reprocess").status_code == 403
