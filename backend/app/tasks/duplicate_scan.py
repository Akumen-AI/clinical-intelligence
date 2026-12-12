import app.database
from app.celery_app import celery_app
from app.services.duplicate_detection import DuplicateDetectionService


@celery_app.task(name="tasks.scan_duplicates")
def scan_duplicates_task():
    """
    Runs DuplicateDetectionService.scan_all_patients().
    Triggered automatically after every new verified document write
    (hook into the existing write-gate from Story 3.3).
    Also exposed as a manual admin trigger via the API.

    Returns a JSON-serialisable summary so it works with a real result backend.
    """
    with app.database.SessionLocal() as session:
        flags = DuplicateDetectionService().scan_all_patients(session)
        return {"flags_created": len(flags or [])}
