from datetime import datetime, timezone
import enum
from sqlalchemy import Column, String, DateTime, Integer, Float, Boolean, ForeignKey, Enum
from sqlalchemy.orm import synonym
from app.database import Base

class DocumentStatus(str, enum.Enum):
    QUEUED = "QUEUED"
    NEW = "new"
    PREPROCESSING = "PREPROCESSING"
    LAYOUT_DETECTED = "layout_detected"
    DETECTING_LAYOUT = "detecting_layout"
    CLASSIFYING = "classifying"
    EXTRACTING = "extracting"
    PREPROCESSED = "preprocessed"
    CLASSIFIED = "classified"
    EXTRACTED = "extracted"
    UNLINKED = "unlinked"
    PENDING_REVIEW = "pending_review"
    COMMITTED = "committed"
    FAILED = "failed"

class Document(Base):
    __tablename__ = "documents"

    document_id = Column(String(36), primary_key=True, index=True)
    id = synonym("document_id")
    patient_id = Column(String(36), ForeignKey("patients.patient_id"), nullable=True, index=True)
    filename = Column(String(255), nullable=False)
    raw_uri = Column(String(500), nullable=False)
    filetype = Column(String(50), nullable=False)
    status = Column(Enum(DocumentStatus), default=DocumentStatus.QUEUED, nullable=False, index=True)
    uploaded_at = Column(DateTime, default=lambda: datetime.now(timezone.utc), nullable=False)
    # Bumped on every ORM update (status transitions); used to detect stuck documents.
    updated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc),
                        onupdate=lambda: datetime.now(timezone.utc), nullable=True)
    processed_uri = Column(String(500), nullable=True)
    processing_time_ms = Column(Integer, nullable=True)
    document_type = Column(String(100), nullable=True)
    classification_confidence = Column(Float, nullable=True)
    extraction_confidence = Column(Float, nullable=True)
    needs_manual_review = Column(Boolean, default=False, nullable=False)
    rejection_reason = Column(String(500), nullable=True)
    
    current_extraction_run_id = Column(
        String(36),
        ForeignKey("extraction_runs.run_id", ondelete="SET NULL", use_alter=True, name="fk_documents_current_extraction_run_id"),
        nullable=True,
    )
    document_version = Column(Integer, default=1, nullable=False)

    # Retention-safe soft delete: rows are hidden from ORM queries, never physically removed.
    deleted_at = Column(DateTime, nullable=True, index=True)
    deleted_by = Column(String(36), nullable=True)


# Register the global "deleted_at IS NULL" filter as soon as the model exists, so API
# processes, Celery workers and scripts all get it.
from app.db.soft_delete import install as _install_soft_delete  # noqa: E402

_install_soft_delete()

