from celery import Celery

from app.config import settings

celery_app = Celery(
    "clinical_platform",
    broker=settings.CELERY_BROKER_URL,
    backend=settings.CELERY_RESULT_BACKEND,
    include=[
        "app.tasks.routing_tasks",
        "app.tasks.correction_export",
        "app.tasks.duplicate_scan",
        "app.tasks.document_tasks",
        "app.tasks.rag_tasks",
        "app.tasks.report_tasks",
        "app.tasks.maintenance_tasks",
    ],
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
    # Durable delivery: a task is acknowledged only after it finishes, so a worker crash
    # re-queues it instead of silently dropping it.
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    # OCR runs each page in a spawned subprocess (for hard timeouts). The default prefork
    # pool runs tasks in daemonic processes, which may not have children, so use threads:
    # tasks run in the (non-daemonic) worker process and PaddleOCR stays isolated in its
    # own subprocess. Scale with --concurrency or more worker containers.
    worker_pool="threads",
    # Eager mode runs tasks in the calling process (no Redis/worker). Development/tests only.
    task_always_eager=settings.CELERY_TASK_ALWAYS_EAGER,
    task_eager_propagates=settings.CELERY_TASK_ALWAYS_EAGER,
    # Fail fast (instead of hanging the request) when the broker is down.
    broker_connection_timeout=3,
    task_publish_retry_policy={"max_retries": 2, "interval_start": 0, "interval_step": 0.5, "interval_max": 1},
)

celery_app.conf.beat_schedule = {
    "scan-watched-folder-every-30-seconds": {
        "task": "tasks.scan_watched_folder_task",
        "schedule": float(settings.WATCHED_FOLDER_POLL_INTERVAL_SECONDS),
    },
    "sweep-stuck-documents-every-5-minutes": {
        "task": "tasks.sweep_stuck_documents",
        "schedule": 300.0,
    },
    "run-scheduled-reports-every-minute": {
        "task": "tasks.run_scheduled_reports",
        "schedule": 60.0,
    },
}


# Optional error tracking for workers (same PHI scrubbing as the API).
from app.core.observability import init_error_tracking  # noqa: E402

init_error_tracking(settings.SENTRY_DSN, settings.SENTRY_ENVIRONMENT)


def is_eager() -> bool:
    return bool(celery_app.conf.task_always_eager)
