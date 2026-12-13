"""Deterministic document classifier used when no LLM is reachable.

Looks for a document-type heading near the top of the text (where clinical forms put
their title) and, failing that, for weaker keywords anywhere. It never guesses: no match,
or matches for more than one type, gives ``Unknown``, which routes everything to review.

Confidence levels (compared against DOCUMENT_CLASSIFICATION_THRESHOLD / the routing
trust gate):
  * exactly one type in the heading lines → 0.85
  * one type only from body keywords      → 0.60 (below the gate: fields still reviewed)
"""
import re
from typing import Dict, List

from app.services.classification.base import ClassificationResult, DocumentClassifier

HEADING_LINES = 6

_HEADINGS: Dict[str, List[str]] = {
    "Discharge Summary": [r"\bdischarge\s+summary\b", r"\bdischarge\s+report\b"],
    "Prescription": [r"\bprescription\b", r"^\s*rx\b"],
    "Lab Report": [r"\blab(?:oratory)?\s+report\b", r"\btest\s+report\b", r"\bpathology\s+report\b",
                   r"\bdiagnostics?\s+laboratory\b"],
    "Referral": [r"\breferral\b"],
    "Admission Form": [r"\badmission\s+(?:form|note|record)\b"],
}

_BODY_KEYWORDS: Dict[str, List[str]] = {
    "Discharge Summary": [r"\bdate\s+of\s+discharge\b", r"\bdischarge\s+medications?\b"],
    "Prescription": [r"\bprescribing\s+doctor\b", r"\bdispense\b", r"\brefills?\b"],
    "Lab Report": [r"\breference\s+range\b", r"\bspecimen\b", r"\bhba1c\b", r"\bhemoglobin\b"],
    "Referral": [r"\breferred\s+to\b", r"\breason\s+for\s+referral\b"],
    "Admission Form": [r"\bdate\s+of\s+admission\b", r"\badmitting\s+diagnosis\b"],
}


def _matches(patterns: Dict[str, List[str]], text: str) -> set:
    return {doc_type for doc_type, pats in patterns.items()
            if any(re.search(p, text, re.IGNORECASE | re.MULTILINE) for p in pats)}


class KeywordClassifier(DocumentClassifier):
    def classify(self, text: str) -> ClassificationResult:
        if not text or not text.strip():
            return ClassificationResult(document_type="Unknown", confidence=0.0)
        heading = "\n".join([line for line in text.splitlines() if line.strip()][:HEADING_LINES])
        in_heading = _matches(_HEADINGS, heading)
        if len(in_heading) == 1:
            return ClassificationResult(document_type=in_heading.pop(), confidence=0.85)
        if len(in_heading) > 1:
            return ClassificationResult(document_type="Unknown", confidence=0.0)
        in_body = _matches(_BODY_KEYWORDS, text)
        if len(in_body) == 1:
            return ClassificationResult(document_type=in_body.pop(), confidence=0.60)
        return ClassificationResult(document_type="Unknown", confidence=0.0)
