"""HTTP endpoints for the isolated hospital-policy chatbot."""

from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, File, HTTPException, UploadFile, status, Depends
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.services.policy_ingestion_service import DEFAULT_POLICY_DOCUMENTS_DIR, ingest_policy_documents
from app.services.policy_rag_service import generate_policy_answer, retrieve_relevant_policy_chunks
from app.services import audit_service
from app.core.rbac import check_rbac
from app.core.security import User
from app.database import get_db

class PolicyChatRequest(BaseModel):
    question: str = Field(min_length=1)


class PolicyChatResponse(BaseModel):
    answer: str
    citations: list[dict] = Field(default_factory=list)


class PolicyUploadResponse(BaseModel):
    uploaded_documents: list[str]
    chunks_ingested: int


router = APIRouter(tags=["Hospital Policy Chatbot"])


from app.core.rate_limit import limiter
from fastapi import Request

@router.post("/api/v1/policy-chat", response_model=PolicyChatResponse)
@limiter.limit("20/minute")
def policy_chat(
    request: Request,
    payload: PolicyChatRequest,
    current_user: User = Depends(check_rbac),
    db: Session = Depends(get_db)
) -> PolicyChatResponse:
    matches = retrieve_relevant_policy_chunks(payload.question)
    answer_text = generate_policy_answer(payload.question)
    
    from app.services.policy_rag_service import POLICY_NO_GROUNDED_ANSWER
    has_answer = POLICY_NO_GROUNDED_ANSWER.lower() not in answer_text.lower()
    
    audit_service.write_entry(
        db=db,
        actor_user_id=current_user.id,
        action_type="policy_rag_query",
        target_entity="policy_index",
        patient_id=None,
        rationale=f"Asked: '{payload.question}'. Grounded answer found: {has_answer}"
    )

    return PolicyChatResponse(
        answer=answer_text,
        citations=[
            {
                "document_id": match.chunk.source_document_id,
                "section_heading": (match.chunk.metadata_json or {}).get("section_heading"),
                "section": (match.chunk.metadata_json or {}).get("section_heading"),
                "source_url": (
                    "/api/v1/policy-chat/source/"
                    + quote(match.chunk.source_document_id, safe="")
                ),
            }
            for match in matches
        ],
    )


@router.get("/api/v1/policy-chat/source/{filename}", include_in_schema=False)
def get_policy_source(filename: str, current_user: User = Depends(check_rbac), db: Session = Depends(get_db)) -> FileResponse:
    """Serve only an ingested policy file as the citation target."""
    documents_dir = Path(DEFAULT_POLICY_DOCUMENTS_DIR).resolve()
    source_path = (documents_dir / Path(filename).name).resolve()
    if source_path.parent != documents_dir or source_path.suffix.lower() not in {".md", ".txt"}:
        raise HTTPException(status_code=404, detail="Policy source not found.")
    if not source_path.is_file():
        raise HTTPException(status_code=404, detail="Policy source not found.")
    audit_service.write_entry(
        db=db,
        actor_user_id=current_user.id,
        action_type="policy_source_viewed",
        target_entity=f"policy_document:{filename}",
        patient_id=None,
        rationale=f"Viewed policy document source: {filename}"
    )

    return FileResponse(
        source_path,
        media_type="text/plain; charset=utf-8",
        content_disposition_type="inline",
    )


@router.post(
    "/api/v1/policy-chat/upload",
    response_model=PolicyUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_policy_documents(
    files: list[UploadFile] = File(..., description="Markdown or text policy documents"),
    current_user: User = Depends(check_rbac),
    db: Session = Depends(get_db),
) -> PolicyUploadResponse:
    """Store policy files in the policy-only directory and rebuild its index."""
    if not files:
        raise HTTPException(status_code=400, detail="At least one policy document is required.")

    uploaded_documents: list[str] = []
    documents_dir = Path(DEFAULT_POLICY_DOCUMENTS_DIR)
    documents_dir.mkdir(parents=True, exist_ok=True)
    for uploaded_file in files:
        filename = Path(uploaded_file.filename or "").name
        if not filename or Path(filename).suffix.lower() not in {".md", ".txt"}:
            raise HTTPException(
                status_code=400,
                detail=f"Unsupported policy file '{uploaded_file.filename}'. Upload .md or .txt files.",
            )
        content = await uploaded_file.read()
        if not content.strip():
            raise HTTPException(status_code=400, detail=f"Policy file '{filename}' is empty.")
        try:
            text = content.decode("utf-8")
        except UnicodeDecodeError as error:
            raise HTTPException(status_code=400, detail=f"Policy file '{filename}' must be UTF-8 text.") from error
        (documents_dir / filename).write_text(text, encoding="utf-8")
        uploaded_documents.append(filename)

    chunks_ingested = ingest_policy_documents(documents_dir)
    
    for filename in uploaded_documents:
        audit_service.write_entry(
            db=db,
            actor_user_id=current_user.id,
            action_type="policy_document_ingested",
            target_entity=f"policy_document:{filename}",
            patient_id=None,
            rationale=f"Policy document '{filename}' was uploaded and ingested."
        )

    return PolicyUploadResponse(
        uploaded_documents=uploaded_documents,
        chunks_ingested=chunks_ingested,
    )


class PolicyDocumentOut(BaseModel):
    filename: str
    title: str
    size_bytes: int
    modified_at: str
    sections_indexed: int


_GENERIC_HEADINGS = {"table of contents", "contents", "index"}


def _plain_heading(line: str) -> str:
    """A heading or bold line without its Markdown marks: '# **1\\. Scope**' -> '1. Scope'."""
    text = line.lstrip("#").strip().replace("\\", "")
    return text.strip("*_ ").strip()


def _policy_title(path: Path) -> str:
    """
    The policy's title: its first top-level heading, or a bold opening line. Contents
    headings are skipped, an all-capitals letterhead gives way to the heading right
    below it, and all-capitals titles are put in title case. Else the file name in words.
    """
    try:
        lines = [line.strip() for line in path.read_text(encoding="utf-8").splitlines()[:40]]
    except (OSError, UnicodeDecodeError):
        lines = []
    for i, line in enumerate(lines):
        is_h1 = line.startswith("# ")
        is_bold_opening = line.startswith("**") and line.endswith("**") and len(line) > 4
        if not (is_h1 or is_bold_opening):
            continue
        title = _plain_heading(line)
        if not title or title.lower() in _GENERIC_HEADINGS:
            continue
        below = lines[i + 1] if i + 1 < len(lines) else ""
        if is_h1 and title.isupper() and below.startswith("# "):
            continue  # a letterhead such as "# DEMO HOSPITAL" above the real title
        return title.title() if title.isupper() else title
    return path.stem.replace("_", " ").replace("-", " ")


@router.get("/api/v1/policy-chat/documents", response_model=list[PolicyDocumentOut])
def list_policy_documents(current_user: User = Depends(check_rbac), db: Session = Depends(get_db)) -> list[PolicyDocumentOut]:
    """The policy library: every policy file and how many of its sections are searchable."""
    from datetime import datetime, timezone
    from app.providers.rag import get_vector_store
    from app.providers.rag.base import RetrievalScope
    documents_dir = Path(DEFAULT_POLICY_DOCUMENTS_DIR)
    counts = get_vector_store().count_by_metadata(RetrievalScope.POLICY, "source_document_id")
    out = []
    if documents_dir.is_dir():
        for path in sorted(documents_dir.iterdir()):
            if not path.is_file() or path.suffix.lower() not in {".md", ".txt"}:
                continue
            stat = path.stat()
            out.append(PolicyDocumentOut(
                filename=path.name,
                title=_policy_title(path),
                size_bytes=stat.st_size,
                modified_at=datetime.fromtimestamp(stat.st_mtime, tz=timezone.utc).isoformat(),
                sections_indexed=int(counts.get(path.name, 0)),
            ))
    return out


@router.post("/api/v1/policy-chat/reindex", response_model=PolicyUploadResponse)
def reindex_policy_documents(current_user: User = Depends(check_rbac), db: Session = Depends(get_db)) -> PolicyUploadResponse:
    """Rebuild the policy search index from the files in the library."""
    chunks = ingest_policy_documents(Path(DEFAULT_POLICY_DOCUMENTS_DIR))
    audit_service.write_entry(
        db=db,
        actor_user_id=current_user.id,
        action_type="policy_index_rebuilt",
        target_entity="policy_index",
        patient_id=None,
        rationale=f"Rebuilt the policy index: {chunks} sections",
    )
    return PolicyUploadResponse(uploaded_documents=[], chunks_ingested=chunks)
