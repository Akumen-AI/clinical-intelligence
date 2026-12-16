import io
import os
import logging
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status, BackgroundTasks, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from pydantic import BaseModel, Field
from PIL import Image

from app.database import get_db
from app.models.document import Document
from app.models.extracted_field import ExtractedField
from app.models.pending_review import PendingReview, ReviewStatus
from app.schemas.review import (
    PendingReviewContextResponse,
    PendingReviewListResponse,
    PendingReviewResponse,
    ReviewActionRequest,
    ThresholdConfigRequest,
    ThresholdConfigResponse,
)
from app.services import canonical_record_service, audit_service
from app.services.confidence_router import (
    get_confidence_threshold_info,
    set_confidence_threshold,
)
from app.core.authorization import AuthorizationService, ResourceType, Operation
from fastapi import HTTPException
from app.models.user import UserRole
from sqlalchemy import or_

logger = logging.getLogger("app.routers.review")

router = APIRouter(
    prefix="/review",
    tags=["Confidence Routing & Pending Review (Epic 2.5 FR-10)"],
)

class ClaimResponse(BaseModel):
    document_id: str
    claimed: int
    expires_at: str


class ReleaseResponse(BaseModel):
    document_id: str
    released: int


# ── helpers ────────────────────────────────────────────────────────────────────

# A reviewer's claim on a document's pending items lapses after this long, so an abandoned
# browser tab never blocks the queue permanently.
CLAIM_TTL = timedelta(minutes=15)


def _as_aware(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is not None and dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


def _claim_is_live(rec: PendingReview, now: datetime) -> bool:
    claimed_at = _as_aware(rec.claimed_at)
    return bool(rec.claimed_by) and claimed_at is not None and claimed_at > now - CLAIM_TTL


def _filenames_for(db: Session, document_ids) -> dict:
    ids = list({d for d in document_ids if d})
    if not ids:
        return {}
    rows = db.query(Document.document_id, Document.filename).filter(Document.document_id.in_(ids)).all()
    return {doc_id: filename for doc_id, filename in rows}


def _upload_base_dir() -> str:
    """Return the absolute path to the uploads directory."""
    from app.services.upload_service import ensure_upload_directory_exists
    return ensure_upload_directory_exists()


def _resolve_doc_path(raw_uri: str) -> str:
    """Convert a raw_uri to an absolute filesystem path using StorageProvider."""
    from app.services import upload_service
    filename = os.path.basename(raw_uri)
    path = upload_service.storage_provider.get_path(filename)
    if not path:
        raise FileNotFoundError(f"Document file not found: {filename}")
    return path


def _render_document_image(raw_uri: str, filetype: str) -> Image.Image:
    """
    Return a PIL Image for the document.
    PDFs are converted from page 1; images are opened directly.
    """
    abs_path = _resolve_doc_path(raw_uri)

    if not os.path.exists(abs_path):
        raise FileNotFoundError(f"Document file not found at: {abs_path}")

    ft = (filetype or "").lower().strip(".")
    if ft == "pdf":
        try:
            import pymupdf as fitz
            pdf_doc = fitz.open(abs_path)
            if pdf_doc.page_count == 0:
                raise ValueError("PDF produced no pages")
            page = pdf_doc.load_page(0)
            pix = page.get_pixmap(dpi=150)
            img = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
            return img
        except Exception as e:
            logger.warning(f"PyMuPDF failed ({e}); falling back to blank image")
            img = Image.new("RGB", (800, 1100), color=(240, 240, 240))
            return img
    else:
        return Image.open(abs_path).convert("RGB")


def _crop_region(img: Image.Image, bbox: Optional[dict], padding: float = 0.02) -> Image.Image:
    """
    Crop the image to the bounding box region with padding.
    bbox keys: x, y, width, height — all normalised 0-1 floats.
    If bbox is None or invalid, returns the full image.
    """
    if not bbox:
        return img

    try:
        w, h = img.size
        x = float(bbox.get("x", 0))
        y = float(bbox.get("y", 0))
        bw = float(bbox.get("width", 1))
        bh = float(bbox.get("height", 1))

        # Apply padding
        x1 = max(0.0, x - padding)
        y1 = max(0.0, y - padding)
        x2 = min(1.0, x + bw + padding)
        y2 = min(1.0, y + bh + padding)

        left = int(x1 * w)
        top = int(y1 * h)
        right = int(x2 * w)
        bottom = int(y2 * h)

        cropped = img.crop((left, top, right, bottom))
        return cropped if cropped.size[0] > 0 and cropped.size[1] > 0 else img
    except Exception:
        return img


# ── endpoints ──────────────────────────────────────────────────────────────────

@router.get(
    "/pending",
    response_model=PendingReviewListResponse,
    status_code=status.HTTP_200_OK,
    summary="Get paginated list of pending review fields",
)
def get_pending_reviews(
    http_request: Request,
    document_id: Optional[str] = Query(
        default=None,
        description="Optional filter by document ID",
    ),
    page: int = Query(default=1, ge=1, description="Page number (1-indexed)"),
    page_size: int = Query(default=10, ge=1, le=100, description="Items per page"),
    db: Session = Depends(get_db),
):
    """
    GET /api/v1/review/pending

    Returns a paginated list of fields queued for human verification (status=PENDING only).
    APPROVED and REJECTED records are filtered out by default.
    """
    query = db.query(PendingReview).filter(PendingReview.status == ReviewStatus.PENDING)

    if document_id:
        query = query.filter(PendingReview.document_id == document_id)
        
    current_user = http_request.state.user
    user_role = getattr(current_user, "role", None)

    if user_role in (UserRole.DOCTOR, UserRole.NURSE, "doctor", "nurse"):
        access_list = getattr(current_user, "patient_access", []) or []
        query = query.join(Document, PendingReview.document_id == Document.document_id).filter(
            or_(Document.patient_id.in_(access_list), Document.patient_id == None)
        )
    elif user_role in (UserRole.DEPARTMENT_HEAD, "department_head"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Department Head is not authorized to review patient records.")

    total = query.count()
    offset = (page - 1) * page_size
    records = (
        query.order_by(PendingReview.created_at.asc())
        .offset(offset)
        .limit(page_size)
        .all()
    )

    filenames = _filenames_for(db, [rec.document_id for rec in records])
    items = []
    for rec in records:
        item = PendingReviewResponse.model_validate(rec)
        item.document_filename = filenames.get(rec.document_id)
        items.append(item)
    return PendingReviewListResponse(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
    )


@router.get(
    "/pending/{review_id}/context",
    response_model=PendingReviewContextResponse,
    status_code=status.HTTP_200_OK,
    summary="Get enriched review item with document and bounding box context",
)
def get_review_context(
    review_id: str,
    http_request: Request,
    db: Session = Depends(get_db),
):
    """
    GET /api/v1/review/pending/{review_id}/context

    Returns the pending review record joined with document metadata and the
    bounding box from the corresponding ExtractedField row (if any).
    Used by the side-by-side review UI to avoid multiple round-trips.
    """
    review_rec = (
        db.query(PendingReview)
        .filter(PendingReview.id == review_id)
        .first()
    )
    if not review_rec:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Pending review record '{review_id}' not found.",
        )

    # Fetch associated document
    doc = db.query(Document).filter(Document.document_id == review_rec.document_id).first()
    
    try:
        if doc:
            AuthorizationService.assert_can_access_document(db, http_request.state.user, doc.document_id, Operation.READ)
    except HTTPException as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))

    # Fetch bounding box from ExtractedField (most recent match)
    extracted = (
        db.query(ExtractedField)
        .filter(
            ExtractedField.document_id == review_rec.document_id,
            ExtractedField.field_name == review_rec.field_name,
        )
        .order_by(ExtractedField.created_at.desc())
        .first()
    )

    # Count sibling pending items in the same document
    sibling_count = (
        db.query(PendingReview)
        .filter(
            PendingReview.document_id == review_rec.document_id,
            PendingReview.status == ReviewStatus.PENDING,
        )
        .count()
    )

    return PendingReviewContextResponse(
        id=review_rec.id,
        document_id=review_rec.document_id,
        field_name=review_rec.field_name,
        extracted_value=review_rec.extracted_value,
        confidence_score=review_rec.confidence_score,
        status=review_rec.status,
        reviewer_id=review_rec.reviewer_id,
        reviewed_at=review_rec.reviewed_at,
        created_at=review_rec.created_at,
        document_filename=doc.filename if doc else None,
        document_filetype=doc.filetype if doc else None,
        raw_uri=doc.raw_uri if doc else None,
        bounding_box=extracted.bounding_box if extracted else None,
        total_pending_in_document=sibling_count,
    )


@router.get(
    "/pending/{review_id}/image",
    status_code=status.HTTP_200_OK,
    summary="Get document image region for a pending review field",
    responses={200: {"content": {"image/jpeg": {}}}},
)
def get_review_image(
    review_id: str,
    http_request: Request,
    full_page: bool = Query(
        default=False,
        description="If true, return the full document page instead of the cropped region",
    ),
    db: Session = Depends(get_db),
):
    """
    GET /api/v1/review/pending/{review_id}/image

    Returns a JPEG image of the document region corresponding to the field under review.
    - If the ExtractedField has a bounding_box, returns a padded crop of that region.
    - Otherwise returns the full document page.
    PDFs are rendered to PNG via pdf2image (page 1).
    """
    review_rec = (
        db.query(PendingReview)
        .filter(PendingReview.id == review_id)
        .first()
    )
    if not review_rec:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Pending review record '{review_id}' not found.",
        )

    doc = db.query(Document).filter(Document.document_id == review_rec.document_id).first()
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Document '{review_rec.document_id}' not found.",
        )
        
    try:
        AuthorizationService.assert_can_access_document(db, http_request.state.user, doc.document_id, Operation.READ)
    except HTTPException as e:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))

    # Get bounding box
    bbox = None
    if not full_page:
        extracted = (
            db.query(ExtractedField)
            .filter(
                ExtractedField.document_id == review_rec.document_id,
                ExtractedField.field_name == review_rec.field_name,
            )
            .order_by(ExtractedField.created_at.desc())
            .first()
        )
        bbox = extracted.bounding_box if extracted else None

    try:
        img = _render_document_image(doc.raw_uri, doc.filetype)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    except Exception as exc:
        logger.error(f"[ReviewImage] Failed to render document image: {exc}")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to render document image: {exc}",
        )

    result_img = _crop_region(img, bbox) if (bbox and not full_page) else img

    # Convert to JPEG bytes
    buf = io.BytesIO()
    result_img.save(buf, format="JPEG", quality=88, optimize=True)
    buf.seek(0)

    headers = {
        "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
        "Pragma": "no-cache",
        "Expires": "0",
    }
    return StreamingResponse(buf, media_type="image/jpeg", headers=headers)


@router.patch(
    "/pending/{review_id}",
    response_model=PendingReviewResponse,
    status_code=status.HTTP_200_OK,
    summary="Approve, edit-and-approve, or reject a pending field review",
)
def review_pending_field(
    review_id: str,
    payload: ReviewActionRequest,
    background_tasks: BackgroundTasks,
    http_request: Request,
    db: Session = Depends(get_db),
):
    """
    PATCH /api/v1/review/pending/{review_id}

    Updates status of a pending review item to APPROVED or REJECTED.
    On approve, automatically writes the field to the canonical patient record.
    If `corrected_value` is provided alongside action=approve, that value is
    written to the canonical record instead of the originally extracted value.
    """
    review_rec = (
        db.query(PendingReview)
        .filter(PendingReview.id == review_id)
        .first()
    )
    if not review_rec:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Pending review record with ID '{review_id}' not found.",
        )
        
    if review_rec.status != ReviewStatus.PENDING:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only PENDING reviews can be modified.",
        )
        
    doc = db.query(Document).filter(Document.document_id == review_rec.document_id).first()
    if doc:
        try:
            AuthorizationService.assert_can_access_document(db, http_request.state.user, doc.document_id, Operation.WRITE)
        except HTTPException as e:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(e))

    # Concurrency gate. (1) Respect another reviewer's live claim. (2) Optimistic lock: the
    # conditional UPDATE only matches if nobody changed the row since we read it, so of two
    # simultaneous decisions exactly one wins and the other gets 409.
    me = str(http_request.state.user.id)
    now = datetime.now(timezone.utc)
    if _claim_is_live(review_rec, now) and review_rec.claimed_by != me:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This item is being reviewed by another user. Refresh the queue.",
        )
    won = (
        db.query(PendingReview)
        .filter(
            PendingReview.id == review_id,
            PendingReview.status == ReviewStatus.PENDING,
            PendingReview.version == review_rec.version,
        )
        .update(
            {"version": review_rec.version + 1, "claimed_by": me, "claimed_at": now},
            synchronize_session=False,
        )
    )
    if won != 1:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This item was just updated by another reviewer. Refresh the queue.",
        )

    if payload.action == "approve":
        review_rec.status = ReviewStatus.APPROVED
        
        if review_rec.field_name == "patient_assignment":
            if not payload.corrected_value:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="patient_id must be provided as corrected_value to approve patient_assignment."
                )
            AuthorizationService.assert_can_access_patient(http_request.state.user, payload.corrected_value, Operation.WRITE)
            if doc:
                doc.patient_id = payload.corrected_value
                from app.models.document import DocumentStatus
                if doc.status == DocumentStatus.UNLINKED.value:
                    doc.status = DocumentStatus.EXTRACTED.value
                db.commit()
                canonical_record_service.migrate_generic_records_to_normalized(
                    document_id=doc.document_id,
                    patient_id=doc.patient_id,
                    db=db
                )
                audit_service.write_entry(
                    db=db,
                    actor_user_id=http_request.state.user.id,
                    action_type="document_linked_to_patient",
                    target_entity=f"document:{doc.document_id}",
                    patient_id=doc.patient_id,
                    rationale="Document linked to patient via review correction",
                    outcome="success",
                    context={"patient_id": doc.patient_id}
                )
        else:
            # Use corrected value when reviewer edited, otherwise fall back to extracted
            value_to_write = (
                payload.corrected_value
                if payload.corrected_value is not None
                else review_rec.extracted_value
            )
            canonical_record_service.upsert_field(
                document_id=review_rec.document_id,
                field_name=review_rec.field_name,
                value=value_to_write,
                confidence=review_rec.confidence_score,
                db=db,
                human_verified=True,
                actor_user_id=http_request.state.user.id,
            )
    elif payload.action == "reject":
        review_rec.status = ReviewStatus.REJECTED

    review_rec.reviewer_id = str(http_request.state.user.id)

    review_rec.reviewed_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(review_rec)

    if doc and doc.needs_manual_review:
        remaining = db.query(PendingReview).filter(
            PendingReview.document_id == doc.document_id,
            PendingReview.status == ReviewStatus.PENDING
        ).count()
        if remaining == 0:
            doc.needs_manual_review = False
            db.commit()
            db.refresh(doc)

    audit_service.write_entry(
        db=db,
        actor_user_id=http_request.state.user.id,
        action_type=f"review_{payload.action}",
        target_entity=f"pending_review:{review_rec.id}",
        patient_id=doc.patient_id if doc else None,
        rationale=f"Reviewer {payload.action}ed field '{review_rec.field_name}'"
        + (f": {payload.reason}" if payload.reason else ""),
        outcome="success",
        context={"field_name": review_rec.field_name, "corrected_value": payload.corrected_value, "reason": payload.reason}
    )

    if doc and doc.patient_id:
        from app.tasks.rag_tasks import index_document_task
        from app.tasks.dispatch import enqueue
        enqueue(
            index_document_task,
            doc.document_id,
            getattr(http_request.state, "correlation_id", None),
            str(http_request.state.user.id),
            background_tasks=background_tasks,
        )

    return PendingReviewResponse.model_validate(review_rec)


@router.post(
    "/documents/{document_id}/claim",
    status_code=status.HTTP_200_OK,
    response_model=ClaimResponse,
    summary="Claim all pending review items of a document for the current reviewer",
)
def claim_document_reviews(document_id: str, http_request: Request, db: Session = Depends(get_db)):
    """
    POST /api/v1/review/documents/{document_id}/claim

    Atomically claims every PENDING item of the document. Fails with 409 if any item is
    held by another reviewer whose claim has not expired (CLAIM_TTL). Re-claiming your own
    items refreshes the claim.
    """
    AuthorizationService.assert_can_access_document(db, http_request.state.user, document_id, Operation.WRITE)
    me = str(http_request.state.user.id)
    now = datetime.now(timezone.utc)
    expiry = now - CLAIM_TTL

    pending = db.query(PendingReview).filter(
        PendingReview.document_id == document_id,
        PendingReview.status == ReviewStatus.PENDING,
    )
    if pending.count() == 0:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No pending review items for this document.")

    claimable = or_(
        PendingReview.claimed_by.is_(None),
        PendingReview.claimed_by == me,
        PendingReview.claimed_at.is_(None),
        PendingReview.claimed_at < expiry,
    )
    blocked = pending.filter(~claimable).first()
    if blocked is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This document is already being reviewed by another user.",
        )

    claimed = pending.filter(claimable).update(
        {"claimed_by": me, "claimed_at": now, "version": PendingReview.version + 1},
        synchronize_session=False,
    )
    db.commit()
    audit_service.write_entry(
        db=db,
        actor_user_id=http_request.state.user.id,
        action_type="review_claimed",
        target_entity=f"document:{document_id}",
        rationale=f"Claimed {claimed} pending review item(s)",
        outcome="success",
    )
    return {"document_id": document_id, "claimed": claimed, "expires_at": (now + CLAIM_TTL).isoformat()}


class ApproveAllRequest(BaseModel):
    min_confidence: float = Field(0.7, ge=0.5, le=1.0, description="Approve items at or above this confidence")


@router.post(
    "/documents/{document_id}/approve-all",
    status_code=status.HTTP_200_OK,
    summary="Approve every pending item of a claimed document at or above a confidence level",
)
def approve_all_document_reviews(
    document_id: str,
    payload: ApproveAllRequest,
    background_tasks: BackgroundTasks,
    http_request: Request,
    db: Session = Depends(get_db),
):
    """
    POST /api/v1/review/documents/{document_id}/approve-all

    Bulk "accept as extracted" for the reviewer who holds the document's claim. Each item
    goes through the normal per-item decision (authorization, optimistic lock, canonical
    write, audit entry). Patient assignment is never bulk-approved. Items that cannot be
    approved are reported in ``skipped`` with the reason.
    """
    AuthorizationService.assert_can_access_document(db, http_request.state.user, document_id, Operation.WRITE)
    me = str(http_request.state.user.id)
    now = datetime.now(timezone.utc)
    pending = db.query(PendingReview).filter(
        PendingReview.document_id == document_id, PendingReview.status == ReviewStatus.PENDING
    ).all()
    if not pending:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No pending review items for this document.")
    if not all(_claim_is_live(rec, now) and rec.claimed_by == me for rec in pending):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT,
                            detail="Claim the document before bulk-approving its items.")

    approved, skipped = [], []
    for rec in pending:
        if rec.field_name == "patient_assignment":
            skipped.append({"id": rec.id, "field_name": rec.field_name, "reason": "patient assignment needs an explicit decision"})
            continue
        if rec.confidence_score < payload.min_confidence:
            skipped.append({"id": rec.id, "field_name": rec.field_name, "reason": "below the chosen confidence"})
            continue
        try:
            review_pending_field(rec.id, ReviewActionRequest(action="approve"), background_tasks, http_request, db)
            approved.append({"id": rec.id, "field_name": rec.field_name})
        except HTTPException as exc:
            db.rollback()
            skipped.append({"id": rec.id, "field_name": rec.field_name, "reason": str(exc.detail)})
    return {"document_id": document_id, "approved": approved, "skipped": skipped}


@router.delete(
    "/documents/{document_id}/claim",
    status_code=status.HTTP_200_OK,
    response_model=ReleaseResponse,
    summary="Release the current reviewer's claim on a document",
)
def release_document_reviews(document_id: str, http_request: Request, db: Session = Depends(get_db)):
    AuthorizationService.assert_can_access_document(db, http_request.state.user, document_id, Operation.WRITE)
    me = str(http_request.state.user.id)
    released = (
        db.query(PendingReview)
        .filter(
            PendingReview.document_id == document_id,
            PendingReview.status == ReviewStatus.PENDING,
            PendingReview.claimed_by == me,
        )
        .update({"claimed_by": None, "claimed_at": None}, synchronize_session=False)
    )
    db.commit()
    return {"document_id": document_id, "released": released}


@router.get(
    "/config/threshold",
    response_model=ThresholdConfigResponse,
    status_code=status.HTTP_200_OK,
    summary="Get active confidence routing threshold",
)
def get_threshold_config(request: Request, db: Session = Depends(get_db)):
    """
    GET /api/v1/review/config/threshold

    Returns current confidence routing threshold value and its source (env or db).
    """
    # Readable by every role RBAC_MATRIX admits to GET /review (the threshold is not sensitive).
    val, source = get_confidence_threshold_info(db)
    return ThresholdConfigResponse(threshold=val, source=source)


@router.put(
    "/config/threshold",
    response_model=ThresholdConfigResponse,
    status_code=status.HTTP_200_OK,
    summary="Update confidence routing threshold",
)
def update_threshold_config(
    payload: ThresholdConfigRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """
    PUT /api/v1/review/config/threshold

    Updates the confidence threshold (must be 0.0 < threshold <= 1.0) and persists to DB.
    """
    AuthorizationService.assert_can_access_system_config(request.state.user, Operation.WRITE)
    try:
        val, source = set_confidence_threshold(payload.threshold, db=db)
        return ThresholdConfigResponse(threshold=val, source=source)
    except ValueError as val_err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(val_err),
        )
