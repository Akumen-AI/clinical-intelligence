"""Backend behaviour the Patient workspace relies on: value provenance and the page image."""
import io
import uuid
from datetime import datetime, timezone

from PIL import Image

from app.models.clinical_entities import Medication
from app.models.document import Document
from app.models.extracted_field import ExtractedField
from app.models.patient import Patient
from app.models.pending_review import PendingReview, ReviewStatus
from app.models.user import User, UserRole
from app.services import upload_service
from tests.test_patient_rbac_endpoints import db_session, get_auth_client  # noqa: F401  (fixture)

BOX = {"x": 0.1, "y": 0.2, "width": 0.5, "height": 0.05}


def _patient_with_source(db, image=False):
    patient_id = str(uuid.uuid4())
    doc_id = str(uuid.uuid4())
    db.add(Patient(patient_id=patient_id, mrn=f"MRN-{patient_id[:6]}", name="Source Patient"))
    filename = f"{doc_id}.png"
    if image:
        import os
        with open(os.path.join(upload_service.storage_provider.base_dir, filename), "wb") as fh:
            fh.write(_png())
    db.add(Document(document_id=doc_id, patient_id=patient_id, filename="discharge.png",
                    raw_uri=f"uploads/{filename}", filetype="png", status="committed"))
    db.flush()
    field = ExtractedField(document_id=doc_id, field_name="medications", raw_value=[{"medication_name": "Metformin"}],
                           confidence_score=0.62, bounding_box=BOX, verification_status="human_verified")
    db.add(field)
    db.flush()
    db.add(Medication(id=str(uuid.uuid4()), patient_id=patient_id, raw_text="Metformin 500mg", source_field_id=field.field_id))
    db.commit()
    return patient_id, doc_id, field.field_id


def _png():
    buf = io.BytesIO()
    Image.new("RGB", (40, 60), (250, 250, 248)).save(buf, format="PNG")
    return buf.getvalue()


def test_records_say_where_each_value_came_from(db_session):  # noqa: F811
    patient_id, _, field_id = _patient_with_source(db_session)
    doctor = get_auth_client(db_session, UserRole.DOCTOR, patient_access=[patient_id])
    meds = doctor.get(f"/api/v1/patients/{patient_id}/records").json()["medications"]
    assert meds[0]["source_field_id"] == field_id


def test_source_names_document_location_and_reviewer(db_session):  # noqa: F811
    patient_id, doc_id, field_id = _patient_with_source(db_session)
    nurse = get_auth_client(db_session, UserRole.NURSE, patient_access=[patient_id])
    reviewer = db_session.query(User).filter(User.role == UserRole.NURSE).order_by(User.created_at.desc()).first()
    db_session.add(PendingReview(id=str(uuid.uuid4()), document_id=doc_id, field_name="medications", extracted_value="[]",
                                 confidence_score=0.62, status=ReviewStatus.APPROVED, created_at=datetime.now(timezone.utc),
                                 reviewer_id=str(reviewer.id), reviewed_at=datetime.now(timezone.utc)))
    db_session.commit()

    res = nurse.get(f"/api/v1/patients/{patient_id}/sources/{field_id}")
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["document_id"] == doc_id
    assert body["filename"] == "discharge.png"
    assert body["bounding_box"] == BOX
    assert body["verification_status"] == "human_verified"
    assert body["verified_by"] == reviewer.email
    assert body["verified_at"]


def test_source_of_another_patient_is_not_found(db_session):  # noqa: F811
    patient_a, _, _ = _patient_with_source(db_session)
    _, _, field_b = _patient_with_source(db_session)
    doctor = get_auth_client(db_session, UserRole.DOCTOR, patient_access=[patient_a])
    assert doctor.get(f"/api/v1/patients/{patient_a}/sources/{field_b}").status_code == 404


def test_source_requires_access_to_the_patient(db_session):  # noqa: F811
    patient_id, _, field_id = _patient_with_source(db_session)
    outsider = get_auth_client(db_session, UserRole.DOCTOR, patient_access=[])
    assert outsider.get(f"/api/v1/patients/{patient_id}/sources/{field_id}").status_code == 403


def test_document_page_renders_for_allowed_users_only(db_session):  # noqa: F811
    patient_id, doc_id, _ = _patient_with_source(db_session, image=True)
    doctor = get_auth_client(db_session, UserRole.DOCTOR, patient_access=[patient_id])
    res = doctor.get(f"/api/v1/documents/{doc_id}/page")
    assert res.status_code == 200, res.text
    assert res.headers["content-type"] == "image/jpeg"
    assert Image.open(io.BytesIO(res.content)).size == (40, 60)

    outsider = get_auth_client(db_session, UserRole.DOCTOR, patient_access=[])
    assert outsider.get(f"/api/v1/documents/{doc_id}/page").status_code == 403


def test_text_document_has_no_page(db_session):  # noqa: F811
    patient_id, doc_id, _ = _patient_with_source(db_session)
    db_session.query(Document).filter(Document.document_id == doc_id).update({"filetype": "text/plain"})
    db_session.commit()
    doctor = get_auth_client(db_session, UserRole.DOCTOR, patient_access=[patient_id])
    assert doctor.get(f"/api/v1/documents/{doc_id}/page").status_code == 415


def test_context_panel_lists_recorded_allergies(db_session):  # noqa: F811
    from app.models.clinical_entities import Allergy
    patient_id, _, _ = _patient_with_source(db_session)
    db_session.add(Allergy(id=str(uuid.uuid4()), patient_id=patient_id, allergen="Contrast dye", raw_text="Contrast dye - anaphylaxis", reaction="Anaphylaxis", severity="Severe"))
    db_session.commit()
    nurse = get_auth_client(db_session, UserRole.NURSE, patient_access=[patient_id])
    panel = nurse.get(f"/api/v1/patients/{patient_id}/context-panel").json()
    assert "Contrast dye: Anaphylaxis (severe)" in panel["allergies"]
    assert "diagnos" not in str(panel).lower()
