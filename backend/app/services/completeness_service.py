import structlog
from uuid import UUID
from typing import Optional, Any
from sqlalchemy.orm import Session
from sqlalchemy import select

from app.config.complaint_checklists import COMPLAINT_CHECKLISTS, BANNED_PHRASES, DOCUMENTATION_EVIDENCE
from app.models.department_completeness_setting import DepartmentCompletenessSetting
from app.models.patient import Patient
from app.models.clinical_entities import Allergy, Medication, Vital, Procedure, LabResult
from app.models.canonical_patient_record import CanonicalPatientRecord
from app.models.document import Document
from app.schemas.completeness import CompletenessCheckResponse, DocumentedFieldItem, MissingFieldItem
from app.models.extracted_field import ExtractedField, VerificationStatus
from app.models.note import Note
import re

log = structlog.get_logger()


LABEL_TO_FIELD: dict[str, str] = {
    "Onset date": "onset_date",
    "Duration": "duration",
    "Known allergies": "allergies",
    "Current medications": "current_medications",
    "Travel history (last 30 days)": "travel_history",
    "Smoking history": "smoking_history",
    "Occupational exposure": "occupational_exposure",
    "Vaccination history": "vaccination_history",
    "Last normal bowel movement": "last_normal_bowel_movement",
    "Dietary history (last 48 h)": "dietary_history",
    "Nausea / vomiting present": "nausea_vomiting",
    "Cough character": "cough_character",
    "Radiation pattern": "radiation_pattern",
    "Associated symptoms": "associated_symptoms",
    "Family history of cardiac events": "family_history_cardiac",
    "Exercise tolerance baseline": "exercise_tolerance",
    "Laterality": "laterality",
    "Loss of consciousness (Y/N)": "loss_of_consciousness",
    "Seizure history": "seizure_history",
    "Recent head trauma": "recent_head_trauma",
}


# Field names a verified document value may carry for a checklist item (the slot's own
# field name, plus the names extraction already uses).
FIELD_NAMES_FOR_LABEL: dict[str, set[str]] = {label: {field} for label, field in LABEL_TO_FIELD.items()}
FIELD_NAMES_FOR_LABEL["Known allergies"] |= {"allergies"}
FIELD_NAMES_FOR_LABEL["Current medications"] |= {"medications", "current_medications"}

_EVIDENCE_PATTERNS = {label: re.compile(pattern, re.IGNORECASE) for label, pattern in DOCUMENTATION_EVIDENCE.items()}


class CompletenessService:
    def __init__(self, db: Session):
        self.db = db

    # ------------------------------------------------------------------
    # Banned-phrase guard — MUST be called before any label is returned
    # ------------------------------------------------------------------
    def _validate_label(self, label: str) -> None:
        lower = label.lower()
        for phrase in BANNED_PHRASES:
            if phrase in lower:
                raise ValueError(
                    f"Completeness label contains banned phrase '{phrase}': {label!r}"
                )

    # ------------------------------------------------------------------
    # Where a checklist item is documented
    # ------------------------------------------------------------------
    def _evidence(self, patient_id: str):
        """
        Returns a lookup: checklist label -> (source, when) for the first place it is
        documented, or None. In order: the structured record (allergies, medications),
        a verified value read from a document, then the patient's clinician notes, newest
        first. Only the source is reported, never the text (AC-3).
        """
        has_allergies = self.db.query(Allergy.id).filter(Allergy.patient_id == patient_id).first() is not None
        has_meds = self.db.query(Medication.id).filter(Medication.patient_id == patient_id).first() is not None

        doc_ids = [d.document_id for d in self.db.query(Document.document_id).filter(Document.patient_id == patient_id).all()]
        verified: set[str] = set()
        if doc_ids:
            verified |= {r.field_name for r in self.db.query(CanonicalPatientRecord.field_name).filter(CanonicalPatientRecord.document_id.in_(doc_ids)).all()}
            verified |= {r.field_name for r in self.db.query(ExtractedField.field_name).filter(
                ExtractedField.document_id.in_(doc_ids),
                ExtractedField.verification_status.in_([VerificationStatus.HUMAN_VERIFIED, VerificationStatus.AUTO_PASSED]),
            ).all()}

        notes = (
            self.db.query(Note.content, Note.created_at)
            .filter(Note.patient_id == patient_id)
            .order_by(Note.created_at.desc())
            .all()
        )

        def find(label: str):
            if label == "Known allergies" and has_allergies:
                return ("Allergy record", None)
            if label == "Current medications" and has_meds:
                return ("Medication record", None)
            if FIELD_NAMES_FOR_LABEL.get(label, set()) & verified:
                return ("Verified document value", None)
            pattern = _EVIDENCE_PATTERNS.get(label)
            if pattern:
                for content, created_at in notes:
                    if content and pattern.search(content):
                        return ("Clinician note", created_at)
            return None

        return find

    # ------------------------------------------------------------------
    # Toggle check
    # ------------------------------------------------------------------
    def is_enabled_for_department(self, department_id: UUID | str) -> bool:
        dept_str = str(department_id)
        setting = self.db.query(DepartmentCompletenessSetting).filter(
            DepartmentCompletenessSetting.department_id == dept_str
        ).first()
        if setting is None:
            return True   # default: enabled
        return setting.enabled

    # ------------------------------------------------------------------
    # Core check
    # ------------------------------------------------------------------
    def check(
        self,
        patient_id: UUID | str,
        complaint_type: str,
        department_id: UUID | str,
    ) -> CompletenessCheckResponse:
        """
        1. Check department toggle — if disabled, return feature_enabled=False
           with empty missing_fields.
        2. Look up checklist for complaint_type (fall back to "general").
        3. Load patient record fields; determine which checklist items are
           undocumented (null / empty string in the canonical record).
        4. Validate every field label against BANNED_PHRASES before including.
        5. Return CompletenessCheckResponse.
        Never surface diagnostic content — only field-slot labels.
        """
        patient_str = str(patient_id)
        p_uuid = UUID(patient_str) if isinstance(patient_id, str) else patient_id

        enabled = self.is_enabled_for_department(department_id)
        if not enabled:
            log.info("completeness_check_skipped", patient_id=patient_str, reason="department_disabled")
            return CompletenessCheckResponse(
                patient_id=p_uuid,
                complaint_type=complaint_type,
                missing_fields=[],
                total_required=0,
                total_documented=0,
                feature_enabled=False,
            )

        checklist = COMPLAINT_CHECKLISTS.get(complaint_type, COMPLAINT_CHECKLISTS["general"])

        # Load patient
        patient = self.db.query(Patient).filter(Patient.patient_id == patient_str).first()
        if patient is None:
            raise ValueError(f"Patient {patient_id} not found")

        evidence = self._evidence(patient_str)
        missing: list[MissingFieldItem] = []
        documented: list[DocumentedFieldItem] = []

        for label in checklist:
            self._validate_label(label)  # AC-3 guard
            field_attr = LABEL_TO_FIELD.get(label)
            value = getattr(patient, field_attr, None) if field_attr else None
            if value is not None and not (isinstance(value, str) and not value.strip()):
                documented.append(DocumentedFieldItem(field_label=label, source="Patient record"))
                continue
            found = evidence(label)
            if found:
                documented.append(DocumentedFieldItem(field_label=label, source=found[0], recorded_at=found[1]))
            else:
                missing.append(MissingFieldItem(field_label=label))
        documented_count = len(documented)

        log.info(
            "completeness_check_complete",
            patient_id=patient_str,
            complaint_type=complaint_type,
            missing=len(missing),
        )

        return CompletenessCheckResponse(
            patient_id=p_uuid,
            complaint_type=complaint_type,
            missing_fields=missing,
            total_required=len(checklist),
            total_documented=documented_count,
            feature_enabled=True,
            documented_fields=documented,
        )
