import structlog
logger = structlog.get_logger(__name__)

import uuid
from typing import Tuple, List, Optional, Dict, Any
from sqlalchemy.orm import Session

from app.models.document import Document, DocumentStatus
from app.models.extracted_field import ExtractedField
from app.schemas.extracted_field import (
    ClinicalFieldsSchema,
    DocumentFieldsResponseSchema,
    ExtractedFieldRecordSchema,
    PatientIdentifierSchema,
    PhysicianSchema,
    VitalsSchema,
    DiagnosisItemSchema,
    MedicationItemSchema,
    LabResultItemSchema,
)
from app.services.extraction.factory import get_field_extractor
from app.services.text_extraction_service import extract_text
from app.services.confidence_engine import ConfidenceEngine


def _stringify_value(value: Any) -> Optional[str]:
    """Convert a raw field value to a string for confidence scoring.

    The ConfidenceEngine's Signal B (format validation) works on strings.
    Complex values (dicts, lists) are converted to a non-None sentinel so
    they register as "present" while still being testable by regex patterns.
    """
    if value is None:
        return None
    if isinstance(value, str):
        return value if value.strip() else None
    # dicts / lists — return a sentinel that satisfies non-empty checks
    return str(value) if value else None


_EXTRACTOR_NAMES = {
    "RuleBasedFieldExtractor": "rule_based",
    "OllamaFieldExtractor": "ollama",
    "GeminiFieldExtractor": "gemini",
}


def extractor_name(extractor: Any) -> str:
    """Stable provider label for the extractor that actually ran (not the configured one)."""
    return _EXTRACTOR_NAMES.get(type(extractor).__name__, type(extractor).__name__)


def field_mapping_of(fields: ClinicalFieldsSchema) -> Dict[str, Any]:
    """Top-level field name → JSON-serialisable value (None when absent)."""
    return {
        "patient_identifier": fields.patient_identifier.model_dump() if fields.patient_identifier else None,
        "document_date": fields.document_date,
        "ordering_physician": fields.ordering_physician.model_dump() if fields.ordering_physician else None,
        "vitals": fields.vitals.model_dump() if fields.vitals else None,
        "diagnosis": [d.model_dump() for d in fields.diagnosis] if fields.diagnosis else None,
        "medications": [m.model_dump() for m in fields.medications] if fields.medications else None,
        "lab_results": [l.model_dump() for l in fields.lab_results] if fields.lab_results else None,
        "symptoms": fields.symptoms if fields.symptoms else None,
        "procedures": fields.procedures if fields.procedures else None,
        "allergies": [a.model_dump() for a in fields.allergies] if fields.allergies else None,
    }


def score_fields(
    fields: ClinicalFieldsSchema,
    raw_field_confidences: Dict[str, Any],
    document_type: Optional[str] = None,
    document_id: Optional[str] = None,
) -> Dict[str, Tuple[Any, float]]:
    """Composite confidence per top-level field, exactly as used for routing.

    Shared by the pipeline and the evaluation scripts so evaluations measure the
    scores production actually routes on.
    """
    field_mapping = field_mapping_of(fields)
    field_map_for_signal_d = {k: _stringify_value(v) for k, v in field_mapping.items()}
    engine = ConfidenceEngine()
    scored: Dict[str, Tuple[Any, float]] = {}
    for field_name, value in field_mapping.items():
        field_conf = raw_field_confidences.get(field_name)
        if isinstance(field_conf, list):
            ocr_confidences = field_conf
        elif isinstance(field_conf, (int, float)):
            ocr_confidences = [float(field_conf)]
        else:
            ocr_confidences = []
        scored[field_name] = (value, engine.score_field(
            field_name=field_name,
            raw_value=_stringify_value(value),
            ocr_word_confidences=ocr_confidences,
            layout_region="body",  # default; layout detection may refine this
            document_type=document_type or "unknown",
            field_map=field_map_for_signal_d,
            document_id=document_id,
        ))
    return scored


def extract_and_persist_fields(
    db: Session,
    document: Document,
    ocr_text: Optional[str] = None,
    pre_extracted_fields: Optional[ClinicalFieldsSchema] = None,
    field_confidences: Optional[Dict[str, Any]] = None,
    actor_user_id: Optional[uuid.UUID] = None,
) -> Tuple[ClinicalFieldsSchema, List[ExtractedField]]:
    """
    Extracts key fields from document text using the configured extraction engine
    or directly persists pre-extracted fields (e.g. from multimodal vision model)
    into the database.

    Confidence scores are computed by the ConfidenceEngine at extraction time
    and stored immutably — they are NEVER recomputed on read (AC-2).
    """
    if pre_extracted_fields is not None:
        fields = pre_extracted_fields
        raw_field_confidences = field_confidences or {}
        used_extractor = "handwriting_gemini"
    else:
        import os
        from app.config import settings
        from app.services.text_extraction_service import extract_text_with_confidence

        file_path = document.processed_uri or document.raw_uri
        ocr_scores = []
        if ocr_text is None:
            # Prefer preprocessed file (PNG) — avoids heavy _ocr_pdf_pages on raw PDFs
            ocr_text = extract_text(document.processed_uri or document.raw_uri, document.filetype)
            if not ocr_text and document.processed_uri:
                ocr_text = extract_text(document.raw_uri, document.filetype)

        extractor = get_field_extractor()
        result = extractor.extract(ocr_text or "", document_type=document.document_type)
        fields = result.fields
        raw_field_confidences = result.field_confidences
        used_extractor = extractor_name(extractor)

    doc_id = document.document_id
    # Instead of deleting fields, we create a new ExtractionRun
    from app.models.extraction_run import ExtractionRun
    import os
    
    previous_run_id = document.current_extraction_run_id
    
    new_run = ExtractionRun(
        run_id=str(uuid.uuid4()),
        document_id=doc_id,
        extractor_name=used_extractor,
        extractor_version="1.0", # hardcoded for now, could be dynamic based on models
        status="completed",
        supersedes_run_id=previous_run_id,
        document_version=document.document_version
    )
    db.add(new_run)
    db.flush()
    
    document.current_extraction_run_id = new_run.run_id
    document.document_version += 1

    records: List[ExtractedField] = []
    for field_name, (value, score) in score_fields(
        fields, raw_field_confidences, document_type=document.document_type, document_id=doc_id
    ).items():
        records.append(ExtractedField(
            field_id=str(uuid.uuid4()),
            document_id=doc_id,
            extraction_run_id=new_run.run_id,
            field_name=field_name,
            raw_value=value,
            confidence_score=score,
            verification_status="extracted",
        ))

    db.add_all(records)
    
    target_doc = db.query(Document).filter(Document.document_id == doc_id).first()
    if target_doc:
        target_doc.status = DocumentStatus.EXTRACTED.value
        
    from app.config import settings
    from app.services.audit_service import write_entry, SYSTEM_ACTOR_ID
    
    below_threshold_count = sum(1 for r in records if r.confidence_score < settings.CONFIDENCE_THRESHOLD)
    rationale = f"Extracted {len(records)} fields. {below_threshold_count} below threshold."
    
    # Write audit log; write_entry calls db.commit() internally
    write_entry(
        db=db,
        actor_user_id=actor_user_id or SYSTEM_ACTOR_ID,
        action_type="field_extraction_completed",
        target_entity=f"document:{doc_id}",
        rationale=rationale,
        patient_id=document.patient_id
    )
    
    if target_doc:
        db.refresh(target_doc)

    logger.info(f"[Field Extraction] Persisted {len(records)} fields for document {document.document_id}")
    
    # Story 2.5: Automatically enqueue confidence routing task for extracted fields
    try:
        from app.tasks.routing_tasks import route_document_fields
        route_document_fields.delay(document.document_id, actor_user_id=str(actor_user_id) if actor_user_id else None)
    except Exception as exc:
        # Fallback to direct routing execution if Celery broker unavailable
        try:
            from app.services.confidence_router import route_extraction_result
            field_dict = {f.field_name: {"value": f.raw_value, "confidence": f.confidence_score} for f in records}
            extraction_result = {"document_id": document.document_id, "fields": field_dict}
            route_extraction_result(extraction_result, db=db, actor_user_id=actor_user_id)
        except Exception as e:
            logger.info(f"[Field Extraction] Direct routing execution error: {e}")

    return fields, records


def get_document_fields_response(
    db: Session,
    document_id: str,
    min_confidence: Optional[float] = None,
    max_confidence: Optional[float] = None,
) -> Optional[DocumentFieldsResponseSchema]:
    """
    Retrieves and formats extracted fields for a document into a structured JSON schema
    with explicit null values for missing fields.

    Supports optional confidence-range filtering for low-confidence routing (Story 2.5).
    """
    doc = db.query(Document).filter(Document.document_id == document_id).first()
    if not doc:
        return None

    query = (
        db.query(ExtractedField)
        .filter(ExtractedField.document_id == document_id)
        .filter(ExtractedField.extraction_run_id == doc.current_extraction_run_id)
    )
    if min_confidence is not None:
        query = query.filter(ExtractedField.confidence_score >= min_confidence)
    if max_confidence is not None:
        query = query.filter(ExtractedField.confidence_score <= max_confidence)

    records = query.order_by(ExtractedField.created_at.asc()).all()

    field_dict: Dict[str, Any] = {
        "patient_identifier": None,
        "document_date": None,
        "ordering_physician": None,
        "vitals": None,
        "diagnosis": None,
        "medications": None,
        "lab_results": None,
        "symptoms": None,
        "procedures": None,
    }

    for rec in records:
        if rec.raw_value is not None and rec.field_name in field_dict:
            field_dict[rec.field_name] = rec.raw_value

    structured_fields = ClinicalFieldsSchema.model_validate(field_dict)

    record_schemas = [
        ExtractedFieldRecordSchema(
            field_id=rec.field_id,
            document_id=rec.document_id,
            field_name=rec.field_name,
            raw_value=rec.raw_value,
            confidence_score=rec.confidence_score,
            bounding_box=rec.bounding_box,
            verification_status=rec.verification_status,
            verified_value=rec.verified_value,
            reviewer_id=rec.reviewer_id,
            created_at=rec.created_at,
        )
        for rec in records
    ]

    return DocumentFieldsResponseSchema(
        document_id=doc.document_id,
        document_type=doc.document_type,
        fields=structured_fields,
        field_records=record_schemas,
    )
