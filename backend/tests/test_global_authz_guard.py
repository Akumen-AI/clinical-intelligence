"""Every patient- or document-scoped route must refuse a user without access to that record.

Uses a REAL patient and a REAL linked document so that a 404 ("not found") or 422 (bad
fake id) can never masquerade as a successful authorization check.
"""
import uuid

from fastapi.testclient import TestClient

from app.main import app
from app.models.document import Document
from app.models.patient import Patient
from app.models.user import UserRole

DENIED = {401, 403}
# Routes whose request body is validated before the handler runs may answer 422 for an
# empty body; that still proves no data was returned. Their authz is covered by targeted
# tests (test_patient_rbac_endpoints, test_link_patient, ...).
DENIED_OR_INVALID_BODY = DENIED | {422}

HIDDEN_ROUTES = [
    ("get", "/api/v1/documents/{document_id}/file"),
    ("get", "/api/v1/audit-log/patient/{patient_id}"),
]


def _seed(db):
    patient_id = str(uuid.uuid4())
    document_id = str(uuid.uuid4())
    db.add(Patient(patient_id=patient_id, mrn=f"MRN-{patient_id[:8]}", name="Guarded Patient"))
    db.add(Document(document_id=document_id, patient_id=patient_id, filename="guarded.pdf",
                    raw_uri="uploads/guarded.pdf", filetype="pdf", status="extracted"))
    db.commit()
    return patient_id, document_id


def _call(client, method, path):
    if method == "get":
        return client.get(path)
    if method == "delete":
        return client.delete(path)
    if method == "post":
        return client.post(path, json={})
    if method == "patch":
        return client.patch(path, json={})
    if method == "put":
        return client.put(path, json={})
    return None


def test_all_patient_and_document_routes_have_authz_guards():
    from tests.test_patient_rbac_endpoints import get_auth_client
    from tests.conftest import TestingSessionLocal

    db = TestingSessionLocal()
    patient_id, document_id = _seed(db)
    client = get_auth_client(db, UserRole.DOCTOR, patient_access=["some-other-patient"])

    paths = TestClient(app).get("/openapi.json").json()["paths"]
    candidates = [(m.lower(), p) for p, item in paths.items() for m in item.keys()] + HIDDEN_ROUTES

    tested = []
    for method, path in candidates:
        scoped = "{patient_id}" in path or "{document_id}" in path or "/patient/{id}" in path
        if not scoped:
            continue
        concrete = (path.replace("{patient_id}", patient_id)
                        .replace("{document_id}", document_id)
                        .replace("/patient/{id}", f"/patient/{patient_id}"))
        res = _call(client, method, concrete)
        if res is None:
            continue
        allowed = DENIED if method in ("get", "delete") else DENIED_OR_INVALID_BODY
        assert res.status_code in allowed, (
            f"{method.upper()} {path} returned {res.status_code} for a doctor without access "
            f"to the patient/document: {res.text[:200]}"
        )
        tested.append(f"{method.upper()} {path}")

    db.close()
    assert len(tested) > 15, f"Expected to exercise many scoped routes, got {len(tested)}: {tested}"
