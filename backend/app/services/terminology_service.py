"""Clinical terminology normalization (FR-15).

Terms are looked up in versioned vocabulary tables under ``backend/data/terminology/``
(one CSV per domain). These are a small demo subset matching the synthetic dataset;
see docs/vocabulary-normalization.md for scope and licensing (SNOMED CT is not used).

Matching, in order:
  1. exact term (or synonym) match        → mapping_status "exact" / "mapped", confidence 1.0
  2. conservative fuzzy match (typos/OCR) → "fuzzy", confidence = similarity (>= FUZZY_MIN)
  3. otherwise                            → "unmapped" (or "rejected" if only an LLM code exists)
Ambiguous table entries never produce a code.
"""
import csv
import logging
import os
from functools import lru_cache
from typing import Any, Dict, Optional

import jellyfish

logger = logging.getLogger("app.services.terminology_service")

TERMINOLOGY_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "data", "terminology")
DOMAIN_FILES = {
    "medications": "medications_rxnorm.csv",
    "diagnoses": "diagnoses_icd10cm.csv",
    "lab_results": "lab_results_loinc.csv",
    "procedures": "procedures_icd10pcs.csv",
}
FUZZY_MIN = 0.93         # Jaro-Winkler similarity required for a fuzzy match
FUZZY_MIN_LENGTH = 5     # short terms (e.g. "chf") are too easy to confuse
PROVENANCE = "synthetic_demo_curation"  # stored on entity rows; the tables are a demo subset


@lru_cache(maxsize=None)
def load_domain(entity_type: str) -> Dict[str, Dict[str, Any]]:
    """term (lowercase) → {mapped_code, canonical_name, version} or {ambiguous: True}."""
    filename = DOMAIN_FILES.get(entity_type)
    if not filename:
        return {}
    table: Dict[str, Dict[str, Any]] = {}
    with open(os.path.join(TERMINOLOGY_DIR, filename), newline="", encoding="utf-8") as f:
        rows = (line for line in f if not line.startswith("#"))
        for row in csv.DictReader(rows):
            term = row["term"].strip().lower()
            if (row.get("ambiguous") or "").strip().lower() == "true":
                table[term] = {"ambiguous": True}
            else:
                table[term] = {"mapped_code": row["code"].strip(), "canonical_name": row["canonical_name"].strip(),
                               "version": (row.get("version") or "").strip() or None}
    return table


# Backwards-compatible view used by older callers/tests.
class _DictionaryView(dict):
    def __missing__(self, key):
        value = load_domain(key)
        self[key] = value
        return value

    def get(self, key, default=None):
        return self[key] if key in DOMAIN_FILES else default


SYNTHETIC_DICTIONARY = _DictionaryView()


def _result(entry: Dict[str, Any], status: str, confidence: float) -> Dict[str, Any]:
    return {
        "mapped_code": entry["mapped_code"],
        "mapping_status": status,
        "mapping_version": entry.get("version"),
        "mapping_confidence": round(confidence, 4),
        "mapping_provenance": PROVENANCE,
    }


def _fuzzy(term: str, table: Dict[str, Dict[str, Any]]):
    if len(term) < FUZZY_MIN_LENGTH:
        return None, 0.0
    best, best_score = None, 0.0
    for candidate, entry in table.items():
        if entry.get("ambiguous") or len(candidate) < FUZZY_MIN_LENGTH:
            continue
        score = jellyfish.jaro_winkler_similarity(term, candidate)
        if score > best_score:
            best, best_score = entry, score
    return (best, best_score) if best_score >= FUZZY_MIN else (None, best_score)


def normalize_clinical_term(entity_type: str, raw_text: str, extracted_code: Optional[str] = None) -> Dict[str, Any]:
    """Normalize a clinical term to a standard code. Never invents a code."""
    if not raw_text:
        return {"mapped_code": extracted_code, "mapping_status": "unmapped", "mapping_version": None,
                "mapping_confidence": 0.0, "mapping_provenance": "none"}

    table = load_domain(entity_type)
    term = " ".join(raw_text.strip().lower().split())

    entry = table.get(term)
    if entry is not None:
        if entry.get("ambiguous"):
            logger.warning(f"Ambiguous term detected: {raw_text}")
            return {"mapped_code": None, "mapping_status": "ambiguous", "mapping_version": None,
                    "mapping_confidence": 0.5, "mapping_provenance": PROVENANCE}
        exact = term == entry["canonical_name"].lower()
        return _result(entry, "exact" if exact else "mapped", 1.0)

    match, score = _fuzzy(term, table)
    if match is not None:
        logger.info(f"Fuzzy terminology match for '{raw_text}' (similarity {score:.3f})")
        return _result(match, "fuzzy", score)

    logger.info(f"Term not found in terminology tables: {raw_text}")
    return {
        "mapped_code": extracted_code,  # keep an LLM-suggested code, but mark it unverified
        "mapping_status": "rejected" if extracted_code else "unmapped",
        "mapping_version": None,
        "mapping_confidence": 0.0,
        "mapping_provenance": "llm_extraction_only" if extracted_code else "none",
    }
