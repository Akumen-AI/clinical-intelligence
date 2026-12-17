from typing import List, Dict, Optional, Any
from datetime import datetime
from pydantic import BaseModel, ConfigDict
from app.schemas.patient import PatientResponse, AllergyResponse, LabResultResponse, DiagnosisResponse
from app.schemas.timeline import TimelineEventSchema

class LabTrendPointSchema(BaseModel):
    date: str
    value: float
    unit: Optional[str] = None
    flag: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)

class CurrentMedicationSchema(BaseModel):
    id: str
    raw_text: str
    rxnorm_code: Optional[str] = None
    status: Optional[str] = None
    started_date: Optional[str] = None
    model_config = ConfigDict(from_attributes=True)

class PatientDashboardResponse(BaseModel):
    patient: PatientResponse
    allergies: List[AllergyResponse] = []
    current_medications: List[CurrentMedicationSchema] = []
    diagnoses: List[DiagnosisResponse] = []
    lab_trends: Dict[str, List[LabTrendPointSchema]] = {}
    other_lab_results: List[LabResultResponse] = []
    recent_events: List[TimelineEventSchema] = []
    total_events: int
    generated_at: datetime
    model_config = ConfigDict(from_attributes=True)

class DashboardMetric(BaseModel):
    key: str
    label: str
    value: Optional[Any] = None
    unit: Optional[str] = None
    chart: List[Dict[str, Any]] = []
    series: List[Dict[str, Any]] = []
    available: bool = True
    note: Optional[str] = None
    # Occupancy only: the beds it was measured against and the patients in them.
    capacity: Optional[int] = None
    occupied: Optional[int] = None


class BedNumbers(BaseModel):
    """Staffed beds: the hospital total (optional) and each department that has a number."""
    hospital: Optional[int] = None
    departments: Dict[str, int] = {}

class DashboardFilter(BaseModel):
    department: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None

class DepartmentDashboardResponse(BaseModel):
    department: Optional[str] = None
    filters: DashboardFilter
    metrics: List[DashboardMetric]

class HospitalDashboardResponse(BaseModel):
    hospital: str = "main"
    filters: DashboardFilter
    metrics: List[DashboardMetric]
