"""Reviewer claim locking and optimistic concurrency on the pending-review queue."""
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.core.security import create_access_token
from app.models.document import Document
from app.models.pending_review import PendingReview, ReviewStatus
from app.models.user import User, UserRole
from tests.conftest import TestingSessionLocal


@pytest.fixture
def db():
    session = TestingSessionLocal()
    yield session
    session.close()


def _nurse(db):
    user = User(id=uuid.uuid4(), email=f"{uuid.uuid4()}@test.clinic.org", role=UserRole.NURSE)
    db.add(user)
    db.commit()
    c = TestClient(app)
    c.headers.update({"Authorization": f"Bearer {create_access_token({'sub': str(user.id)})}"})
    return c, user


@pytest.fixture
def queued_doc(db):
    doc_id = str(uuid.uuid4())
    db.add(Document(document_id=doc_id, filename="claim.pdf", raw_uri="uploads/claim.pdf",
                    filetype="pdf", status="extracted", patient_id=None))
    review_ids = []
    for name in ("medications", "diagnoses"):
        rid = str(uuid.uuid4())
        review_ids.append(rid)
        db.add(PendingReview(id=rid, document_id=doc_id, field_name=name, extracted_value="x",
                             confidence_score=0.4, status=ReviewStatus.PENDING))
    db.commit()
    return doc_id, review_ids


def test_second_reviewer_cannot_claim_a_claimed_document(db, queued_doc):
    doc_id, _ = queued_doc
    alice, _ = _nurse(db)
    bob, _ = _nurse(db)
    first = alice.post(f"/api/v1/review/documents/{doc_id}/claim")
    assert first.status_code == 200 and first.json()["claimed"] == 2
    assert bob.post(f"/api/v1/review/documents/{doc_id}/claim").status_code == 409
    # Re-claiming your own document just refreshes the claim.
    assert alice.post(f"/api/v1/review/documents/{doc_id}/claim").status_code == 200


def test_other_reviewer_cannot_decide_claimed_item(db, queued_doc):
    doc_id, review_ids = queued_doc
    alice, _ = _nurse(db)
    bob, _ = _nurse(db)
    alice.post(f"/api/v1/review/documents/{doc_id}/claim")
    res = bob.patch(f"/api/v1/review/pending/{review_ids[0]}", json={"action": "reject"})
    assert res.status_code == 409
    assert alice.patch(f"/api/v1/review/pending/{review_ids[0]}", json={"action": "reject"}).status_code == 200


def test_released_or_expired_claims_can_be_taken_over(db, queued_doc):
    doc_id, review_ids = queued_doc
    alice, _ = _nurse(db)
    bob, _ = _nurse(db)
    alice.post(f"/api/v1/review/documents/{doc_id}/claim")
    assert alice.delete(f"/api/v1/review/documents/{doc_id}/claim").json()["released"] == 2
    assert bob.post(f"/api/v1/review/documents/{doc_id}/claim").status_code == 200

    # Simulate an abandoned claim from 20 minutes ago.
    stale = datetime.now(timezone.utc) - timedelta(minutes=20)
    db.query(PendingReview).filter(PendingReview.document_id == doc_id).update({"claimed_at": stale})
    db.commit()
    assert alice.post(f"/api/v1/review/documents/{doc_id}/claim").status_code == 200


def test_stale_version_loses_the_race(db, queued_doc):
    """If the row changed after the handler read it, the conditional update rejects the write."""
    _, review_ids = queued_doc
    alice, _ = _nurse(db)

    def concurrent_writer():
        other = TestingSessionLocal()
        other.query(PendingReview).filter(PendingReview.id == review_ids[1]).update(
            {"version": PendingReview.version + 5})
        other.commit()
        other.close()

    # Bump the version between the handler's read and its conditional update.
    from app.routers import review as review_router
    original = review_router._claim_is_live

    def racing_claim_check(rec, now):
        concurrent_writer()
        return original(rec, now)

    review_router._claim_is_live = racing_claim_check
    try:
        res = alice.patch(f"/api/v1/review/pending/{review_ids[1]}", json={"action": "reject"})
    finally:
        review_router._claim_is_live = original
    assert res.status_code == 409
    db.expire_all()
    assert db.query(PendingReview).filter(PendingReview.id == review_ids[1]).one().status == ReviewStatus.PENDING


def test_pending_list_includes_filename_and_claim(db, queued_doc):
    doc_id, _ = queued_doc
    alice, user = _nurse(db)
    alice.post(f"/api/v1/review/documents/{doc_id}/claim")
    items = alice.get("/api/v1/review/pending").json()["items"]
    mine = [i for i in items if i["document_id"] == doc_id]
    assert mine and all(i["document_filename"] == "claim.pdf" for i in mine)
    assert all(i["claimed_by"] == str(user.id) for i in mine)
