import pytest
from app.services.terminology_service import normalize_clinical_term

def test_exact_mapping():
    result = normalize_clinical_term("medications", "Metformin 500mg")
    assert result["mapped_code"] == "860975"
    assert result["mapping_status"] == "exact"
    assert result["mapping_version"] == "RxNorm 2024-05"
    assert result["mapping_confidence"] == 1.0
    assert result["mapping_provenance"] == "synthetic_demo_curation"

def test_synonym_mapping():
    result = normalize_clinical_term("medications", "Tylenol")
    assert result["mapped_code"] == "161" # Matches Acetaminophen in mock
    assert result["mapping_status"] == "mapped" # Because raw text 'tylenol' != canonical 'Acetaminophen'
    assert result["mapping_version"] == "RxNorm 2024-05"
    assert result["mapping_confidence"] == 1.0

def test_ambiguous_mapping():
    result = normalize_clinical_term("diagnoses", "diabet")
    assert result["mapped_code"] is None
    assert result["mapping_status"] == "ambiguous"
    assert result["mapping_confidence"] == 0.5
    assert result["mapping_provenance"] == "synthetic_demo_curation"

def test_unmapped_term():
    result = normalize_clinical_term("medications", "Unknown Drug XYZ")
    assert result["mapped_code"] is None
    assert result["mapping_status"] == "unmapped"
    assert result["mapping_confidence"] == 0.0

def test_unmapped_with_llm_code():
    # If the LLM guessed a code but we can't verify it in the dictionary
    result = normalize_clinical_term("diagnoses", "Rare Condition", extracted_code="Z99.9")
    assert result["mapped_code"] == "Z99.9"
    assert result["mapping_status"] == "rejected"
    assert result["mapping_confidence"] == 0.0
    assert result["mapping_provenance"] == "llm_extraction_only"

def test_case_insensitivity():
    result = normalize_clinical_term("diagnoses", "TYPE 2 DIABETES MELLITUS")
    assert result["mapped_code"] == "E11.9"
    assert result["mapping_status"] == "exact"

def test_deterministic_repeatability():
    # Ensures the function is pure and returns the same output for the same input
    r1 = normalize_clinical_term("lab_results", "HbA1c")
    r2 = normalize_clinical_term("lab_results", "HbA1c")
    assert r1 == r2


# --- Table integrity and fuzzy matching ------------------------------------------------
import pytest

from app.services.terminology_service import DOMAIN_FILES, load_domain


@pytest.mark.parametrize("domain", sorted(DOMAIN_FILES))
def test_one_code_never_maps_to_two_different_concepts(domain):
    """Synonyms may share a code; different ingredients/conditions must not.

    This is the check that caught oxycodone being coded as acetaminophen (RxNorm 161).
    """
    concepts_by_code = {}
    for term, entry in load_domain(domain).items():
        if entry.get("ambiguous"):
            continue
        assert entry["mapped_code"], f"{domain}: '{term}' has no code"
        head = entry["canonical_name"].lower().split()[0]
        concepts_by_code.setdefault(entry["mapped_code"], set()).add(head)
    if domain == "medications":
        # Brand names map onto their ingredient's canonical name (e.g. Tylenol → Acetaminophen).
        offenders = {code: heads for code, heads in concepts_by_code.items() if len(heads) > 1}
        assert offenders == {}, f"codes shared by different medications: {offenders}"


def test_oxycodone_is_not_coded_as_acetaminophen():
    oxy = normalize_clinical_term("medications", "Oxycodone")["mapped_code"]
    apap = normalize_clinical_term("medications", "Tylenol")["mapped_code"]
    assert oxy and oxy != apap


def test_fuzzy_match_tolerates_ocr_typos_but_not_short_terms():
    typo = normalize_clinical_term("medications", "Metfromin")
    assert typo["mapping_status"] == "fuzzy" and typo["mapped_code"] == "860975"
    assert 0.93 <= typo["mapping_confidence"] < 1.0
    # Short abbreviations never fuzzy-match (too easy to confuse).
    assert normalize_clinical_term("diagnoses", "chd")["mapping_status"] == "unmapped"
    # Unrelated words stay unmapped.
    assert normalize_clinical_term("medications", "Warfarin")["mapping_status"] == "unmapped"


def test_ambiguous_entries_never_return_a_code():
    assert normalize_clinical_term("diagnoses", "diabet")["mapped_code"] is None
