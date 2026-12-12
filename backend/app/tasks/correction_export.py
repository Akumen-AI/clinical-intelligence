from app.celery_app import celery_app
from app.services.correction_log_service import CorrectionLogService


@celery_app.task(name="correction_logs.export_retraining_batch")
def export_retraining_batch(limit: int = 1000) -> dict:
    """
    Celery wrapper for the PHI-safe retraining export.
    Can be scheduled with celery beat (e.g. nightly).
    Scheduled exports are attributed to the system actor by design.
    """
    import app.database as database

    db = database.SessionLocal()
    try:
        result = CorrectionLogService().export_for_retraining(db, limit=limit)
        return {"batch_id": result.batch_id, "exported_count": result.exported_count}
    finally:
        db.close()
