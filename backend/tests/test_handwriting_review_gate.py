"""Handwriting-extracted fields never bypass review (unless HANDWRITING_AUTO_ACCEPT)."""
import uuid

import pytest

from app.models.document import Document
from app.models.extraction_run import ExtractionRun
from app.services.confidence_router import route_extraction_result
from tests.conftest import TestingSessionLocal


def _document(db, extractor: str) -> str:
    doc_id, run_id = str(uuid.uuid4()), str(uuid.uuid4())
    db.add(Document(document_id=doc_id, filename="rx.png", raw_uri="uploads/rx.png", filetype="png",
                    status="extracted", document_type="Prescription", classification_confidence=0.95,
                    patient_id=None))
    db.flush()
    db.add(ExtractionRun(run_id=run_id, document_id=doc_id, extractor_name=extractor,
                         extractor_version="1.0", status="completed"))
    db.flush()
    db.query(Document).filter(Document.document_id == doc_id).update({"current_extraction_run_id": run_id})
    db.commit()
    return doc_id


HIGH_CONFIDENCE = {"medications": {"value": [{"medication_name": "Metformin"}], "confidence": 0.97},
                   "document_date": {"value": "2026-08-01", "confidence": 0.96}}


@pytest.fixture
def db():
    session = TestingSessionLocal()
    yield session
    session.close()


def test_handwriting_fields_always_go_to_review(db):
    doc_id = _document(db, "handwriting_gemini")
    result = route_extraction_result({"document_id": doc_id, "fields": HIGH_CONFIDENCE}, db=db)
    assert result.routed_to_canonical == []
    assert set(result.routed_to_review) == set(HIGH_CONFIDENCE)


def test_printed_extraction_with_same_scores_auto_passes(db):
    doc_id = _document(db, "rule_based")
    result = route_extraction_result({"document_id": doc_id, "fields": HIGH_CONFIDENCE}, db=db)
    assert set(result.routed_to_canonical) == set(HIGH_CONFIDENCE)


def test_auto_accept_can_be_enabled_explicitly(db, monkeypatch):
    from app.config import settings
    monkeypatch.setattr(settings, "HANDWRITING_AUTO_ACCEPT", True)
    doc_id = _document(db, "handwriting_gemini")
    result = route_extraction_result({"document_id": doc_id, "fields": HIGH_CONFIDENCE}, db=db)
    assert set(result.routed_to_canonical) == set(HIGH_CONFIDENCE)


def test_absent_fields_are_not_queued_for_review(db):
    doc_id = _document(db, "rule_based")
    result = route_extraction_result({"document_id": doc_id, "fields": {
        "vitals": {"value": None, "confidence": 0.1}, "symptoms": {"value": [], "confidence": 0.0}}}, db=db)
    assert result.routed_to_review == [] and result.routed_to_canonical == []
