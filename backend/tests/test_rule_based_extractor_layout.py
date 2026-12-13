"""Regression tests from the printed-document evaluation (scripts/evaluate_printed_extraction.py)."""
from app.services.classification.keyword_classifier import KeywordClassifier
from app.services.extraction.rule_based_extractor import RuleBasedFieldExtractor

DISCHARGE = """CITY GENERAL HOSPITAL
DISCHARGE SUMMARY

Patient Name: David Martinez
Date of Birth: 1965-07-30
Date: 2026-08-01

Diagnosis: Essential hypertension

Blood Pressure: 142/90 mmHg

Medications:
Lisinopril 10mg once daily
Amlodipine 5mg at bedtime

Attending Physician: Dr: R. Patel
"""


def test_sections_survive_blank_lines_and_stop_at_next_label():
    fields = RuleBasedFieldExtractor().extract(DISCHARGE).fields
    assert [m.medication_name for m in fields.medications] == ["Lisinopril", "Amlodipine"]
    assert fields.medications[0].dosage == "10mg" and fields.medications[0].frequency == "once daily"
    assert [d.condition_name for d in fields.diagnosis] == ["Essential hypertension"]


def test_name_stop_words_need_word_boundaries():
    assert RuleBasedFieldExtractor().extract(DISCHARGE).fields.patient_identifier.name == "David Martinez"


def test_ocr_doctor_prefix_is_normalised():
    assert RuleBasedFieldExtractor().extract(DISCHARGE).fields.ordering_physician.name == "Dr. R. Patel"


def test_prescription_section_does_not_swallow_the_doctor_line():
    text = "PRESCRIPTION\nPatient Name: Li Wei\n\nRx:\nMetformin 500mg twice daily\nPrescribing Doctor: Dr. A. Kumar\n"
    meds = RuleBasedFieldExtractor().extract(text).fields.medications
    assert [m.medication_name for m in meds] == ["Metformin"]


def test_keyword_classifier_uses_heading_and_never_guesses():
    clf = KeywordClassifier()
    assert clf.classify(DISCHARGE).document_type == "Discharge Summary"
    assert clf.classify(DISCHARGE).confidence == 0.85
    assert clf.classify("LABORATORY REPORT\nHemoglobin: 13 g/dL").document_type == "Lab Report"
    # Conflicting headings and no evidence both stay Unknown (everything goes to review).
    assert clf.classify("PRESCRIPTION\nDISCHARGE SUMMARY\n").document_type == "Unknown"
    assert clf.classify("hello world").confidence == 0.0
    # Body-only evidence stays below the routing trust gate.
    assert clf.classify("Notes\nReference range for HbA1c").confidence < 0.8
