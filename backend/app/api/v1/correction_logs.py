import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, status, Request
from sqlalchemy.orm import Session
from app.database import get_db
from app.core.security import User
from datetime import datetime
from app.schemas.correction_log import (
    CorrectionLogCreate,
    CorrectionLogListItem,
    CorrectionLogRead,
    CorrectionLogSummary,
    ExportBatchResponse,
)
from app.core.authorization import ResourceType
from app.services.correction_log_service import CorrectionLogService
from app.core.authorization import AuthorizationService, Operation

from app.core.rbac import check_rbac

router = APIRouter(
    prefix="/correction-logs",
    tags=["Correction Logs (Story 3.2 FR-12)"],
    dependencies=[Depends(check_rbac)]
)

@router.post(
    "/",
    response_model=CorrectionLogRead,
    status_code=status.HTTP_201_CREATED,
    summary="Log one correction",
)
def create_correction_log(
    payload: CorrectionLogCreate,
    db: Session = Depends(get_db),
    request: Request = None,
):
    current_user = request.state.user
    AuthorizationService.assert_can_access_document(db, current_user, str(payload.document_id), Operation.WRITE)
    
    service = CorrectionLogService()
    log = service.log_correction(
        db=db,
        payload=payload,
        reviewer_id=current_user.id,
        reviewer_role=current_user.role,
    )
    return log

@router.post(
    "/export/retraining",
    response_model=ExportBatchResponse,
    status_code=status.HTTP_200_OK,
    summary="Trigger PHI-safe export",
)
def export_retraining_logs_post(
    request: Request,
    limit: int = Query(default=1000, ge=1, le=10000),
    db: Session = Depends(get_db),
):
    AuthorizationService.assert_can_access_audit_logs(request.state.user)
    service = CorrectionLogService()
    return service.export_for_retraining(db, limit=limit, actor_user_id=request.state.user.id)

@router.get(
    "/export/retraining",
    response_model=ExportBatchResponse,
    status_code=status.HTTP_200_OK,
    summary="Trigger PHI-safe export (GET variant)",
)
def export_retraining_logs_get(
    request: Request,
    limit: int = Query(default=1000, ge=1, le=10000),
    db: Session = Depends(get_db),
):
    AuthorizationService.assert_can_access_audit_logs(request.state.user)
    service = CorrectionLogService()
    return service.export_for_retraining(db, limit=limit, actor_user_id=request.state.user.id)

def _filtered(db: Session, action, field_name, start_date, end_date, reviewer_id, exported):
    from app.models.correction_log import CorrectionLog
    query = db.query(CorrectionLog)
    if action:
        query = query.filter(CorrectionLog.action == action)
    if field_name:
        query = query.filter(CorrectionLog.field_name.ilike(f"%{field_name.strip()}%"))
    if start_date:
        query = query.filter(CorrectionLog.reviewed_at >= start_date)
    if end_date:
        query = query.filter(CorrectionLog.reviewed_at <= end_date)
    if reviewer_id:
        query = query.filter(CorrectionLog.reviewer_id == reviewer_id)
    if exported is not None:
        query = query.filter(CorrectionLog.retraining_exported == exported)
    return query


@router.get("", response_model=list[CorrectionLogListItem], summary="List corrections", include_in_schema=False)
@router.get("/", response_model=list[CorrectionLogListItem], summary="List corrections")
def list_correction_logs(
    request: Request,
    action: str | None = None,
    field_name: str | None = None,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    reviewer_id: uuid.UUID | None = None,
    exported: bool | None = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=1000),
    db: Session = Depends(get_db),
):
    """Every human decision on an extracted value, newest first."""
    from app.models.correction_log import CorrectionLog
    from app.models.user import User as UserModel
    user = request.state.user
    AuthorizationService.assert_can_access_audit_logs(user)
    show_values = AuthorizationService._has_global_access(user, ResourceType.PATIENT, Operation.READ)
    logs = (
        _filtered(db, action, field_name, start_date, end_date, reviewer_id, exported)
        .order_by(CorrectionLog.reviewed_at.desc()).offset(skip).limit(limit).all()
    )
    ids = {log.reviewer_id for log in logs}
    emails = {u.id: u.email for u in db.query(UserModel).filter(UserModel.id.in_(ids)).all()} if ids else {}
    out = []
    for log in logs:
        out.append(CorrectionLogListItem(
            id=log.id, document_id=log.document_id, field_name=log.field_name, action=log.action,
            confidence_score=log.confidence_score, reviewer_id=log.reviewer_id, reviewer_email=emails.get(log.reviewer_id),
            reviewer_role=log.reviewer_role, reviewed_at=log.reviewed_at, retraining_exported=log.retraining_exported,
            export_batch_id=log.export_batch_id,
            value_changed=(log.action == "edit" and (log.before_value or "") != (log.after_value or "")),
            values_visible=show_values,
            before_value=log.before_value if show_values else None,
            after_value=log.after_value if show_values else None,
            notes=log.notes if show_values else None,
        ))
    return out


@router.get("/summary", response_model=CorrectionLogSummary, summary="Correction counts")
def correction_log_summary(
    request: Request,
    start_date: datetime | None = None,
    end_date: datetime | None = None,
    db: Session = Depends(get_db),
):
    """How many values were accepted, edited and rejected, and how many await the retraining export."""
    from sqlalchemy import func
    from app.models.correction_log import CorrectionLog
    AuthorizationService.assert_can_access_audit_logs(request.state.user)
    base = _filtered(db, None, None, start_date, end_date, None, None)
    by_action = dict(base.with_entities(CorrectionLog.action, func.count()).group_by(CorrectionLog.action).all())
    not_exported = base.filter(CorrectionLog.retraining_exported == False).count()  # noqa: E712
    return CorrectionLogSummary(
        total=sum(by_action.values()), accepted=by_action.get("accept", 0), edited=by_action.get("edit", 0),
        rejected=by_action.get("reject", 0), not_exported=not_exported,
    )


@router.get(
    "/document/{document_id}",
    response_model=list[CorrectionLogRead],
    status_code=status.HTTP_200_OK,
    summary="Fetch all logs for a document",
)
def get_document_correction_logs(
    document_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
):
    AuthorizationService.assert_can_access_document(db, request.state.user, str(document_id), Operation.READ)
    service = CorrectionLogService()
    return service.get_logs_for_document(db, document_id)

@router.get(
    "/{log_id}",
    response_model=CorrectionLogRead,
    status_code=status.HTTP_200_OK,
    summary="Fetch single log",
)
def get_correction_log(
    log_id: uuid.UUID,
    request: Request,
    db: Session = Depends(get_db),
):
    service = CorrectionLogService()
    log = service.get_log_by_id(db, log_id)
    if not log:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Correction log '{log_id}' not found",
        )
    AuthorizationService.assert_can_access_document(db, request.state.user, str(log.document_id), Operation.READ)
    return log
