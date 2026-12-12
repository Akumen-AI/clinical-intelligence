"""Single entry point for queueing background work from request handlers."""
from typing import Any, Optional

import structlog
from fastapi import BackgroundTasks

from app.celery_app import is_eager

log = structlog.get_logger(__name__)


class QueueUnavailableError(RuntimeError):
    """The Celery broker could not accept the job."""


def enqueue(task: Any, *args: Any, background_tasks: Optional[BackgroundTasks] = None) -> None:
    """Queue a Celery task.

    * Broker mode (production): ``task.delay`` publishes to Redis; a Celery worker runs it.
      The job survives API restarts and is retried by Celery on failure.
    * Eager mode (``CELERY_TASK_ALWAYS_EAGER=true``, dev/tests): the task runs in this
      process. When a ``BackgroundTasks`` object is supplied it runs after the HTTP response
      is sent, so uploads stay responsive. Eager jobs are NOT durable.
    """
    if is_eager() and background_tasks is not None:
        background_tasks.add_task(task.delay, *args)
        return
    if is_eager():
        task.delay(*args)
        return
    try:
        task.delay(*args)
    except Exception as exc:  # kombu.OperationalError, redis ConnectionError, ...
        log.error("task.enqueue_failed", task=getattr(task, "name", str(task)), error=str(exc))
        raise QueueUnavailableError(str(exc)) from exc
    log.info("task.enqueued", task=getattr(task, "name", str(task)))
