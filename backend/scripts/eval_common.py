"""Shared helpers for the extraction evaluation scripts.

Every evaluation runs the platform's REAL pipeline pieces, the same functions a Celery
worker uses: OCR (``extract_text_with_confidence``), document classification, field
extraction and the production confidence scorer
(``field_extraction_service.score_fields``). Scores are therefore the ones the confidence
router acts on, which is what threshold calibration needs.
"""
import json
import os
import re
import sys
from datetime import datetime, timezone
from difflib import SequenceMatcher
from typing import Any, Dict, List, Optional, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
BACKEND_DIR = os.path.dirname(SCRIPT_DIR)
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)

EVAL_REPORTS_DIR = os.path.join(BACKEND_DIR, "eval_reports")
KPI_TARGET = 0.90
FUZZY_THRESHOLD = 0.85

# Safety-critical fields must match exactly (after normalisation).
EXACT_MATCH_FIELDS = {"drug_name", "dosage", "frequency", "dob", "blood_pressure", "document_date"}
# Free-text fields may match fuzzily.
FUZZY_MATCH_FIELDS = {"patient_name", "doctor_name", "diagnosis"}

# Flat evaluation field → the top-level extracted field whose confidence governs routing.
PARENT_FIELD = {
    "patient_name": "patient_identifier",
    "dob": "patient_identifier",
    "document_date": "document_date",
    "doctor_name": "ordering_physician",
    "drug_name": "medications",
    "dosage": "medications",
    "frequency": "medications",
    "diagnosis": "diagnosis",
    "blood_pressure": "vitals",
}


# ---------------------------------------------------------------------------
# Matching
# ---------------------------------------------------------------------------

def normalize(text: Any) -> str:
    if text is None:
        return ""
    text = str(text).strip().lower()
    text = re.sub(r"^dr\.?\s+", "", text)  # "Dr. A. Kumar" ≈ "A. Kumar"
    text = re.sub(r"\s*mmhg$", "", text)
    text = re.sub(r"\s+", " ", text)
    return text


def similarity(expected: Any, actual: Any) -> float:
    e, a = normalize(expected), normalize(actual)
    if not e and not a:
        return 1.0
    if not e or not a:
        return 0.0
    return SequenceMatcher(None, e, a).ratio()


def field_match_result(field_name: str, expected: Any, actual: Any) -> dict:
    exact = normalize(expected) == normalize(actual)
    sim = similarity(expected, actual)
    fuzzy = sim >= FUZZY_THRESHOLD
    field_type = "fuzzy" if field_name in FUZZY_MATCH_FIELDS else "exact"
    return {
        "field_name": field_name,
        "expected": expected,
        "actual": actual,
        "exact_match": exact,
        "fuzzy_match": fuzzy,
        "similarity": round(sim, 4),
        "field_type": field_type,
        "pass": fuzzy if field_type == "fuzzy" else exact,
    }


# ---------------------------------------------------------------------------
# Pipeline
# ---------------------------------------------------------------------------

def configure_provider(provider: str) -> None:
    """Pin the AI provider for this process: 'rule', 'ollama' or 'gemini'."""
    from app.config import settings
    if provider == "rule":
        # Unreachable Ollama + no Gemini key = rule-based extraction, no LLM classifier.
        settings.AI_PROVIDER = "ollama"
        settings.OLLAMA_HOST = "http://127.0.0.1:9"
        settings.GEMINI_API_KEY = ""
    elif provider == "ollama":
        settings.AI_PROVIDER = "ollama"
    elif provider == "gemini":
        if not settings.GEMINI_API_KEY:
            raise SystemExit("--provider gemini needs GEMINI_API_KEY")
        settings.AI_PROVIDER = "gemini"
    else:
        raise SystemExit(f"unknown provider {provider!r}")


def flatten(fields) -> Dict[str, Optional[str]]:
    """ClinicalFieldsSchema → the flat keys used by the ground-truth files."""
    out: Dict[str, Optional[str]] = {k: None for k in PARENT_FIELD}
    p = fields.patient_identifier
    if p:
        out["patient_name"], out["dob"] = p.name, p.dob
    out["document_date"] = fields.document_date
    if fields.ordering_physician:
        out["doctor_name"] = fields.ordering_physician.name
    if fields.medications:
        m = fields.medications[0]
        out["drug_name"], out["dosage"], out["frequency"] = m.medication_name, m.dosage, m.frequency
    if fields.diagnosis:
        out["diagnosis"] = fields.diagnosis[0].condition_name
    if fields.vitals:
        out["blood_pressure"] = fields.vitals.blood_pressure
    return out


def run_pipeline(image_or_pdf_path: str) -> Dict[str, Any]:
    """OCR → classify → extract → score, exactly as process_document_task does."""
    from app.services.text_extraction_service import extract_text_with_confidence
    from app.services.classification.factory import get_document_classifier
    from app.services.extraction.factory import get_field_extractor
    from app.services.field_extraction_service import extractor_name, score_fields

    ext = os.path.splitext(image_or_pdf_path)[1].lstrip(".").lower()
    ocr_text, ocr_scores = extract_text_with_confidence(os.path.abspath(image_or_pdf_path), ext)
    classifier = get_document_classifier()
    classification = classifier.classify(ocr_text) if ocr_text else None
    extractor = get_field_extractor()
    result = extractor.extract(ocr_text or "", document_type=classification.document_type if classification else None)
    scored = score_fields(result.fields, result.field_confidences,
                          document_type=classification.document_type if classification else None)
    return {
        "ocr_chars": len(ocr_text or ""),
        "ocr_mean_confidence": round(sum(ocr_scores) / len(ocr_scores), 4) if ocr_scores else None,
        "document_type": classification.document_type if classification else None,
        "classification_confidence": classification.confidence if classification else None,
        "extractor": extractor_name(extractor),
        "flat": flatten(result.fields),
        "scores": {name: score for name, (_, score) in scored.items()},
    }


# ---------------------------------------------------------------------------
# Aggregation and calibration
# ---------------------------------------------------------------------------

def accuracy(results: List[dict]) -> dict:
    passed = sum(1 for r in results if r["pass"])
    return {"accuracy": round(passed / len(results), 4) if results else 0.0, "passed": passed, "total": len(results)}


def calibration(results: List[dict], thresholds=(0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95)) -> List[dict]:
    """For each threshold: share of fields that would auto-pass, and how many of those were right.

    Only fields actually extracted (non-empty) can auto-pass. ``precision`` is the number
    that matters clinically: the fraction of auto-accepted values that are correct.
    """
    present = [r for r in results if normalize(r["actual"])]
    rows = []
    for t in thresholds:
        # Mirrors confidence_router: the document-level trust gate (known type, classification
        # confidence >= threshold) must pass before any field can bypass review.
        auto = [r for r in present if r["confidence"] >= t and r.get("doc_type_known", True)
                and (r.get("classification_confidence") or 0.0) >= t]
        rows.append({
            "threshold": t,
            "auto_pass_rate": round(len(auto) / len(results), 4) if results else 0.0,
            "auto_passed": len(auto),
            "precision": round(sum(1 for r in auto if r["pass"]) / len(auto), 4) if auto else None,
        })
    return rows


def write_report(prefix: str, report: dict) -> str:
    os.makedirs(EVAL_REPORTS_DIR, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
    path = os.path.join(EVAL_REPORTS_DIR, f"{prefix}_{stamp}.json")
    with open(path, "w") as f:
        json.dump(report, f, indent=2, default=str)
    return path


def print_summary(title: str, report: dict) -> None:
    print("=" * 64)
    print(title)
    print("=" * 64)
    o = report["overall"]
    print(f"  Overall field accuracy: {o['accuracy']:.1%} ({o['passed']}/{o['total']})   KPI {KPI_TARGET:.0%}: "
          f"{'MET' if report['kpi_met'] else 'NOT MET'}")
    print("  Per tier:")
    for tier, info in report["per_tier"].items():
        print(f"    {tier:10s} {info['accuracy']:6.1%} ({info['passed']}/{info['total']})")
    print("  Per field:")
    for name, info in sorted(report["per_field"].items()):
        print(f"    {name:15s} {info['accuracy']:6.1%} ({info['passed']}/{info['total']})")
    print("  Calibration (auto-pass rate / precision of auto-passed fields):")
    for row in report["calibration"]:
        prec = "n/a" if row["precision"] is None else f"{row['precision']:.1%}"
        print(f"    >= {row['threshold']:.2f}: {row['auto_pass_rate']:6.1%} auto-pass, precision {prec}")
    if "classification" in report:
        c = report["classification"]
        print(f"  Classification accuracy: {c['accuracy']:.1%} ({c['passed']}/{c['total']})")
