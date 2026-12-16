from typing import List, Union, Optional
import mimetypes
import os
from fastapi import APIRouter, Depends, UploadFile, File, HTTPException, Request, Response, Query, status, BackgroundTasks
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas.upload import (
    DocumentResponse, 
    DocumentUploadItem, 
    RejectedUploadItem,
    UploadSummaryResponse,
    UploadLogResponse,
    ErrorResponseSchema,
    PatientLinkRequest,
    DocumentStatusResponse,
    DocumentJobStatusResponse,
    MessageResponse,
    ReprocessResponse,
)
from app.services import upload_service
from app.services.validation_service import ValidationService
from app.utils.validators import FileValidationError
from app.tasks.dispatch import enqueue
from app.config import settings
from pydantic import BaseModel
from app.core.authorization import AuthorizationService, ResourceType, Operation

class WatchedFolderConfigResponse(BaseModel):
    path: str
    source: str
    poll_interval_seconds: Optional[int] = None

class WatchedFolderUpdateRequest(BaseModel):
    path: str

router = APIRouter(
    prefix="/documents",
    tags=["Document Intake & Validation (Epic 1.1 & 1.3)"]
)

@router.get("/config/watched-folder", response_model=WatchedFolderConfigResponse)
async def get_watched_folder_config(request: Request, db: Session = Depends(get_db)):
    AuthorizationService.assert_can_access_system_config(request.state.user, Operation.READ)
    from app.services.watched_folder_config_service import get_watched_folder_path_info, get_watched_folder_interval
    path, source = get_watched_folder_path_info(db)
    interval = get_watched_folder_interval(db)
    return WatchedFolderConfigResponse(path=path, source=source, poll_interval_seconds=interval)

@router.put("/config/watched-folder", response_model=WatchedFolderConfigResponse)
async def update_watched_folder_config(
    request_data: WatchedFolderUpdateRequest,
    request: Request,
    db: Session = Depends(get_db)
):
    AuthorizationService.assert_can_access_system_config(request.state.user, Operation.WRITE)
    from app.services.watched_folder_config_service import set_watched_folder_path, get_watched_folder_interval
    try:
        path, source = set_watched_folder_path(request_data.path, db)
        interval = get_watched_folder_interval(db)
        return WatchedFolderConfigResponse(path=path, source=source, poll_interval_seconds=interval)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

from app.core.rate_limit import limiter


def _queue_processing(db: Session, doc, actor_id, correlation_id, background_tasks: BackgroundTasks) -> None:
    """Hand the document to the pipeline. If the queue is down, fail loudly and visibly."""
    from app.tasks.document_tasks import process_document_task
    from app.tasks.dispatch import QueueUnavailableError
    from app.models.document import DocumentStatus
    try:
        enqueue(process_document_task, doc.document_id, str(actor_id), correlation_id, background_tasks=background_tasks)
    except QueueUnavailableError:
        doc.status = DocumentStatus.FAILED.value
        doc.rejection_reason = "Processing queue unavailable; the document was stored but not processed. Re-upload once the queue is back."
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Document stored but the processing queue is unavailable. Please retry shortly.",
        )


@router.post(
    "/upload",
    response_model=UploadSummaryResponse,
    status_code=status.HTTP_201_CREATED,
    responses={
        400: {
            "model": ErrorResponseSchema,
            "description": "Validation failed: Unsupported file type, corrupted file, empty file, or oversized file."
        }
    }
)
@limiter.limit("10/minute")
async def upload_documents(
    request: Request,
    background_tasks: BackgroundTasks,
    files: List[UploadFile] = File(...),
    db: Session = Depends(get_db)
):
    """
    POST /api/v1/documents/upload
    
    Accepts clinical documents (PDF, PNG, JPG, JPEG, TIFF) individually or in bulk.
    Validates file extensions, MIME types, sizes (MAX_UPLOAD_MB, default 20MB), and file readability/corruption before queueing.
    
    - Invalid files are REJECTED, recorded in `UploadLog`, and barred from queueing.
    - Valid files are saved, assigned `QUEUED` status, recorded in `UploadLog`, and queued for processing.
    """
    if not files:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No files provided in upload request."
        )

    client_ip = request.client.host if request.client else "unknown"

    # Single File Upload Flow
    if len(files) == 1:
        file = files[0]
        
        file.file.seek(0, 2)
        size = file.file.tell()
        file.file.seek(0)
        if size > settings.max_upload_bytes:
            raise HTTPException(status_code=413, detail=f"File {file.filename} exceeds {settings.MAX_UPLOAD_MB}MB limit")
            
        try:
            actor_id = request.state.user.id
            doc = await upload_service.process_single_upload(db, file, actor_id, client_ip)
            
            _queue_processing(db, doc, actor_id, getattr(request.state, "correlation_id", None), background_tasks)
            
            accepted_item = DocumentUploadItem(
                document_id=doc.document_id,
                filename=doc.filename,
                status=doc.status,
                filetype=doc.filetype
            )
            return UploadSummaryResponse(
                total_uploaded=1,
                accepted_count=1,
                rejected_count=0,
                accepted=[accepted_item],
                rejected=[]
            )
        except FileValidationError as e:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=e.message
            )

    # Multi-File Bulk Upload Flow
    accepted_items: List[DocumentUploadItem] = []
    rejected_items: List[RejectedUploadItem] = []

    for file in files:
        file.file.seek(0, 2)
        size = file.file.tell()
        file.file.seek(0)
        if size > settings.max_upload_bytes:
            rejected_items.append(
                RejectedUploadItem(
                    filename=file.filename or "unknown",
                    reason=f"File exceeds {settings.MAX_UPLOAD_MB}MB limit",
                    status="REJECTED"
                )
            )
            continue
            
        try:
            actor_id = request.state.user.id
            doc = await upload_service.process_single_upload(db, file, actor_id, client_ip)
            
            _queue_processing(db, doc, actor_id, getattr(request.state, "correlation_id", None), background_tasks)
            
            accepted_items.append(
                DocumentUploadItem(
                    document_id=doc.document_id,
                    filename=doc.filename,
                    status=doc.status,
                    filetype=doc.filetype
                )
            )
        except FileValidationError as e:
            rejected_items.append(
                RejectedUploadItem(
                    filename=file.filename or "unknown",
                    reason=e.message,
                    status="REJECTED"
                )
            )

    # If all files failed validation in a multi-file upload, raise HTTP 400 with first failure reason or summary
    if len(accepted_items) == 0 and len(rejected_items) > 0:
        first_reason = rejected_items[0].reason
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"All files rejected: {first_reason}" if len(rejected_items) == 1 else f"Validation failed for all uploaded files. Reason: {first_reason}"
        )

    return UploadSummaryResponse(
        total_uploaded=len(files),
        accepted_count=len(accepted_items),
        rejected_count=len(rejected_items),
        accepted=accepted_items,
        rejected=rejected_items
    )

@router.get("/upload-logs", response_model=List[UploadLogResponse])
async def get_upload_logs(
    request: Request,
    skip: int = 0,
    limit: int = 100,
    status_filter: Optional[str] = Query(None, alias="status", description="ACCEPTED or REJECTED"),
    filename: Optional[str] = Query(None, description="Part of the file name"),
    db: Session = Depends(get_db)
):
    """
    GET /api/v1/documents/upload-logs

    Retrieve audit history of all accepted and rejected file upload attempts, newest first.
    """
    AuthorizationService.assert_can_access_audit_logs(request.state.user)
    return ValidationService.get_upload_logs(db, skip=skip, limit=limit, status=status_filter, filename=filename)

@router.get("/{document_id}/page", include_in_schema=False)
async def get_document_page(document_id: str, request: Request, db: Session = Depends(get_db)):
    """Page 1 of the document as a JPEG, for showing where a value was read from."""
    from app.services.document_render import jpeg_bytes, render_document_image
    AuthorizationService.assert_can_access_document(db, request.state.user, document_id, Operation.READ)
    doc = upload_service.get_document_by_id(db, document_id)
    if not doc or not doc.raw_uri:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")
    ft = (doc.filetype or "").lower()
    if ft.startswith("text") or ft in ("txt", ".txt"):
        raise HTTPException(status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE, detail="This document is text and has no page to show.")
    try:
        img = render_document_image(doc.raw_uri, doc.filetype)
    except FileNotFoundError:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Original file is unavailable")
    except Exception as exc:  # unreadable or unsupported file
        import logging
        logging.getLogger(__name__).warning("document_page_render_failed", extra={"document_id": document_id, "error": str(exc)})
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="This document could not be shown as a page.")
    return Response(
        content=jpeg_bytes(img),
        media_type="image/jpeg",
        headers={"Cache-Control": "no-store, no-cache, must-revalidate, max-age=0", "Pragma": "no-cache"},
    )


@router.get("/{document_id}/file", include_in_schema=False)
async def get_document_file(document_id: str, request: Request, db: Session = Depends(get_db)):
    """Stream the original uploaded file securely."""
    AuthorizationService.assert_can_access_document(db, request.state.user, document_id, Operation.READ)
    doc = upload_service.get_document_by_id(db, document_id)
    if not doc or not doc.raw_uri:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found")

    filename = os.path.basename(doc.raw_uri)
    filepath = upload_service.storage_provider.get_path(filename)
    if not filepath:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Original file is unavailable")

    media_type = mimetypes.guess_type(doc.filename or filepath)[0] or "application/octet-stream"
    
    headers = {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        "Pragma": "no-cache",
        "Expires": "0",
        "Content-Disposition": f'inline; filename="{doc.filename}"'
    }
    return FileResponse(filepath, media_type=media_type, headers=headers)

@router.get("", response_model=List[DocumentResponse])
async def list_documents(
    request: Request,
    response: Response,
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    needs_review: Optional[bool] = None,
    document_type: Optional[str] = None,
    db: Session = Depends(get_db)
):
    """
    GET /api/v1/documents

    Paginated list of the documents the caller may see (newest first). The total number of
    matching documents is returned in the ``X-Total-Count`` header.
    """
    from sqlalchemy import or_
    from app.models.document import Document

    query = upload_service.documents_query(db, needs_review=needs_review, document_type=document_type)

    # Record-level scoping in SQL (same rules as AuthorizationService.assert_can_access_document).
    user = request.state.user
    if not AuthorizationService._has_global_access(user, ResourceType.DOCUMENT, Operation.READ):
        patient_filter = AuthorizationService.get_patient_access_filter(user, Document.patient_id)
        role = getattr(getattr(user, "role", None), "value", getattr(user, "role", None))
        if role in ("doctor", "nurse"):
            # Unlinked documents are visible to clinical staff so they can be reviewed/linked.
            query = query.filter(or_(patient_filter, Document.patient_id.is_(None)))
        else:
            query = query.filter(patient_filter)

    response.headers["X-Total-Count"] = str(query.count())
    docs = query.offset(skip).limit(limit).all()

    # Patient names and pending review counts for this page, in two queries (not one per row).
    from sqlalchemy import func
    from app.models.patient import Patient
    from app.models.pending_review import PendingReview, ReviewStatus
    ids = [d.document_id for d in docs]
    patient_ids = {d.patient_id for d in docs if d.patient_id}
    names = dict(db.query(Patient.patient_id, Patient.name).filter(Patient.patient_id.in_(patient_ids)).all()) if patient_ids else {}
    pending = dict(
        db.query(PendingReview.document_id, func.count(PendingReview.id))
        .filter(PendingReview.document_id.in_(ids), PendingReview.status == ReviewStatus.PENDING)
        .group_by(PendingReview.document_id)
        .all()
    ) if ids else {}
    return [
        DocumentResponse(
            document_id=doc.document_id,
            filename=doc.filename,
            status=doc.status,
            uploaded_at=doc.uploaded_at,
            raw_uri=doc.raw_uri,
            filetype=doc.filetype,
            processed_uri=doc.processed_uri,
            processing_time_ms=doc.processing_time_ms,
            document_type=doc.document_type,
            classification_confidence=doc.classification_confidence,
            needs_manual_review=doc.needs_manual_review,
            rejection_reason=doc.rejection_reason,
            patient_id=doc.patient_id,
            patient_name=names.get(doc.patient_id),
            pending_fields=pending.get(doc.document_id, 0),
        )
        for doc in docs
    ]

@router.get("/{document_id}", response_model=DocumentResponse)
async def get_document(document_id: str, request: Request, db: Session = Depends(get_db)):
    """
    GET /api/v1/documents/{document_id}
    
    Retrieve specific document metadata by UUID.
    """
    AuthorizationService.assert_can_access_document(db, request.state.user, document_id, Operation.READ)
    doc = upload_service.get_document_by_id(db, document_id)
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document with ID '{document_id}' not found."
        )
    return DocumentResponse(
        document_id=doc.document_id,
        filename=doc.filename,
        status=doc.status,
        uploaded_at=doc.uploaded_at,
        raw_uri=doc.raw_uri,
        filetype=doc.filetype,
        processed_uri=doc.processed_uri,
        processing_time_ms=doc.processing_time_ms,
        document_type=doc.document_type,
        classification_confidence=doc.classification_confidence,
        needs_manual_review=doc.needs_manual_review,
        rejection_reason=doc.rejection_reason,
    )

@router.get("/{document_id}/status", response_model=DocumentStatusResponse)
async def get_document_status(document_id: str, request: Request, db: Session = Depends(get_db)):
    """
    GET /api/v1/documents/{document_id}/status
    
    Poll pipeline stage for one document.
    """
    AuthorizationService.assert_can_access_document(db, request.state.user, document_id, Operation.READ)
    doc = upload_service.get_document_by_id(db, document_id)
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document with ID '{document_id}' not found."
        )
    return {
        "document_id": doc.document_id,
        "status": doc.status,
        "document_type": doc.document_type,
        "classification_confidence": doc.classification_confidence,
        "needs_manual_review": doc.needs_manual_review,
        "rejection_reason": doc.rejection_reason,
    }

@router.get("/{document_id}/job-status", response_model=DocumentJobStatusResponse)
async def get_document_job_status(document_id: str, request: Request, db: Session = Depends(get_db)):
    """
    GET /api/v1/documents/{document_id}/job-status
    
    Provides job readiness and state polling specifically designed for the UI's progress indicator.
    """
    AuthorizationService.assert_can_access_document(db, request.state.user, document_id, Operation.READ)
    doc = upload_service.get_document_by_id(db, document_id)
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document with ID '{document_id}' not found."
        )
    return {
        "document_id": doc.document_id,
        "status": doc.status,
        "error_message": doc.rejection_reason,
        "classification_confidence": doc.classification_confidence,
        "needs_manual_review": doc.needs_manual_review,
        "processing_time_ms": doc.processing_time_ms
    }


@router.delete("/{document_id}", status_code=status.HTTP_200_OK, response_model=MessageResponse)
async def delete_document(document_id: str, request: Request, db: Session = Depends(get_db)):
    """
    DELETE /api/v1/documents/{document_id}

    Soft-delete a document. It disappears from every list, patient view, report and RAG
    answer; the source file, raw extraction, correction history and audit trail are kept.
    """
    AuthorizationService.assert_can_access_document(db, request.state.user, document_id, Operation.DELETE)
    deleted = upload_service.delete_document(db, document_id, actor_user_id=request.state.user.id)
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document with ID '{document_id}' not found."
        )
    return {"message": f"Document '{document_id}' deleted successfully."}

@router.delete("", status_code=status.HTTP_200_OK, response_model=MessageResponse)
async def delete_all_documents(request: Request, db: Session = Depends(get_db)):
    """
    DELETE /api/v1/documents

    Soft-delete all documents (admin only). Same retention semantics as single delete.
    """
    if not AuthorizationService._has_global_access(request.state.user, ResourceType.DOCUMENT, Operation.DELETE):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only global admins can delete all documents.")
    count = upload_service.delete_all_documents(db, actor_user_id=request.state.user.id)
    return {"message": f"Deleted {count} document(s) successfully.", "count": count}

REPROCESSABLE_STATUSES = {"failed", "pending_review"}


@router.post("/{document_id}/reprocess", status_code=status.HTTP_202_ACCEPTED, response_model=ReprocessResponse)
async def reprocess_document(
    document_id: str,
    request: Request,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
):
    """
    POST /api/v1/documents/{document_id}/reprocess

    Re-run the pipeline for a document that ended in ``failed`` or ``pending_review``.
    Pending review items from the superseded attempt are withdrawn; the new extraction
    run supersedes the old one, so history is kept.
    """
    from app.models.document import DocumentStatus
    from app.models.pending_review import PendingReview, ReviewStatus
    from app.services import audit_service

    AuthorizationService.assert_can_access_document(db, request.state.user, document_id, Operation.WRITE)
    doc = upload_service.get_document_by_id(db, document_id)
    if not doc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Document not found.")
    current = getattr(doc.status, "value", doc.status)
    if str(current).lower() not in REPROCESSABLE_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Only failed or pending_review documents can be reprocessed (status is '{current}').",
        )

    withdrawn = db.query(PendingReview).filter(
        PendingReview.document_id == document_id, PendingReview.status == ReviewStatus.PENDING
    ).delete(synchronize_session=False)
    previous_reason = doc.rejection_reason
    doc.status = DocumentStatus.QUEUED.value
    doc.rejection_reason = None
    db.commit()
    audit_service.write_entry(
        db=db, actor_user_id=request.state.user.id, action_type="document_reprocess_requested",
        target_entity=f"document:{document_id}", patient_id=doc.patient_id, outcome="success",
        rationale=f"Reprocess from '{current}'",
        context={"previous_reason": previous_reason, "withdrawn_review_items": withdrawn},
    )
    _queue_processing(db, doc, request.state.user.id, getattr(request.state, "correlation_id", None), background_tasks)
    return {"document_id": document_id, "status": DocumentStatus.QUEUED.value}


@router.post("/{document_id}/link-patient", status_code=status.HTTP_200_OK)
async def link_patient(
    document_id: str,
    request: PatientLinkRequest,
    background_tasks: BackgroundTasks,
    http_request: Request,
    db: Session = Depends(get_db)
):
    """
    POST /api/v1/documents/{document_id}/link-patient
    
    Link a document to a specific patient.
    """
    import uuid
    from datetime import datetime, timezone
    from app.models.patient import Patient
    from app.models.visit import Visit
    from app.models.canonical_patient_record import CanonicalPatientRecord
    from app.services.canonical_record_service import route_to_normalized_tables
    
    AuthorizationService.assert_can_access_document(db, http_request.state.user, document_id, Operation.WRITE)
    
    doc = upload_service.get_document_by_id(db, document_id)
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document with ID '{document_id}' not found."
        )
        
    patient_id = None
    if request.create_new:
        if not request.mrn or not request.name:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="MRN and Name are required to create a new patient."
            )
        patient_id = str(uuid.uuid4())
        new_patient = Patient(
            patient_id=patient_id,
            mrn=request.mrn,
            name=request.name,
            dob=request.dob,
            sex=request.sex
        )
        db.add(new_patient)

        # The creator is granted access to the patient they just registered. This is staged
        # in the same transaction as the link below: if anything fails, nothing is committed
        # (no orphan patient, no dangling grant).
        from app.models.user import User as DBUser
        db_user = db.query(DBUser).filter(DBUser.id == http_request.state.user.id).first()
        if db_user:
            current_access = db_user.patient_access or []
            if patient_id not in current_access:
                db_user.patient_access = current_access + [patient_id]

        if hasattr(http_request.state.user, "patient_access"):
            http_request.state.user.patient_access = (http_request.state.user.patient_access or []) + [patient_id]
        db.flush()  # make the new patient visible to later queries in this transaction

    else:
        if not request.patient_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="patient_id is required if not creating new."
            )
        patient = db.query(Patient).filter(Patient.patient_id == request.patient_id).first()
        if not patient:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Patient with ID '{request.patient_id}' not found."
            )
        patient_id = request.patient_id
        
    # Verify the user has access to the target patient
    AuthorizationService.assert_can_access_patient(http_request.state.user, patient_id, Operation.WRITE)
        
    doc.patient_id = patient_id
    from app.models.document import DocumentStatus
    if doc.status == DocumentStatus.UNLINKED.value:
        doc.status = DocumentStatus.EXTRACTED.value

    # Create a Visit row for this document
    visit_id = str(uuid.uuid4())
    doc_date = None
    # Attempt to find document_date from CanonicalPatientRecord if it was extracted
    doc_date_record = db.query(CanonicalPatientRecord).filter(
        CanonicalPatientRecord.document_id == document_id,
        CanonicalPatientRecord.field_name == "document_date"
    ).first()
    
    if doc_date_record and doc_date_record.value:
        from dateutil.parser import parse
        try:
            doc_date = parse(str(doc_date_record.value))
        except (ValueError, TypeError):
            doc_date = datetime.now(timezone.utc)
    else:
        doc_date = datetime.now(timezone.utc)
        
    new_visit = Visit(
        visit_id=visit_id,
        patient_id=patient_id,
        document_id=document_id,
        visit_date=doc_date,
        visit_type="Unknown", # Or map from doc.document_type if appropriate
        provider_name=None
    )
    db.add(new_visit)

    # Migrate flat clinical entities to normalized tables
    migratable_fields = {"medications", "diagnoses", "diagnosis", "allergies", "lab_results", "vitals", "procedures"}
    flat_records = db.query(CanonicalPatientRecord).filter(
        CanonicalPatientRecord.document_id == document_id,
        CanonicalPatientRecord.field_name.in_(migratable_fields)
    ).all()

    for record in flat_records:
        route_to_normalized_tables(
            db=db,
            patient_id=patient_id,
            field_name=record.field_name,
            field_id=record.source_field_id,
            final_value=record.value,
                document_id=document_id
        )
        db.delete(record)

    db.commit()
    db.refresh(doc)
    
    from app.services import audit_service
    audit_service.write_entry(
        db=db,
        actor_user_id=http_request.state.user.id,
        action_type="document_linked_to_patient",
        target_entity=f"document:{doc.document_id}",
        patient_id=patient_id,
        rationale=f"Document linked to {'new' if request.create_new else 'existing'} patient",
        outcome="success"
    )
    # Trigger RAG Indexing in the background
    from app.tasks.rag_tasks import index_document_task
    correlation_id = getattr(http_request.state, "correlation_id", None)
    
    enqueue(
        index_document_task,
        doc.document_id,
        correlation_id,
        str(http_request.state.user.id),
        background_tasks=background_tasks,
    )
    
    return {"message": f"Document '{document_id}' linked to patient '{patient_id}' successfully.", "patient_id": patient_id}


