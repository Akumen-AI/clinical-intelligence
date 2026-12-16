import logging
from typing import Tuple, Optional, List
from fastapi import UploadFile
from sqlalchemy.orm import Session

from app.models.upload_log import UploadLog, UploadLogStatus
from app.utils.validators import detect_corruption, FileValidationError

logger = logging.getLogger("validation_service")

class ValidationService:
    """
    Unified File Validation & Logging Service.
    Serves as middleware/service layer for manual uploads, background watchers,
    and API ingestion components.
    """
    
    @staticmethod
    def _malware_scan(file_bytes: bytes) -> None:
        """
        Stub for pluggable malware scanning.
        In a production environment, this could integrate with ClamAV or similar.
        """
        # Placeholder for malware scan logic
        pass

    @staticmethod
    async def validate_file(file: UploadFile) -> Tuple[bytes, str]:
        """
        Reads file content asynchronously and performs extension, MIME, size,
        and corruption detection checks.
        """
        filename = file.filename or ""
        content_type = file.content_type
        
        from app.utils.validators import MAX_FILE_SIZE_BYTES, FileValidationError, ERR_LARGE_FILE, ERR_EMPTY_FILE
        # Enforce size limit securely before reading into memory
        file.file.seek(0, 2)
        size = file.file.tell()
        file.file.seek(0)
        
        if size == 0:
            raise FileValidationError(ERR_EMPTY_FILE)
        if size > MAX_FILE_SIZE_BYTES:
            raise FileValidationError(ERR_LARGE_FILE)
            
        # Read file bytes into memory for validation
        file_bytes = await file.read()
        file.file.seek(0)
        
        # 1. Pluggable Malware Scan (Stub)
        ValidationService._malware_scan(file_bytes)
        
        # 2. Size, Extension, MIME, and Corruption Checks
        ext = detect_corruption(file_bytes, filename, content_type)
        return file_bytes, ext

    @staticmethod
    def log_rejection(
        db: Session,
        filename: str,
        reason: str,
        client_ip: Optional[str] = None,
        http_status: int = 400,
        actor_user_id: Optional[str] = None
    ) -> UploadLog:
        """
        Records every rejected upload attempt in the UploadLog database table.
        """
        log_entry = UploadLog(
            filename=filename or "unknown",
            reason=reason,
            status=UploadLogStatus.REJECTED.value,
            client_ip=client_ip,
            http_status=http_status
        )
        db.add(log_entry)
        db.commit()
        db.refresh(log_entry)
        
        logger.warning(
            f"[Upload Rejected] File: '{filename}' | Reason: '{reason}' | IP: {client_ip} | Status: {http_status}"
        )
        
        if actor_user_id:
            try:
                from app.services import audit_service
                import uuid
                audit_service.write_entry(
                    db=db,
                    actor_user_id=uuid.UUID(str(actor_user_id)),
                    action_type="document_validation_failure",
                    target_entity=f"file:{filename}",
                    rationale=f"Validation failed: {reason}",
                    outcome="failure"
                )
            except Exception as e:
                logger.error(f"Failed to write audit log for validation rejection: {e}")
                
        return log_entry

    @staticmethod
    def log_acceptance(
        db: Session,
        filename: str,
        client_ip: Optional[str] = None
    ) -> UploadLog:
        """
        Records accepted upload attempt in the UploadLog database table.
        """
        log_entry = UploadLog(
            filename=filename,
            reason=None,
            status=UploadLogStatus.ACCEPTED.value,
            client_ip=client_ip,
            http_status=201
        )
        db.add(log_entry)
        db.commit()
        db.refresh(log_entry)
        
        logger.info(f"[Upload Accepted] File: '{filename}' | IP: {client_ip}")
        return log_entry

    @staticmethod
    def get_upload_logs(db: Session, skip: int = 0, limit: int = 100, status: str | None = None, filename: str | None = None) -> List[UploadLog]:
        """
        Retrieves recent validation log entries for audit trail, optionally by result and file name.
        """
        query = db.query(UploadLog)
        if status:
            query = query.filter(UploadLog.status == status.strip().upper())
        if filename and filename.strip():
            query = query.filter(UploadLog.filename.ilike(f"%{filename.strip()}%"))
        return query.order_by(UploadLog.timestamp.desc()).offset(skip).limit(limit).all()
