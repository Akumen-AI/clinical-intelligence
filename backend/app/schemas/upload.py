from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, ConfigDict

class DocumentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    document_id: str
    filename: str
    status: str
    uploaded_at: datetime
    raw_uri: str
    filetype: str
    processed_uri: Optional[str] = None
    processing_time_ms: Optional[int] = None
    document_type: Optional[str] = None
    classification_confidence: Optional[float] = None
    extraction_confidence: Optional[float] = None
    needs_manual_review: Optional[bool] = None
    # Why processing failed / needs manual handling (None when fine).
    rejection_reason: Optional[str] = None
    # Who the document is about (None while unlinked) and how many of its fields await a person.
    patient_id: Optional[str] = None
    patient_name: Optional[str] = None
    pending_fields: Optional[int] = None

class DocumentUploadItem(BaseModel):
    document_id: str
    filename: str
    status: str
    filetype: str

class RejectedUploadItem(BaseModel):
    filename: str
    reason: str
    status: str = "REJECTED"

class UploadSummaryResponse(BaseModel):
    total_uploaded: int
    accepted_count: int
    rejected_count: int
    accepted: List[DocumentUploadItem] = []
    rejected: List[RejectedUploadItem] = []

class UploadLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    filename: str
    timestamp: datetime
    reason: Optional[str] = None
    status: str
    client_ip: Optional[str] = None
    http_status: Optional[int] = None

class ErrorResponseSchema(BaseModel):
    detail: str

class PatientLinkRequest(BaseModel):
    patient_id: Optional[str] = None
    create_new: Optional[bool] = False
    mrn: Optional[str] = None
    name: Optional[str] = None
    dob: Optional[str] = None
    sex: Optional[str] = None


class DocumentStatusResponse(BaseModel):
    document_id: str
    status: str
    document_type: Optional[str] = None
    classification_confidence: Optional[float] = None
    needs_manual_review: Optional[bool] = None
    rejection_reason: Optional[str] = None


class DocumentJobStatusResponse(BaseModel):
    document_id: str
    status: str
    error_message: Optional[str] = None
    classification_confidence: Optional[float] = None
    needs_manual_review: Optional[bool] = None
    processing_time_ms: Optional[int] = None


class MessageResponse(BaseModel):
    message: str
    count: Optional[int] = None


class ReprocessResponse(BaseModel):
    document_id: str
    status: str

