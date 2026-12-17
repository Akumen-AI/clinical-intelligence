from uuid import UUID
from datetime import datetime
from typing import Optional, List, Union
from pydantic import BaseModel, ConfigDict, field_serializer


class CompletenessCheckRequest(BaseModel):
    patient_id: UUID
    complaint_type: str   # must match a key in COMPLAINT_CHECKLISTS


class MissingFieldItem(BaseModel):
    field_label: str      # human-readable, never diagnostic


class DocumentedFieldItem(BaseModel):
    field_label: str                     # the checklist slot, never its content
    source: str                          # "Clinician note", "Allergy record", ...
    recorded_at: Optional[datetime] = None


class CompletenessCheckResponse(BaseModel):
    patient_id: UUID
    complaint_type: str
    missing_fields: List[MissingFieldItem]
    total_required: int
    total_documented: int
    feature_enabled: bool
    documented_fields: List[DocumentedFieldItem] = []

    model_config = ConfigDict(from_attributes=True)

    @field_serializer("patient_id", mode="plain")
    def serialize_uuid(self, v):
        if v is None:
            return None
        return str(v)


class DepartmentSettingIn(BaseModel):
    enabled: bool


class DepartmentSettingOut(BaseModel):
    department_id: Union[UUID, str]
    enabled: bool

    model_config = ConfigDict(from_attributes=True)

    @field_serializer("department_id", mode="plain")
    def serialize_uuid(self, v):
        if v is None:
            return None
        return str(v)


class ChecklistOut(BaseModel):
    id: str
    label: str
    fields: List[str]


class DepartmentToggleIn(BaseModel):
    department: str
    enabled: bool


class DepartmentToggleOut(BaseModel):
    department: str
    enabled: bool


class PatientGaps(BaseModel):
    patient_id: str
    name: Optional[str] = None
    mrn: Optional[str] = None
    total_required: int
    total_documented: int
    missing_fields: List[str]
    documented_fields: List[DocumentedFieldItem] = []


class FieldGapCount(BaseModel):
    label: str
    count: int


class CompletenessOverview(BaseModel):
    department: str
    complaint_type: str
    enabled: bool
    patients_checked: int
    truncated: bool
    patients: List[PatientGaps]
    missing_by_field: List[FieldGapCount]
