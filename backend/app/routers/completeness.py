from uuid import UUID
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.database import get_db
from app.core.security import get_current_user, User
from app.models.department_completeness_setting import DepartmentCompletenessSetting
from app.models.user import UserRole
from app.schemas.completeness import (
    ChecklistOut,
    CompletenessCheckRequest,
    CompletenessCheckResponse,
    CompletenessOverview,
    DepartmentSettingIn,
    DepartmentSettingOut,
    DepartmentToggleIn,
    DepartmentToggleOut,
    FieldGapCount,
    PatientGaps,
)
from app.services.completeness_service import CompletenessService

router = APIRouter(prefix="/completeness", tags=["Completeness"])


def check_admin_role(user: User):
    role_val = getattr(user.role, "value", str(user.role)).lower()
    allowed_admin_roles = {"hospital_admin", "department_head", "admin", "it"}
    if role_val not in allowed_admin_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access denied: role '{role_val}' is not permitted to perform this admin action."
        )


OVERVIEW_LIMIT = 200


def _assert_department_allowed(user: User, department: str) -> None:
    """Department heads act only on their own departments; global roles on any."""
    from app.core.authorization import _dept_access, _role
    if _role(user) == UserRole.DEPARTMENT_HEAD.value and department not in _dept_access(user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You can only manage your own departments.")


def _department_by_name(db: Session, name: str):
    from app.models.department import Department
    return db.query(Department).filter(Department.name == name).first()


def _enabled_for(db: Session, department) -> bool:
    if department is None:
        return True  # default: enabled
    setting = db.query(DepartmentCompletenessSetting).filter(
        DepartmentCompletenessSetting.department_id == str(department.id)
    ).first()
    return True if setting is None else bool(setting.enabled)


@router.get("/checklists", response_model=list[ChecklistOut])
def list_checklists(current_user: User = Depends(get_current_user)):
    """The documentation checklists, one per complaint type. Field-slot labels only (AC-3)."""
    from app.config.complaint_checklists import COMPLAINT_CHECKLISTS
    return [ChecklistOut(id=key, label=key.replace("_", " ").capitalize(), fields=list(fields)) for key, fields in COMPLAINT_CHECKLISTS.items()]


@router.get("/overview", response_model=CompletenessOverview)
def completeness_overview(
    department: str = Query(..., min_length=1),
    complaint_type: str = Query("general"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Documentation gaps for the patients seen in one department, most gaps first, and which
    checklist items are most often missing. Only patients the caller may read are included.
    Labels are documentation slots, never diagnostic content (AC-3).
    """
    from app.config.complaint_checklists import COMPLAINT_CHECKLISTS
    from app.core.authorization import AuthorizationService
    from app.models.patient import Patient
    from app.models.visit import Visit
    from sqlalchemy import or_

    _assert_department_allowed(current_user, department)
    if complaint_type not in COMPLAINT_CHECKLISTS:
        complaint_type = "general"
    dept = _department_by_name(db, department)
    enabled = _enabled_for(db, dept)
    if not enabled:
        return CompletenessOverview(department=department, complaint_type=complaint_type, enabled=False,
                                    patients_checked=0, truncated=False, patients=[], missing_by_field=[])

    query = (
        db.query(Visit.patient_id)
        .join(Patient, Patient.patient_id == Visit.patient_id)
        .filter(Visit.department == department, or_(Patient.status.is_(None), Patient.status != "merged"))
        .distinct()
    )
    access = AuthorizationService.get_patient_access_filter(current_user, Visit.patient_id)
    if access is not None:
        query = query.filter(access)
    ids = [row[0] for row in query.limit(OVERVIEW_LIMIT + 1).all()]
    truncated = len(ids) > OVERVIEW_LIMIT
    ids = ids[:OVERVIEW_LIMIT]

    service = CompletenessService(db)
    patients = {str(p.patient_id): p for p in db.query(Patient).filter(Patient.patient_id.in_(ids)).all()} if ids else {}
    rows: list[PatientGaps] = []
    gaps: dict[str, int] = {}
    for pid in ids:
        try:
            result = service.check(patient_id=str(pid), complaint_type=complaint_type,
                                   department_id=str(dept.id) if dept else "00000000-0000-0000-0000-000000000000")
        except ValueError:
            continue
        missing = [m.field_label for m in result.missing_fields]
        for label in missing:
            gaps[label] = gaps.get(label, 0) + 1
        patient = patients.get(str(pid))
        rows.append(PatientGaps(
            patient_id=str(pid), name=getattr(patient, "name", None), mrn=getattr(patient, "mrn", None),
            total_required=result.total_required, total_documented=result.total_documented, missing_fields=missing,
            documented_fields=result.documented_fields,
        ))
    rows.sort(key=lambda r: (-len(r.missing_fields), (r.name or "").lower()))
    order = COMPLAINT_CHECKLISTS[complaint_type]
    by_field = sorted(gaps.items(), key=lambda kv: (-kv[1], order.index(kv[0]) if kv[0] in order else 99))
    return CompletenessOverview(
        department=department, complaint_type=complaint_type, enabled=True, patients_checked=len(rows),
        truncated=truncated, patients=rows, missing_by_field=[FieldGapCount(label=k, count=v) for k, v in by_field],
    )


@router.put("/settings", response_model=DepartmentToggleOut)
def set_department_completeness(
    payload: DepartmentToggleIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Turn completeness flagging on or off for a department, by name. Audited."""
    from app.models.department import Department
    from app.services import audit_service

    check_admin_role(current_user)
    name = payload.department.strip()
    if not name:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Department is required.")
    _assert_department_allowed(current_user, name)
    dept = _department_by_name(db, name)
    if dept is None:
        dept = Department(name=name)
        db.add(dept)
        db.flush()
    setting = db.query(DepartmentCompletenessSetting).filter(DepartmentCompletenessSetting.department_id == str(dept.id)).first()
    now = datetime.now(timezone.utc)
    if setting is None:
        setting = DepartmentCompletenessSetting(department_id=str(dept.id), enabled=payload.enabled, updated_at=now, updated_by=str(current_user.id))
        db.add(setting)
    else:
        setting.enabled = payload.enabled
        setting.updated_at = now
        setting.updated_by = str(current_user.id)
    db.commit()
    audit_service.write_entry(
        db=db, actor_user_id=current_user.id, action_type="completeness_setting_changed",
        target_entity=f"department:{name}", rationale=f"Completeness flagging {'turned on' if payload.enabled else 'turned off'} for {name}",
    )
    return DepartmentToggleOut(department=name, enabled=payload.enabled)


@router.post("/check", response_model=CompletenessCheckResponse)
def check_completeness(
    request: CompletenessCheckRequest,
    department_id: UUID = Query(..., description="Department ID to evaluate toggle settings"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Check documentation completeness for a patient by complaint type.
    Accessible to Doctors and Admins.
    """
    from app.core.authorization import AuthorizationService, Operation
    AuthorizationService.assert_can_access_patient(current_user, str(request.patient_id), Operation.READ, db=db)
    service = CompletenessService(db)
    try:
        response = service.check(
            patient_id=request.patient_id,
            complaint_type=request.complaint_type,
            department_id=department_id,
        )
        return response
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))


@router.get("/settings/{department_id}", response_model=DepartmentSettingOut)
def get_department_setting(
    department_id: UUID,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Get completeness feature setting for department. Restricted to Admin roles.
    """
    check_admin_role(current_user)
    dept_str = str(department_id)
    setting = db.query(DepartmentCompletenessSetting).filter(DepartmentCompletenessSetting.department_id == dept_str).first()
    if setting is None:
        return DepartmentSettingOut(department_id=department_id, enabled=True)
    return setting


@router.put("/settings/{department_id}", response_model=DepartmentSettingOut)
def update_department_setting(
    department_id: UUID,
    payload: DepartmentSettingIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Update or create completeness feature setting for department. Restricted to Admin roles.
    """
    check_admin_role(current_user)
    dept_str = str(department_id)
    setting = db.query(DepartmentCompletenessSetting).filter(DepartmentCompletenessSetting.department_id == dept_str).first()

    user_id_str = str(current_user.id) if hasattr(current_user, "id") else None

    if setting is None:
        setting = DepartmentCompletenessSetting(
            department_id=dept_str,
            enabled=payload.enabled,
            updated_at=datetime.now(timezone.utc),
            updated_by=user_id_str,
        )
        db.add(setting)
    else:
        setting.enabled = payload.enabled
        setting.updated_at = datetime.now(timezone.utc)
        setting.updated_by = user_id_str

    db.commit()
    db.refresh(setting)
    return setting
