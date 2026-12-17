import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user import UserRole
from app.core.security import User, get_current_user
from app.schemas.dashboard import DepartmentDashboardResponse, HospitalDashboardResponse
from app.services.dashboard_service import get_department_dashboard, get_hospital_dashboard
from app.services.audit_service import write_entry
from app.services.dashboard_export_service import build_dashboard_csv, build_dashboard_pdf, build_dashboard_xlsx
from app.core.authorization import AuthorizationService

router = APIRouter(prefix="/dashboards", tags=["Dashboards"])


def _require_dashboard_access(current_user: User = Depends(get_current_user)):
    return current_user


@router.get("/department", response_model=DepartmentDashboardResponse)
async def department_dashboard(
    department: Optional[str] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    _current_user: User = Depends(_require_dashboard_access),
):
    AuthorizationService.assert_can_access_dashboard(_current_user, department=department)
    from app.services import audit_service
    audit_service.write_entry(
        db=db,
        actor_user_id=_current_user.id,
        action_type="department_dashboard_viewed",
        target_entity=f"department:{department}" if department else "hospital",
        patient_id=None,
        rationale=f"Viewed department dashboard. Filters applied: department={department}, start_date={start_date}, end_date={end_date}"
    )
    return get_department_dashboard(db, department=department, start_date=start_date, end_date=end_date)


@router.get("/departments")
async def dashboard_departments(
    db: Session = Depends(get_db),
    current_user: User = Depends(_require_dashboard_access),
):
    """Departments the caller may filter dashboards by.

    Global readers see every known department (configured or seen on a visit) and may view
    the hospital-wide dashboard; department heads see only their own departments.
    Names only, no patient data, so this read is not audited.
    """
    from app.core.authorization import Operation, ResourceType, _dept_access, _role
    from app.models.department import Department
    from app.models.visit import Visit

    if AuthorizationService._has_global_access(current_user, ResourceType.DASHBOARD, Operation.READ):
        names = {name for (name,) in db.query(Department.name).all()}
        names |= {name for (name,) in db.query(Visit.department).filter(Visit.department.isnot(None)).distinct().all()}
        return {"departments": sorted(n for n in names if n and n.strip()), "can_view_all": True}

    if _role(current_user) == UserRole.DEPARTMENT_HEAD.value:
        return {"departments": sorted(set(_dept_access(current_user))), "can_view_all": False}

    raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Role not permitted to access operational dashboards.")


def _read_beds(db: Session):
    from app.models.bed_capacity import BedCapacity, HOSPITAL_SCOPE
    from app.schemas.dashboard import BedNumbers
    rows = db.query(BedCapacity).all()
    return BedNumbers(
        hospital=next((r.beds for r in rows if r.scope == HOSPITAL_SCOPE), None),
        departments={r.scope: r.beds for r in rows if r.scope != HOSPITAL_SCOPE},
    )


@router.get("/beds")
async def get_bed_numbers(db: Session = Depends(get_db), current_user: User = Depends(_require_dashboard_access)):
    """Staffed beds used for occupancy. Numbers only, no patient data."""
    from app.core.authorization import Operation, ResourceType
    if not AuthorizationService._has_global_access(current_user, ResourceType.DASHBOARD, Operation.READ):
        from app.core.authorization import _role
        if _role(current_user) != UserRole.DEPARTMENT_HEAD.value:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Role not permitted to access operational dashboards.")
    return _read_beds(db)


@router.put("/beds")
async def set_bed_numbers(payload: dict, db: Session = Depends(get_db), current_user: User = Depends(_require_dashboard_access)):
    """
    Replace the staffed bed numbers. Administrators only; audited. A department left out
    or set to null has no number (its occupancy shows as not available).
    """
    from datetime import datetime, timezone
    from app.core.authorization import Operation
    from app.models.bed_capacity import BedCapacity, HOSPITAL_SCOPE
    from app.schemas.dashboard import BedNumbers
    AuthorizationService.assert_can_access_system_config(current_user, Operation.WRITE)

    hospital = payload.get("hospital")
    departments = payload.get("departments") or {}
    if not isinstance(departments, dict):
        raise HTTPException(status_code=422, detail="departments must map a department name to a number of beds.")

    def valid(value, where):
        if value is None:
            return None
        if isinstance(value, bool) or not isinstance(value, int) or not 1 <= value <= 100000:
            raise HTTPException(status_code=422, detail=f"{where}: enter a whole number of beds from 1 to 100000.")
        return value

    wanted = {}
    if valid(hospital, "Hospital") is not None:
        wanted[HOSPITAL_SCOPE] = hospital
    for name, beds in departments.items():
        name = str(name).strip()
        if not name or name == HOSPITAL_SCOPE or len(name) > 128:
            raise HTTPException(status_code=422, detail=f"Unknown department name: {name!r}.")
        if valid(beds, name) is not None:
            wanted[name] = beds

    before = _read_beds(db)
    db.query(BedCapacity).delete()
    now = datetime.now(timezone.utc)
    for scope, beds in wanted.items():
        db.add(BedCapacity(scope=scope, beds=beds, updated_at=now, updated_by=current_user.id))
    db.commit()
    after = _read_beds(db)
    write_entry(
        db=db,
        actor_user_id=current_user.id,
        action_type="bed_numbers_updated",
        target_entity="bed_capacity",
        patient_id=None,
        rationale="Staffed bed numbers changed",
        context={"before": before.model_dump(), "after": after.model_dump()},
    )
    return after


@router.get("/hospital", response_model=HospitalDashboardResponse)
async def hospital_dashboard(
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    _current_user: User = Depends(_require_dashboard_access),
):
    AuthorizationService.assert_can_access_dashboard(_current_user, department=None)
    from app.services import audit_service
    audit_service.write_entry(
        db=db,
        actor_user_id=_current_user.id,
        action_type="hospital_dashboard_viewed",
        target_entity="hospital",
        patient_id=None,
        rationale=f"Viewed hospital dashboard. Filters applied: start_date={start_date}, end_date={end_date}"
    )
    return get_hospital_dashboard(db, start_date=start_date, end_date=end_date)


@router.get("/hospital/export")
async def export_hospital_dashboard(
    format: str = Query(..., pattern="^(pdf|csv|xlsx)$"),
    department: Optional[str] = Query(None),
    start_date: Optional[str] = Query(None),
    end_date: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(_require_dashboard_access),
):
    AuthorizationService.assert_can_export_report(current_user, department=department)
    
    if department:
        dashboard = get_department_dashboard(db, department=department, start_date=start_date, end_date=end_date)
    else:
        dashboard = get_hospital_dashboard(db, start_date=start_date, end_date=end_date)

    if format == "pdf":
        content = build_dashboard_pdf(dashboard)
        media_type = "application/pdf"
        filename = "operations-dashboard.pdf"
    elif format == "csv":
        content = build_dashboard_csv(dashboard)
        media_type = "text/csv; charset=utf-8"
        filename = "operations-dashboard.csv"
    else:
        content = build_dashboard_xlsx(dashboard)
        media_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        filename = "operations-dashboard.xlsx"

    write_entry(
        db,
        actor_user_id=current_user.id,
        action_type="dashboard_export",
        target_entity="dashboard:hospital",
        rationale=json.dumps({"format": format, "department": department, "start_date": start_date, "end_date": end_date}),
    )
    return Response(content=content, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})
