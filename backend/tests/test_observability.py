"""Prometheus metrics endpoint and Sentry PHI scrubbing."""
import uuid

from fastapi.testclient import TestClient

from app.core.observability import _scrub
from app.main import app
from app.models.document import Document
from app.models.pending_review import PendingReview, ReviewStatus
from tests.conftest import TestingSessionLocal


def test_metrics_expose_pipeline_and_review_gauges(client):
    db = TestingSessionLocal()
    doc_id = str(uuid.uuid4())
    db.add(Document(document_id=doc_id, filename="m.pdf", raw_uri="uploads/m.pdf", filetype="pdf", status="failed"))
    db.add(PendingReview(id=str(uuid.uuid4()), document_id=doc_id, field_name="medications",
                         extracted_value="x", confidence_score=0.2, status=ReviewStatus.PENDING))
    db.commit()
    db.close()
    client.get("/api/v1/health")
    body = TestClient(app).get("/metrics").text
    assert 'clinical_documents{status="failed"} 1.0' in body
    assert "clinical_documents_failed_24h 1.0" in body
    assert "clinical_review_backlog 1.0" in body
    # Requests are labelled by route template, never by raw path.
    assert 'route="/api/v1/health"' in body


def test_metrics_labels_never_contain_ids(client):
    doc_id = str(uuid.uuid4())
    client.get(f"/api/v1/documents/{doc_id}")
    body = TestClient(app).get("/metrics").text
    assert doc_id not in body
    assert 'route="/api/v1/documents/{document_id}"' in body


def test_sentry_events_are_scrubbed_of_phi():
    event = {"request": {"url": "https://x/api/v1/patients/p1", "data": {"note": "diabetic"},
                         "query_string": "q=name", "cookies": {"access_token": "t"}, "headers": {"Authorization": "b"}},
             "user": {"email": "nurse@example.com"}}
    scrubbed = _scrub(event, None)
    assert scrubbed["request"] == {"url": "https://x/api/v1/patients/p1"}
    assert "user" not in scrubbed


def test_multi_segment_path_params_collapse_to_one_label():
    c = TestClient(app)
    c.get("/ui/patients/123/dashboard")
    c.get("/ui/assets/app.js")
    body = c.get("/metrics").text
    assert 'route="/ui/{full_path}"' in body
    assert "patients/123" not in body
