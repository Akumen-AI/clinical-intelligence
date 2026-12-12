import structlog
logger = structlog.get_logger(__name__)

import os
import gc
import uuid
import shutil
from typing import List, Tuple, Optional
from fastapi import UploadFile, HTTPException, status
from sqlalchemy.orm import Session

from app.models.document import Document, DocumentStatus
from app.services.validation_service import ValidationService
from app.utils.validators import FileValidationError
from app.services.storage_provider import LocalStorageProvider

ALLOWED_EXTENSIONS = {"pdf", "png", "jpg", "jpeg", "tiff"}
from app.config import settings

UPLOAD_DIR = settings.UPLOAD_DIR
storage_provider = LocalStorageProvider(UPLOAD_DIR)


def ensure_upload_directory_exists(directory_path: str = UPLOAD_DIR) -> str:
    os.makedirs(directory_path, exist_ok=True)
    return directory_path

def generate_uuid() -> str:
    return str(uuid.uuid4())

def get_file_extension(filename: str) -> str:
    if not filename or "." not in filename:
        return ""
    return filename.rsplit(".", 1)[1].lower()

def get_safe_filename(document_id: str, original_filename: str) -> str:
    ext = get_file_extension(original_filename)
    return f"{document_id}.{ext}" if ext else document_id

def save_file(file: UploadFile, document_id: str, target_dir: str = UPLOAD_DIR) -> Tuple[str, str]:
    safe_filename = get_safe_filename(document_id, file.filename)
    
    try:
        filepath = storage_provider.save(file, safe_filename)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to save file on server: {str(e)}"
        )
    
    # Always use forward slashes for stored relative paths (cross-platform compatibility)
    relative_path = "uploads/" + safe_filename
    return filepath, relative_path

def create_document(
    db: Session,
    document_id: str,
    filename: str,
    filepath: str,
    filetype: str
) -> Document:
    doc = Document(
        document_id=document_id,
        filename=filename,
        raw_uri=filepath,
        filetype=filetype,
        status=DocumentStatus.QUEUED.value
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return doc




async def process_single_upload(
    db: Session,
    file: UploadFile,
    actor_user_id: uuid.UUID,
    client_ip: Optional[str] = None
) -> Document:
    """
    Validates, logs, saves, and queues a single file upload.
    Raises FileValidationError if file fails validation rules.
    """
    try:
        _, ext = await ValidationService.validate_file(file)
    except FileValidationError as e:
        ValidationService.log_rejection(
            db=db,
            filename=file.filename or "unknown",
            reason=e.message,
            client_ip=client_ip,
            http_status=e.status_code,
            actor_user_id=actor_user_id
        )
        raise e

    doc_id = generate_uuid()
    _, relative_path = save_file(file, doc_id)
    doc = create_document(db, doc_id, file.filename, relative_path, ext)
    
    # Log accepted attempt
    ValidationService.log_acceptance(db, file.filename, client_ip)
    
    from app.services import audit_service
    audit_service.write_entry(
        db=db,
        actor_user_id=actor_user_id,
        action_type="document_uploaded",
        target_entity=f"document:{doc.document_id}",
        patient_id=None,
        rationale=f"Uploaded document {file.filename}"
    )
    
    # process_document should be called via BackgroundTasks in the router, not here synchronously.
    
    return doc

def documents_query(db: Session, needs_review: Optional[bool] = None, document_type: Optional[str] = None):
    """Base query for active (non-deleted) documents, newest first."""
    query = db.query(Document)
    if needs_review is not None:
        query = query.filter(Document.needs_manual_review == needs_review)
    if document_type:
        query = query.filter(Document.document_type == document_type)
    return query.order_by(Document.uploaded_at.desc())


def get_all_documents(db: Session, needs_review: Optional[bool] = None, document_type: Optional[str] = None) -> List[Document]:
    return documents_query(db, needs_review=needs_review, document_type=document_type).all()

def get_document_by_id(db: Session, document_id: str, include_deleted: bool = False) -> Optional[Document]:
    query = db.query(Document)
    if include_deleted:
        query = query.execution_options(include_deleted=True)
    return query.filter(Document.document_id == document_id).first()


def _withdraw_derived_records(db: Session, document_ids: List[str]) -> dict:
    """Remove the *derived, reconstructible* rows produced from these documents.

    Withdrawn (so the document no longer contributes to any patient view, report or RAG
    answer): normalized clinical entities, canonical records, visits, pending reviews,
    patient RAG chunks (DB + FAISS).

    Retained for records retention / provenance: the Document row (soft-deleted), the
    original and processed files, ExtractedField, ExtractionRun, LayoutRegion,
    CorrectionLog, UploadLog and the audit log.
    """
    from app.models.extracted_field import ExtractedField
    from app.models.pending_review import PendingReview
    from app.models.canonical_patient_record import CanonicalPatientRecord
    from app.models.clinical_entities import Medication, Diagnosis, LabResult, Vital, Procedure, Allergy
    from app.models.visit import Visit
    from app.models.rag_chunk import PatientRAGChunk
    from app.providers.rag import get_vector_store, RetrievalScope

    counts = {}
    if not document_ids:
        return counts

    field_ids = [
        fid for (fid,) in db.query(ExtractedField.field_id).filter(ExtractedField.document_id.in_(document_ids)).all()
    ]
    if field_ids:
        for model in (Medication, Diagnosis, LabResult, Vital, Procedure, Allergy):
            counts[model.__tablename__] = (
                db.query(model).filter(model.source_field_id.in_(field_ids)).delete(synchronize_session=False)
            )

    counts["canonical_patient_records"] = db.query(CanonicalPatientRecord).filter(
        CanonicalPatientRecord.document_id.in_(document_ids)).delete(synchronize_session=False)
    counts["pending_review"] = db.query(PendingReview).filter(
        PendingReview.document_id.in_(document_ids)).delete(synchronize_session=False)
    counts["visits"] = db.query(Visit).filter(
        Visit.document_id.in_(document_ids)).delete(synchronize_session=False)
    counts["patient_rag_chunks"] = db.query(PatientRAGChunk).filter(
        PatientRAGChunk.source_document_id.in_(document_ids)).delete(synchronize_session=False)

    vector_store = get_vector_store()
    for document_id in document_ids:
        vector_store.delete_chunks(RetrievalScope.PATIENT, filters={"source_document_id": document_id})
    return counts


def delete_document(db: Session, document_id: str, actor_user_id: Optional[uuid.UUID] = None) -> bool:
    """Soft-delete a document (retention-safe). Returns False if it does not exist."""
    from datetime import datetime, timezone
    from app.services import audit_service

    doc = get_document_by_id(db, document_id)
    if not doc:
        return False

    try:
        withdrawn = _withdraw_derived_records(db, [document_id])
        doc.deleted_at = datetime.now(timezone.utc)
        doc.deleted_by = str(actor_user_id) if actor_user_id else None
        db.commit()
    except Exception:
        db.rollback()
        logger.error("document.delete_failed", document_id=document_id, exc_info=True)
        raise

    if actor_user_id:
        audit_service.write_entry(
            db=db,
            actor_user_id=actor_user_id,
            action_type="document_deleted",
            target_entity=f"document:{document_id}",
            patient_id=doc.patient_id,
            rationale="Document soft-deleted; source file and provenance retained",
            outcome="success",
            context={"withdrawn": withdrawn},
        )
    return True


def delete_all_documents(db: Session, actor_user_id: Optional[uuid.UUID] = None) -> int:
    """Soft-delete every active document (admin "clear all"). Returns the count."""
    from datetime import datetime, timezone
    from app.services import audit_service

    docs = db.query(Document).all()
    if not docs:
        return 0
    document_ids = [d.document_id for d in docs]
    now = datetime.now(timezone.utc)

    try:
        withdrawn = _withdraw_derived_records(db, document_ids)
        for doc in docs:
            doc.deleted_at = now
            doc.deleted_by = str(actor_user_id) if actor_user_id else None
        db.commit()
    except Exception:
        db.rollback()
        logger.error("document.delete_all_failed", exc_info=True)
        raise

    if actor_user_id:
        audit_service.write_entry(
            db=db,
            actor_user_id=actor_user_id,
            action_type="documents_deleted_all",
            target_entity="document:*",
            patient_id=None,
            rationale=f"Soft-deleted {len(document_ids)} document(s); files and provenance retained",
            outcome="success",
            context={"count": len(document_ids), "withdrawn": withdrawn},
        )
    return len(document_ids)
