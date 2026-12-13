"""Scheduled report management (FR-29).

A schedule belongs to the user who created it and always runs with that user's
CURRENT access scope (see report_tasks._execute_single_report): a doctor's schedule
only ever counts their assigned patients, a department head's only their departments.
Admins can see and manage every schedule.
"""
import os
from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

from croniter import croniter
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.report_run import ReportRun
from app.models.scheduled_report import ScheduledReport
from app.services import audit_service
from app.tasks.dispatch import enqueue
from app.utils.paths import resolve_storage_path

router = APIRouter(prefix="/reports", tags=["Scheduled Reports"])

ALLOWED_FILTERS = {"diagnosis_contains", "icd10_code", "snomed_code", "medication_contains", "rxnorm_code",
                   "loinc_code", "department", "date_from", "date_to", "group_by"}
MIN_INTERVAL_SECONDS = 3600  # at most hourly


class ScheduleIn(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    filters: Dict[str, Any] = {}
    schedule: str = Field(..., description="5-field cron expression, UTC (e.g. '0 7 * * 1' = Mondays 07:00)")
    output_format: Literal["csv", "xlsx", "pdf"] = "csv"

    @field_validator("filters")
    @classmethod
    def _filters(cls, v):
        unknown = set(v) - ALLOWED_FILTERS
        if unknown:
            raise ValueError(f"Unsupported filter(s): {', '.join(sorted(unknown))}")
        return v

    @field_validator("schedule")
    @classmethod
    def _cron(cls, v):
        return _validate_cron(v)


class ScheduleUpdate(BaseModel):
    is_active: Optional[bool] = None
    schedule: Optional[str] = None
    output_format: Optional[Literal["csv", "xlsx", "pdf"]] = None

    @field_validator("schedule")
    @classmethod
    def _cron(cls, v):
        return None if v is None else _validate_cron(v)


def _validate_cron(v: str) -> str:
    v = " ".join(v.split())
    if len(v.split()) != 5 or not croniter.is_valid(v):
        raise ValueError("schedule must be a valid 5-field cron expression")
    it = croniter(v, datetime(2026, 1, 1))
    first, second = it.get_next(datetime), it.get_next(datetime)
    if (second - first).total_seconds() < MIN_INTERVAL_SECONDS:
        raise ValueError("schedules may run at most once per hour")
    return v


class ScheduleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    user_id: str
    title: str
    filters: Dict[str, Any]
    schedule: str
    output_format: str
    is_active: bool
    last_run_at: Optional[datetime] = None
    next_run_at: Optional[datetime] = None
    failure_state: Optional[str] = None

    @classmethod
    def of(cls, r: ScheduledReport) -> "ScheduleOut":
        d = r.report_definition or {}
        return cls(id=r.id, user_id=str(r.user_id), title=d.get("title") or "Scheduled report",
                   filters=d.get("filters", {}), schedule=r.schedule, output_format=r.output_format,
                   is_active=bool(r.is_active), last_run_at=r.last_run_at, next_run_at=r.next_run_at,
                   failure_state=r.failure_state)


class RunOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    schedule_id: str
    status: str
    output_format: str
    row_count: Optional[int] = None
    error: Optional[str] = None
    created_at: datetime


def _is_admin(user) -> bool:
    return str(getattr(user.role, "value", user.role)) == "hospital_admin"


def _owned_schedule(db: Session, schedule_id: str, user) -> ScheduledReport:
    report = db.query(ScheduledReport).filter(ScheduledReport.id == schedule_id).first()
    # 404 (not 403) for other users' schedules: don't reveal that they exist.
    if report is None or (str(report.user_id) != str(user.id) and not _is_admin(user)):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Schedule not found.")
    return report


def _audit(db, request, action, report, rationale):
    audit_service.write_entry(db=db, actor_user_id=request.state.user.id, action_type=action,
                              target_entity=f"scheduled_report:{report.id}", patient_id=None,
                              outcome="success", rationale=rationale)


@router.get("/schedules", response_model=List[ScheduleOut])
def list_schedules(request: Request, db: Session = Depends(get_db)):
    query = db.query(ScheduledReport)
    if not _is_admin(request.state.user):
        query = query.filter(ScheduledReport.user_id == str(request.state.user.id))
    return [ScheduleOut.of(r) for r in query.order_by(ScheduledReport.next_run_at.asc()).all()]


@router.post("/schedules", response_model=ScheduleOut, status_code=status.HTTP_201_CREATED)
def create_schedule(payload: ScheduleIn, request: Request, db: Session = Depends(get_db)):
    from app.tasks.report_tasks import _utcnow, next_run_after
    report = ScheduledReport(
        user_id=str(request.state.user.id),
        report_definition={"title": payload.title, "filters": payload.filters},
        schedule=payload.schedule,
        output_format=payload.output_format,
        destination="in_app",  # files are delivered through the authorized download endpoint
        is_active=True,
        next_run_at=next_run_after(payload.schedule, _utcnow()),
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    _audit(db, request, "scheduled_report_created", report, f"Schedule '{payload.title}' ({payload.schedule})")
    return ScheduleOut.of(report)


@router.patch("/schedules/{schedule_id}", response_model=ScheduleOut)
def update_schedule(schedule_id: str, payload: ScheduleUpdate, request: Request, db: Session = Depends(get_db)):
    from app.tasks.report_tasks import _utcnow, next_run_after
    report = _owned_schedule(db, schedule_id, request.state.user)
    if payload.schedule is not None:
        report.schedule = payload.schedule
    if payload.output_format is not None:
        report.output_format = payload.output_format
    if payload.is_active is not None:
        report.is_active = payload.is_active
    report.next_run_at = next_run_after(report.schedule, _utcnow()) if report.is_active else None
    db.commit()
    db.refresh(report)
    _audit(db, request, "scheduled_report_updated", report, "Schedule updated")
    return ScheduleOut.of(report)


@router.delete("/schedules/{schedule_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_schedule(schedule_id: str, request: Request, db: Session = Depends(get_db)):
    report = _owned_schedule(db, schedule_id, request.state.user)
    runs = db.query(ReportRun).filter(ReportRun.schedule_id == report.id).all()
    for run in runs:
        if run.file_uri:
            try:
                os.remove(resolve_storage_path(run.file_uri))
            except OSError:
                pass
        db.delete(run)
    _audit(db, request, "scheduled_report_deleted", report, f"Deleted schedule and {len(runs)} run(s)")
    db.delete(report)
    db.commit()


@router.post("/schedules/{schedule_id}/run", status_code=status.HTTP_202_ACCEPTED)
def run_schedule_now(schedule_id: str, request: Request, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    from app.tasks.report_tasks import run_scheduled_report_now
    report = _owned_schedule(db, schedule_id, request.state.user)
    enqueue(run_scheduled_report_now, report.id, background_tasks=background_tasks)
    return {"schedule_id": report.id, "status": "queued"}


@router.get("/runs", response_model=List[RunOut])
def list_runs(request: Request, schedule_id: Optional[str] = None, limit: int = Query(50, ge=1, le=500),
              db: Session = Depends(get_db)):
    query = db.query(ReportRun).join(ScheduledReport, ScheduledReport.id == ReportRun.schedule_id)
    if not _is_admin(request.state.user):
        query = query.filter(ScheduledReport.user_id == str(request.state.user.id))
    if schedule_id:
        query = query.filter(ReportRun.schedule_id == schedule_id)
    return query.order_by(ReportRun.created_at.desc()).limit(limit).all()


@router.get("/runs/{run_id}/file")
def download_run(run_id: str, request: Request, db: Session = Depends(get_db)):
    from app.services.report_export_service import FORMATS
    run = db.query(ReportRun).filter(ReportRun.id == run_id).first()
    if run is None or not run.file_uri:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report file not found.")
    _owned_schedule(db, run.schedule_id, request.state.user)
    path = resolve_storage_path(run.file_uri)
    if not os.path.isfile(path):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Report file is no longer available.")
    audit_service.write_entry(db=db, actor_user_id=request.state.user.id, action_type="scheduled_report_downloaded",
                              target_entity=f"report_run:{run.id}", patient_id=None, outcome="success",
                              rationale="Downloaded scheduled report file")
    return FileResponse(path, media_type=FORMATS.get(run.output_format, "application/octet-stream"),
                        filename=f"report-{run.created_at:%Y%m%d-%H%M}.{run.output_format}",
                        headers={"Cache-Control": "no-store"})
