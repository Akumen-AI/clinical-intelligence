from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from datetime import datetime
from typing import List
import uuid

from app.database import get_db
from app.models.audit_log import AuditLogEntry
from app.schemas.audit_log import AuditActor, AuditLogResponse
from app.models.user import User
from app.core.authorization import AuthorizationService, Operation, ResourceType
from fastapi import Request

router = APIRouter()


def _with_actors(db: Session, entries) -> list[AuditLogResponse]:
    """Attach each actor's email and role."""
    ids = {e.actor_user_id for e in entries}
    users = {u.id: u for u in db.query(User).filter(User.id.in_(ids)).all()} if ids else {}
    out = []
    for e in entries:
        item = AuditLogResponse.model_validate(e)
        user = users.get(e.actor_user_id)
        if user is not None:
            item.actor_email = user.email
            item.actor_role = getattr(user.role, "value", str(user.role))
        out.append(item)
    return out


@router.get("/actions", response_model=List[str])
def get_audit_actions(request: Request, db: Session = Depends(get_db)):
    """Every action type recorded so far, for filtering."""
    AuthorizationService.assert_can_access_audit_logs(request.state.user)
    rows = db.query(AuditLogEntry.action_type).distinct().all()
    return sorted(r[0] for r in rows if r[0])


@router.get("/actors", response_model=List[AuditActor])
def get_audit_actors(request: Request, db: Session = Depends(get_db)):
    """Everyone who appears in the log, for filtering."""
    AuthorizationService.assert_can_access_audit_logs(request.state.user)
    ids = [r[0] for r in db.query(AuditLogEntry.actor_user_id).distinct().all()]
    users = {u.id: u for u in db.query(User).filter(User.id.in_(ids)).all()} if ids else {}
    out = [AuditActor(user_id=i, email=getattr(users.get(i), "email", None),
                      role=getattr(getattr(users.get(i), "role", None), "value", None)) for i in ids]
    return sorted(out, key=lambda a: (a.email is None, a.email or str(a.user_id)))

@router.get("", response_model=List[AuditLogResponse])
def get_audit_logs(
    request: Request,
    actor_user_id: uuid.UUID = None,
    action_type: str = None,
    patient_id: str = None,
    start_date: datetime = None,
    end_date: datetime = None,
    skip: int = 0,
    limit: int = Query(100, le=1000),
    db: Session = Depends(get_db)
):
    """
    Retrieve audit logs. Can be filtered by actor, action type, and date range.
    """
    AuthorizationService.assert_can_access_audit_logs(request.state.user)
    query = db.query(AuditLogEntry)
    
    # Compliance has global audit-log read by design (see AuthorizationService); no patient scoping.
    if actor_user_id:
        query = query.filter(AuditLogEntry.actor_user_id == actor_user_id)
    if action_type:
        query = query.filter(AuditLogEntry.action_type == action_type)
    if patient_id:
        query = query.filter(AuditLogEntry.patient_id == patient_id.strip())
    if start_date:
        query = query.filter(AuditLogEntry.timestamp >= start_date)
    if end_date:
        query = query.filter(AuditLogEntry.timestamp <= end_date)
        
    query = query.order_by(AuditLogEntry.timestamp.desc())
    return _with_actors(db, query.offset(skip).limit(limit).all())

@router.get("/patient/{id}", response_model=List[AuditLogResponse])
def get_patient_audit_logs(
    id: str,
    request: Request,
    skip: int = 0,
    limit: int = Query(100, le=1000),
    db: Session = Depends(get_db)
):
    """
    Full reconstruction of audit logs for one patient.
    """
    AuthorizationService.assert_can_access_audit_logs(request.state.user)
    query = db.query(AuditLogEntry).filter(
        AuditLogEntry.patient_id == id
    )
    query = query.order_by(AuditLogEntry.timestamp.desc())
    return _with_actors(db, query.offset(skip).limit(limit).all())

# Intentionally omitting PATCH and DELETE routes to ensure the audit log is append-only.
