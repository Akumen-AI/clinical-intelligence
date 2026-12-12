"""Periodic housekeeping run by Celery beat."""
from datetime import datetime, timedelta, timezone

import structlog
from sqlalchemy import func

import app.database
from app.celery_app import celery_app
from app.config import settings
from app.models.document import Document, DocumentStatus

log = structlog.get_logger(__name__)

TERMINAL_STATUSES = {
    DocumentStatus.EXTRACTED.value, DocumentStatus.UNLINKED.value, DocumentStatus.COMMITTED.value,
    DocumentStatus.FAILED.value, DocumentStatus.PENDING_REVIEW.value,
}


@celery_app.task(name="tasks.sweep_stuck_documents")
def sweep_stuck_documents() -> dict:
    """Mark documents that stopped moving through the pipeline as failed.

    Covers work lost outside Celery's own retry path (e.g. the broker was flushed, a
    worker was killed mid-task with late acks disabled, or an upload was queued while no
    worker existed). Users can then retry them from the UI.
    """
    from app.services import audit_service
    from app.services.audit_service import SYSTEM_ACTOR_ID

    cutoff = datetime.now(timezone.utc) - timedelta(minutes=settings.STUCK_DOCUMENT_MINUTES)
    db = app.database.SessionLocal()
    try:
        stale = (
            db.query(Document)
            .filter(Document.status.notin_(TERMINAL_STATUSES))
            .filter(func.coalesce(Document.updated_at, Document.uploaded_at) < cutoff.replace(tzinfo=None))
            .all()
        )
        for doc in stale:
            previous = doc.status
            doc.status = DocumentStatus.FAILED.value
            doc.rejection_reason = (
                f"Processing timed out: no progress for {settings.STUCK_DOCUMENT_MINUTES} minutes "
                f"(last status '{previous}'). Use Retry to process it again."
            )
            db.commit()
            audit_service.write_entry(
                db=db, actor_user_id=SYSTEM_ACTOR_ID, action_type="document_processing_timed_out",
                target_entity=f"document:{doc.document_id}", patient_id=doc.patient_id, outcome="failure",
                rationale=f"Stuck in '{previous}' longer than {settings.STUCK_DOCUMENT_MINUTES} min",
            )
        if stale:
            log.warning("documents.swept_stuck", count=len(stale))
        return {"swept": len(stale)}
    finally:
        db.close()
