"""A checklist item counts as documented when the record holds it or a clinician note addresses it."""
import uuid
from datetime import datetime, timedelta, timezone

from app.config.complaint_checklists import BANNED_PHRASES, COMPLAINT_CHECKLISTS, DOCUMENTATION_EVIDENCE
from app.models.clinical_entities import Allergy
from app.models.document import Document
from app.models.extracted_field import ExtractedField, VerificationStatus
from app.models.note import Note
from app.models.patient import Patient
from app.models.user import User, UserRole
from app.services.completeness_service import CompletenessService


def _patient(db):
    pid = str(uuid.uuid4())
    db.add(Patient(patient_id=pid, name="Evidence Test", status="active"))
    db.commit()
    return pid


def _note(db, pid, text, days_ago=0):
    author = User(id=uuid.uuid4(), email=f"dr-{uuid.uuid4().hex[:6]}@test.clinic.org", role=UserRole.DOCTOR)
    db.add(author)
    db.add(Note(patient_id=pid, author_id=author.id, author_role="doctor", content=text,
                created_at=datetime.now(timezone.utc) - timedelta(days=days_ago)))
    db.commit()


def _check(db, pid, complaint="general"):
    res = CompletenessService(db).check(patient_id=pid, complaint_type=complaint, department_id=uuid.uuid4())
    return {m.field_label for m in res.missing_fields}, {d.field_label: d.source for d in res.documented_fields}


def test_nothing_on_record_means_every_item_is_missing(db_session):
    pid = _patient(db_session)
    missing, documented = _check(db_session, pid)
    assert missing == set(COMPLAINT_CHECKLISTS["general"]) and documented == {}


def test_a_note_documents_what_it_addresses_including_negatives(db_session):
    pid = _patient(db_session)
    _note(db_session, pid, "Cough started 3 days ago, dry. Denies smoking. No recent travel. NKDA.")
    missing, documented = _check(db_session, pid, "respiratory")
    for label in ["Onset date", "Duration", "Cough character", "Smoking history", "Travel history (last 30 days)", "Known allergies"]:
        assert documented.get(label) == "Clinician note", label
    assert {"Occupational exposure", "Vaccination history", "Current medications"} <= missing


def test_structured_records_and_verified_values_count(db_session):
    pid = _patient(db_session)
    doc_id = str(uuid.uuid4())
    db_session.add(Document(document_id=doc_id, filename="d.pdf", raw_uri="u/d.pdf", filetype="pdf", status="committed", patient_id=pid))
    db_session.add(ExtractedField(field_id=str(uuid.uuid4()), document_id=doc_id, field_name="medications", raw_value="Metformin",
                                  confidence_score=0.95, verification_status=VerificationStatus.AUTO_PASSED))
    db_session.add(ExtractedField(field_id=str(uuid.uuid4()), document_id=doc_id, field_name="travel_history", raw_value="Kerala",
                                  confidence_score=0.4, verification_status=VerificationStatus.PENDING))  # unverified: does not count
    db_session.add(Allergy(patient_id=pid, raw_text="Penicillin", allergen="Penicillin"))
    db_session.commit()
    missing, documented = _check(db_session, pid)
    assert documented["Known allergies"] == "Allergy record"
    assert documented["Current medications"] == "Verified document value"
    assert "Travel history (last 30 days)" in missing


def test_patterns_cover_every_item_and_name_no_conclusions():
    labels = {label for items in COMPLAINT_CHECKLISTS.values() for label in items}
    assert labels == set(DOCUMENTATION_EVIDENCE)
    for label in labels:
        assert not any(phrase in label.lower() for phrase in BANNED_PHRASES)
