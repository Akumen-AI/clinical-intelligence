from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from sqlalchemy import or_

from app.database import get_db
from app.models.patient import Patient
from app.models.document import Document
from app.models.clinical_entities import Diagnosis, Medication, LabResult, Allergy
from app.schemas.patient import PatientCreate, PatientUpdate, PatientResponse, PatientProfileResponse, AskRequest, AskResponse, SourceResponse
from app.core.security import User
from app.models.user import UserRole
from app.core.authorization import AuthorizationService, Operation, ResourceType
from fastapi import Query, Request, Response
from app.services.context_panel_service import ContextPanelService

router = APIRouter(
    prefix="/patients",
    tags=["Patient Identity"]
)


@router.get("/next-mrn")
def get_next_mrn(db: Session = Depends(get_db)):
    """Get the next available sequential MRN."""
    count = db.query(Patient).count()
    highest = db.query(Patient.mrn).filter(Patient.mrn.like('MRN-%')).all()
    max_num = 2000
    for row in highest:
        try:
            num = int(row[0].split('-')[1])
            # Only consider numbers in the seeded range (e.g., up to 99999)
            # to ignore previously generated date-based random MRNs
            if num > max_num and num < 100000:
                max_num = num
        except (ValueError, IndexError):
            pass
    
    next_num = max(max_num + 1, 2001 + count)
    return {"next_mrn": f"MRN-{next_num}"}


@router.post("", response_model=PatientResponse, status_code=status.HTTP_201_CREATED)
def create_patient(patient_in: PatientCreate, http_request: Request, db: Session = Depends(get_db)):
    """Create a new patient record.

    A doctor or nurse who registers a patient (e.g. while linking an unmatched document in
    the review queue) is given access to that record; without it they could not link the
    document they are working on. Every creation is audited.
    """
    if patient_in.mrn:
        existing = db.query(Patient).filter(Patient.mrn == patient_in.mrn).first()
        if existing:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Patient with MRN '{patient_in.mrn}' already exists."
            )
            
    patient_number = patient_in.patient_number
    if not patient_number:
        count = db.query(Patient).count()
        patient_number = f"PT-{1001 + count}"

    patient = Patient(
        patient_number=patient_number,
        mrn=patient_in.mrn,
        name=patient_in.name,
        dob=patient_in.dob,
        sex=patient_in.sex
    )
    db.add(patient)
    db.commit()
    db.refresh(patient)

    actor = getattr(http_request.state, "user", None)
    granted = False
    if actor is not None and str(getattr(actor.role, "value", actor.role)).lower() in (UserRole.DOCTOR.value, UserRole.NURSE.value):
        from app.models.user import User as DBUser
        db_user = db.query(DBUser).filter(DBUser.id == actor.id).first()
        if db_user and patient.patient_id not in (db_user.patient_access or []):
            db_user.patient_access = sorted(set(db_user.patient_access or []) | {patient.patient_id})
            db.commit()
            granted = True
    if actor is not None:
        from app.services import audit_service
        audit_service.write_entry(
            db=db,
            actor_user_id=actor.id,
            action_type="patient_created",
            target_entity=f"patient:{patient.patient_id}",
            patient_id=patient.patient_id,
            outcome="success",
            rationale="Patient registered" + ("; creator given access to the record" if granted else ""),
            context={"mrn": patient.mrn, "creator_access_granted": granted},
        )
    return patient


@router.get("/{patient_id}/records", response_model=PatientProfileResponse)
def get_patient_records(
    patient_id: str,
    http_request: Request,
    db: Session = Depends(get_db)
):
    """Get a full patient profile including related clinical records."""
    patient = db.query(Patient).filter(Patient.patient_id == patient_id).first()
    if not patient:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Patient not found."
        )

    current_user = http_request.state.user
    AuthorizationService.assert_can_access_patient(current_user, patient.patient_id, Operation.READ)

    documents = db.query(Document).filter(Document.patient_id == patient_id).all()
    diagnoses = db.query(Diagnosis).filter(Diagnosis.patient_id == patient_id).all()
    medications = db.query(Medication).filter(Medication.patient_id == patient_id).all()
    lab_results = db.query(LabResult).filter(LabResult.patient_id == patient_id).all()
    allergies = db.query(Allergy).filter(Allergy.patient_id == patient_id).all()

    return {
        "patient": patient,
        "documents": documents,
        "diagnoses": diagnoses,
        "medications": medications,
        "lab_results": lab_results,
        "allergies": allergies
    }


@router.get("", response_model=List[PatientResponse])
def list_patients(
    http_request: Request,
    response: Response,
    search: Optional[str] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db)
):
    """List the patients the caller may see, with optional search by name or MRN.

    The total number of matches is returned in the ``X-Total-Count`` header.
    """
    query = db.query(Patient)
    if search:
        search_term = f"%{search}%"
        query = query.filter(
            or_(
                Patient.name.ilike(search_term),
                Patient.mrn.ilike(search_term)
            )
        )
        
    current_user = http_request.state.user
    
    patient_filter = AuthorizationService.get_patient_access_filter(current_user, Patient.patient_id)
    if patient_filter is not None:
        query = query.filter(patient_filter)
        
    response.headers["X-Total-Count"] = str(query.count())
    return query.order_by(Patient.name.asc()).offset(skip).limit(limit).all()


@router.get("/{patient_id}", response_model=PatientResponse)
def get_patient(
    patient_id: str,
    http_request: Request,
    db: Session = Depends(get_db)
):
    """Get a patient by ID, MRN, or OP ID."""
    patient = db.query(Patient).filter(
        or_(
            Patient.patient_id == patient_id,
            Patient.patient_number == patient_id,
            Patient.mrn == patient_id
        )
    ).first()
    if not patient:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Patient not found."
        )

    current_user = http_request.state.user
    AuthorizationService.assert_can_access_patient(current_user, patient.patient_id, Operation.READ)

    return patient


@router.patch("/{patient_id}", response_model=PatientResponse)
def update_patient(patient_id: str, patient_in: PatientUpdate, http_request: Request, db: Session = Depends(get_db)):
    """Update a patient."""
    patient = db.query(Patient).filter(Patient.patient_id == patient_id).first()
    if not patient:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Patient not found."
        )
        
    current_user = http_request.state.user
    AuthorizationService.assert_can_access_patient(current_user, patient.patient_id, Operation.WRITE)
        
    if patient_in.mrn and patient_in.mrn != patient.mrn:
        existing = db.query(Patient).filter(Patient.mrn == patient_in.mrn).first()
        if existing:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Patient with MRN '{patient_in.mrn}' already exists."
            )

    update_data = patient_in.model_dump(exclude_unset=True)
    for key, value in update_data.items():
        setattr(patient, key, value)
        
    db.commit()
    db.refresh(patient)
    return patient


@router.get("/{patient_id}/sources/{field_id}", response_model=SourceResponse)
def get_value_source(patient_id: str, field_id: str, http_request: Request, db: Session = Depends(get_db)):
    """Where one value in this patient's record came from: the document, the place on the page,
    the extraction confidence, and who verified it. 404 unless the field belongs to this patient,
    so field ids cannot be used to read other patients' documents."""
    from app.models.extracted_field import ExtractedField
    from app.models.pending_review import PendingReview, ReviewStatus
    from app.models.user import User as DBUser

    AuthorizationService.assert_can_access_patient(http_request.state.user, patient_id, Operation.READ)
    field = db.query(ExtractedField).filter(ExtractedField.field_id == field_id).first()
    doc = db.query(Document).filter(Document.document_id == field.document_id).first() if field else None
    if not field or not doc or doc.patient_id != patient_id:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Source not found for this patient.")

    review = (
        db.query(PendingReview)
        .filter(
            PendingReview.document_id == doc.document_id,
            PendingReview.field_name == field.field_name,
            PendingReview.status != ReviewStatus.PENDING,
        )
        .order_by(PendingReview.reviewed_at.desc())
        .first()
    )
    reviewer_id = (review.reviewer_id if review else None) or field.reviewer_id
    reviewer = None
    if reviewer_id:
        try:
            import uuid as _uuid
            reviewer = db.query(DBUser).filter(DBUser.id == _uuid.UUID(str(reviewer_id))).first()
        except ValueError:
            reviewer = None

    return SourceResponse(
        field_id=field.field_id,
        field_name=field.field_name,
        value=field.raw_value,
        verified_value=field.verified_value,
        confidence_score=field.confidence_score,
        verification_status=field.verification_status or "pending",
        bounding_box=field.bounding_box if isinstance(field.bounding_box, dict) else None,
        document_id=doc.document_id,
        filename=doc.filename,
        document_type=doc.document_type,
        uploaded_at=doc.uploaded_at,
        verified_by=reviewer.email if reviewer else None,
        verified_at=review.reviewed_at if review else None,
    )


@router.get("/{patient_id}/context-panel")
def get_context_panel(
    patient_id: str,
    http_request: Request,
    db: Session = Depends(get_db),
):
    """
    Story 10.1 / FR-32 — Proactive context panel.

    Returns medications, allergies, prior lab results, and history
    sourced exclusively from the canonical record.

    AC-3 contract: Diagnoses are NEVER included in this response.
    No icd10_code or condition label is returned.
    """
    # ── RBAC gate (must be first) ──────────────────────────────────────
    patient = db.query(Patient).filter(
        or_(
            Patient.patient_id == patient_id,
            Patient.patient_number == patient_id,
            Patient.mrn == patient_id,
        )
    ).first()
    if not patient:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient not found.")

    current_user = http_request.state.user
    AuthorizationService.assert_can_access_patient(current_user, patient.patient_id, Operation.READ)

    # ── Build panel (AC-2: canonical DB only, AC-3: no diagnoses) ─────
    panel = ContextPanelService().build_context(db, patient.patient_id)
    return panel.to_dict()


from app.core.rate_limit import limiter

@router.post("/{patient_id}/ask", response_model=AskResponse)
@limiter.limit("20/minute")
def ask_patient_question(
    patient_id: str, 
    payload: AskRequest, 
    request: Request,
    db: Session = Depends(get_db)
):
    """
    Ask a natural-language question about a specific patient's documents using RAG.
    Retrieval is strictly scoped to this patient's indexed documents.
    """
    patient = db.query(Patient).filter(
        or_(
            Patient.patient_id == patient_id,
            Patient.patient_number == patient_id,
            Patient.mrn == patient_id
        )
    ).first()
    if not patient:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Patient not found."
        )

    current_user = request.state.user

    AuthorizationService.assert_can_access_patient(current_user, patient.patient_id, Operation.READ)
        
    from app.services.rag_service import generate_answer
    from app.services import audit_service
    try:
        answer, citations, conv_id = generate_answer(
            db=db, 
            patient_id=patient.patient_id, 
            question=payload.question,
            user_id=current_user.id,
            conversation_id=payload.conversation_id
        )
        return AskResponse(
            answer=answer,
            conversation_id=conv_id,
            source_documents=citations,
            citations=citations
        )
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate answer: {repr(e)}"
        )
