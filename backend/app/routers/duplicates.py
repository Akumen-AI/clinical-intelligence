from typing import List, Optional
import uuid
from fastapi import APIRouter, Depends, HTTPException, status, Query
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.database import get_db
from app.core.security import get_current_user, User
from app.models.user import UserRole
from app.models.patient_duplicate_flag import PatientDuplicateFlag
from app.schemas.duplicate_flag import (
    DuplicateFlagDetail,
    DuplicateFlagListItem,
    DuplicatePatientDetail,
    DuplicatePatientSummary,
    IgnoreDuplicateRequest,
    MergePatientRequest,
    PatientDuplicateFlagResponse,
)
from app.models.patient import Patient
from app.services.duplicate_detection import MERGE_MOVES, DuplicateDetectionService, FlagAlreadyResolved, normalize_name

router = APIRouter(prefix="/duplicates", tags=["Duplicates"])


def check_admin_role(user: User):
    role_val = getattr(user.role, "value", str(user.role)).lower()
    allowed_admin_roles = {"hospital_admin", "department_head", "admin", "it"}
    if role_val not in allowed_admin_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access denied: role '{role_val}' is not permitted to perform this admin action."
        )


def _summary(patient: Optional[Patient], pid: str) -> DuplicatePatientSummary:
    if patient is None:
        return DuplicatePatientSummary(patient_id=pid)
    return DuplicatePatientSummary(
        patient_id=str(patient.patient_id), name=patient.name, mrn=patient.mrn, patient_number=patient.patient_number,
        dob=patient.dob, sex=patient.sex, status=patient.status, created_at=patient.created_at,
    )


def _compare(a: Optional[Patient], b: Optional[Patient]) -> dict:
    """How each identifying field compares, so reviewers see what matched and what did not."""
    import jellyfish

    def norm(v):
        return (v or "").strip().lower()

    out = {}
    for field in ("name", "dob", "sex", "mrn"):
        va, vb = norm(getattr(a, field, None)), norm(getattr(b, field, None))
        if not va or not vb:
            out[field] = "missing"
        elif va == vb or (field == "name" and normalize_name(va) == normalize_name(vb)):
            out[field] = "same"
        elif field == "name" and jellyfish.jaro_winkler_similarity(normalize_name(va), normalize_name(vb)) >= 0.85:
            out[field] = "similar"
        elif field == "mrn" and va[:6] == vb[:6]:
            out[field] = "similar"
        else:
            out[field] = "different"
    return out


@router.get("", response_model=List[DuplicateFlagListItem])
@router.get("/", response_model=List[DuplicateFlagListItem], include_in_schema=False)
def list_duplicate_flags(
    status_filter: Optional[str] = Query("pending", alias="status"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Doctors, Nurses, and Admins may view the duplicate flags queue.
    """
    from app.core.authorization import AuthorizationService, ResourceType, Operation
    from sqlalchemy import or_

    query = db.query(PatientDuplicateFlag)
    if status_filter:
        query = query.filter(PatientDuplicateFlag.status == status_filter)
        
    # Only show flags where the caller may read BOTH patients.
    filter_a = AuthorizationService.get_patient_access_filter(current_user, PatientDuplicateFlag.patient_a_id)
    filter_b = AuthorizationService.get_patient_access_filter(current_user, PatientDuplicateFlag.patient_b_id)
    if filter_a is not None:
        query = query.filter(filter_a, filter_b)
    
    flags = query.order_by(PatientDuplicateFlag.flagged_at.desc()).all()
    ids = {str(f.patient_a_id) for f in flags} | {str(f.patient_b_id) for f in flags}
    patients = {str(p.patient_id): p for p in db.query(Patient).filter(Patient.patient_id.in_(ids)).all()} if ids else {}
    out = []
    for f in flags:
        item = DuplicateFlagListItem.model_validate(f, from_attributes=True)
        item.patient_a = _summary(patients.get(str(f.patient_a_id)), str(f.patient_a_id))
        item.patient_b = _summary(patients.get(str(f.patient_b_id)), str(f.patient_b_id))
        out.append(item)
    return out


@router.get("/{flag_id}", response_model=DuplicateFlagDetail)
def get_duplicate_flag(
    flag_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    One flagged pair, side by side, with what a merge would move from each record.
    The caller must be able to read both patients. Diagnoses are never read (AC-3).
    """
    from app.core.authorization import AuthorizationService, Operation
    from sqlalchemy import func

    flag = db.query(PatientDuplicateFlag).filter(PatientDuplicateFlag.id == flag_id).first()
    if not flag:
        raise HTTPException(status_code=404, detail="Flag not found")
    for pid in (flag.patient_a_id, flag.patient_b_id):
        AuthorizationService.assert_can_access_patient(current_user, str(pid), Operation.READ, db=db)

    def detail(pid: str):
        patient = db.query(Patient).filter(Patient.patient_id == pid).first()
        records = {
            key: int(db.query(func.count()).select_from(model).filter(model.patient_id == pid).scalar() or 0)
            for key, model in MERGE_MOVES.items()
        }
        return patient, DuplicatePatientDetail(**_summary(patient, pid).model_dump(), records=records)

    pa, a = detail(str(flag.patient_a_id))
    pb, b = detail(str(flag.patient_b_id))
    item = DuplicateFlagDetail.model_validate(flag, from_attributes=True)
    item.patient_a, item.patient_b = a, b
    item.comparison = _compare(pa, pb)
    return item


@router.post("/{flag_id}/merge")
def merge_duplicate_patients(
    flag_id: str,
    payload: MergePatientRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Merge duplicate patient record. Restricted to admin role only.
    """
    check_admin_role(current_user)
    flag = db.query(PatientDuplicateFlag).filter(PatientDuplicateFlag.id == flag_id).first()
    if not flag:
        raise HTTPException(status_code=404, detail="Flag not found")
        
    from app.core.authorization import AuthorizationService, Operation
    for pid in (flag.patient_a_id, flag.patient_b_id):
        AuthorizationService.assert_can_access_patient(current_user, str(pid), Operation.WRITE, db=db, allow_department_write=True)

    service = DuplicateDetectionService()
    try:
        keep_patient = service.merge_patients(
            db=db,
            flag_id=flag_id,
            keep_patient_id=payload.keep_patient_id,
            current_user=current_user
        )
        return {
            "status": "success",
            "message": f"Patient merged successfully into {keep_patient.patient_id}",
            "keep_patient_id": keep_patient.patient_id
        }
    except FlagAlreadyResolved as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.post("/{flag_id}/ignore", response_model=PatientDuplicateFlagResponse)
def ignore_duplicate_flag(
    flag_id: str,
    payload: Optional[IgnoreDuplicateRequest] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Ignore a duplicate flag. Restricted to admin role only.
    """
    check_admin_role(current_user)
    flag = db.query(PatientDuplicateFlag).filter(PatientDuplicateFlag.id == flag_id).first()
    if not flag:
        raise HTTPException(status_code=404, detail="Flag not found")
        
    from app.core.authorization import AuthorizationService, Operation
    for pid in (flag.patient_a_id, flag.patient_b_id):
        AuthorizationService.assert_can_access_patient(current_user, str(pid), Operation.WRITE, db=db, allow_department_write=True)

    service = DuplicateDetectionService()
    try:
        flag = service.ignore_flag(db=db, flag_id=flag_id, current_user=current_user, reason=payload.reason if payload else None)
        return flag
    except FlagAlreadyResolved as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc))


@router.post("/scan")
def trigger_duplicate_scan(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Manually trigger duplicate detection scan. Restricted to admin role only.
    """
    check_admin_role(current_user)
    service = DuplicateDetectionService()
    created_flags = service.scan_all_patients(db=db)
    return {
        "status": "success",
        "created_flags_count": len(created_flags),
        "created_flags": [str(f.id) for f in created_flags]
    }
