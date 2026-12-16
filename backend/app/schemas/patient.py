from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict


class PatientCreate(BaseModel):
    patient_number: Optional[str] = None
    mrn: Optional[str] = None
    name: Optional[str] = None
    dob: Optional[str] = None
    sex: Optional[str] = None


class PatientUpdate(BaseModel):
    patient_number: Optional[str] = None
    mrn: Optional[str] = None
    name: Optional[str] = None
    dob: Optional[str] = None
    sex: Optional[str] = None
    duplicate_of: Optional[str] = None


class PatientResponse(BaseModel):
    patient_id: str
    patient_number: Optional[str] = None
    mrn: Optional[str] = None
    name: Optional[str] = None
    dob: Optional[str] = None
    sex: Optional[str] = None
    duplicate_of: Optional[str] = None
    created_at: datetime
    
    model_config = ConfigDict(from_attributes=True)


class MedicationResponse(BaseModel):
    id: str
    # The extracted field this came from (document, location, verification): see /patients/{id}/sources/{field_id}
    source_field_id: Optional[str] = None
    raw_text: str
    rxnorm_code: Optional[str] = None
    status: Optional[str] = None
    discontinued_reason: Optional[str] = None
    discontinued_date: Optional[str] = None
    started_date: Optional[str] = None
    
    mapping_status: Optional[str] = None
    mapping_version: Optional[str] = None
    mapping_confidence: Optional[float] = None
    mapping_provenance: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)


class DiagnosisResponse(BaseModel):
    id: str
    # The extracted field this came from (document, location, verification): see /patients/{id}/sources/{field_id}
    source_field_id: Optional[str] = None
    raw_text: str
    icd10_code: Optional[str] = None
    snomed_code: Optional[str] = None
    
    mapping_status: Optional[str] = None
    mapping_version: Optional[str] = None
    mapping_confidence: Optional[float] = None
    mapping_provenance: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)


class LabResultResponse(BaseModel):
    id: str
    # The extracted field this came from (document, location, verification): see /patients/{id}/sources/{field_id}
    source_field_id: Optional[str] = None
    raw_text: str
    loinc_code: Optional[str] = None
    test_name: Optional[str] = None
    value_text: Optional[str] = None
    value_numeric: Optional[float] = None
    unit: Optional[str] = None
    flag: Optional[str] = None
    recorded_at: Optional[str] = None
    
    mapping_status: Optional[str] = None
    mapping_version: Optional[str] = None
    mapping_confidence: Optional[float] = None
    mapping_provenance: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)

class AllergyResponse(BaseModel):
    id: str
    # The extracted field this came from (document, location, verification): see /patients/{id}/sources/{field_id}
    source_field_id: Optional[str] = None
    allergen: str
    reaction: Optional[str] = None
    severity: Optional[str] = None
    
    mapping_status: Optional[str] = None
    mapping_version: Optional[str] = None
    mapping_confidence: Optional[float] = None
    mapping_provenance: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)


class DocumentResponse(BaseModel):
    document_id: str
    filename: str
    document_type: Optional[str] = None
    uploaded_at: datetime
    model_config = ConfigDict(from_attributes=True)


class PatientProfileResponse(BaseModel):
    patient: PatientResponse
    diagnoses: List[DiagnosisResponse] = []
    medications: List[MedicationResponse] = []
    lab_results: List[LabResultResponse] = []
    allergies: List[AllergyResponse] = []
    documents: List[DocumentResponse] = []
    model_config = ConfigDict(from_attributes=True)


class SourceResponse(BaseModel):
    """Where one value in a patient record came from, and who checked it."""
    field_id: str
    field_name: str
    value: Optional[Any] = None             # as extracted
    verified_value: Optional[Any] = None    # as corrected by a reviewer, if they changed it
    confidence_score: Optional[float] = None
    # auto_passed (confident enough to skip review) | human_verified | pending | rejected
    verification_status: str
    bounding_box: Optional[Dict[str, float]] = None  # normalised 0-1, on page 1
    document_id: str
    filename: str
    document_type: Optional[str] = None
    uploaded_at: datetime
    verified_by: Optional[str] = None        # reviewer email
    verified_at: Optional[datetime] = None


class AskRequest(BaseModel):
    question: str
    conversation_id: Optional[str] = None


class CitationSchema(BaseModel):
    document_id: str
    snippet: str
    document_type: Optional[str] = None
    page: Optional[str] = None
    source_field_id: Optional[str] = None
    document_revision: Optional[int] = None
    bounding_box: Optional[str] = None
    location: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)


class AskResponse(BaseModel):
    answer: str
    conversation_id: str
    source_documents: List[CitationSchema] = []
    citations: List[CitationSchema] = []


