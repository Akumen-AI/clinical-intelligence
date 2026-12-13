"""Scheduled reports (FR-29): run due schedules, render files, record each run."""
import os
import uuid
from datetime import datetime, timezone

import structlog
from croniter import croniter

import app.database
from app.celery_app import celery_app
from app.config import settings
from app.models.report_run import ReportRun
from app.models.scheduled_report import ScheduledReport
from app.models.user import User

log = structlog.get_logger(__name__)

REPORTS_SUBDIR = "reports"


def _utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def next_run_after(schedule: str, after: datetime) -> datetime:
    """Next fire time of a 5-field cron expression (UTC, naive)."""
    return croniter(schedule, after).get_next(datetime)


def _owner(db, report: ScheduledReport):
    try:
        uid = uuid.UUID(str(report.user_id))
    except ValueError:
        return None
    return db.query(User).filter(User.id == uid).first()


def _execute_single_report(db, report: ScheduledReport, now: datetime) -> ReportRun:
    """Run one schedule now: query in the OWNER's access scope, render, store, record."""
    from app.services import audit_service
    from app.services.nl_report_service import run_structured_query
    from app.services.report_export_service import build_report

    run = ReportRun(id=str(uuid.uuid4()), schedule_id=report.id, output_format=report.output_format, status="failed")
    try:
        owner = _owner(db, report)
        if owner is None or not owner.is_active:
            # The schedule must not outlive its owner's access.
            report.is_active = False
            raise PermissionError("Schedule owner no longer exists or is disabled; schedule deactivated.")

        definition = report.report_definition or {}
        filters = definition.get("filters", {})
        rows = run_structured_query(db, filters, owner)
        content = build_report(rows, filters, definition.get("title") or "Scheduled report", report.output_format)

        directory = os.path.join(settings.UPLOAD_DIR, REPORTS_SUBDIR)
        os.makedirs(directory, exist_ok=True)
        filename = f"{run.id}.{report.output_format}"
        with open(os.path.join(directory, filename), "wb") as f:
            f.write(content)

        run.status = "success"
        run.row_count = len(rows)
        run.file_uri = f"uploads/{REPORTS_SUBDIR}/{filename}"
        report.failure_state = None
    except Exception as exc:
        log.error("scheduled_report.failed", report_id=report.id, error=str(exc))
        run.error = str(exc)[:2000]
        report.failure_state = str(exc)[:500]
    finally:
        report.last_run_at = now
        report.next_run_at = next_run_after(report.schedule, now) if report.is_active else None
        db.add(run)
        db.commit()

    audit_service.write_entry(
        db=db,
        actor_user_id=uuid.UUID(str(report.user_id)) if _owner(db, report) else audit_service.SYSTEM_ACTOR_ID,
        action_type="scheduled_report_run",
        target_entity=f"scheduled_report:{report.id}",
        patient_id=None,
        outcome=run.status,
        rationale=f"Scheduled report run {run.id}: {run.status}"
                  + (f", {run.row_count} rows" if run.row_count is not None else f" ({run.error})"),
    )
    return run


@celery_app.task(name="tasks.run_scheduled_reports")
def run_scheduled_reports() -> dict:
    """Beat entry point (every minute): run every active schedule that is due."""
    db = app.database.SessionLocal()
    try:
        now = _utcnow()
        due = db.query(ScheduledReport).filter(
            ScheduledReport.is_active.is_(True),
            (ScheduledReport.next_run_at <= now) | (ScheduledReport.next_run_at.is_(None)),
        ).all()
        results = [_execute_single_report(db, report, now).status for report in due]
        return {"ran": len(results), "failed": results.count("failed")}
    finally:
        db.close()


@celery_app.task(name="tasks.run_scheduled_report_now")
def run_scheduled_report_now(schedule_id: str) -> dict:
    db = app.database.SessionLocal()
    try:
        report = db.query(ScheduledReport).filter(ScheduledReport.id == schedule_id).first()
        if report is None:
            return {"status": "missing"}
        keep_next = report.next_run_at
        run = _execute_single_report(db, report, _utcnow())
        if report.is_active and keep_next is not None:
            report.next_run_at = keep_next  # an ad-hoc run does not shift the schedule
            db.commit()
        return {"status": run.status, "run_id": run.id}
    finally:
        db.close()
