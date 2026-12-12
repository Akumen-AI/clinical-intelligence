"""Broker-mode job dispatch: durable publish, and explicit failure when the broker is down."""
import io
import time

import pytest

from app.celery_app import celery_app
from tests.test_upload import make_valid_pdf_bytes


@pytest.fixture
def broker_mode():
    celery_app.conf.task_always_eager = False
    yield
    celery_app.conf.task_always_eager = True


def test_upload_publishes_to_broker_without_running_inline(client, broker_mode, mocker):
    published = mocker.patch("app.tasks.document_tasks.process_document_task.delay")
    resp = client.post("/api/v1/documents/upload",
                       files=[("files", ("q.pdf", io.BytesIO(make_valid_pdf_bytes()), "application/pdf"))])
    assert resp.status_code == 201
    doc_id = resp.json()["accepted"][0]["document_id"]
    published.assert_called_once()
    assert published.call_args.args[0] == doc_id
    # Nothing ran in-process: the document is still waiting for a worker.
    assert client.get(f"/api/v1/documents/{doc_id}/status").json()["status"] == "QUEUED"


def test_upload_fails_visibly_when_broker_is_down(client, broker_mode):
    # conftest points CELERY_BROKER_URL at a closed port.
    started = time.time()
    resp = client.post("/api/v1/documents/upload",
                       files=[("files", ("q.pdf", io.BytesIO(make_valid_pdf_bytes()), "application/pdf"))])
    assert resp.status_code == 503
    assert time.time() - started < 30, "publishing must fail fast, not hang the request"
    docs = client.get("/api/v1/documents").json()
    assert docs and docs[0]["status"] == "failed"


def test_queue_health_reports_mode(client):
    assert client.get("/api/v1/health/queue").json()["mode"] == "eager"
