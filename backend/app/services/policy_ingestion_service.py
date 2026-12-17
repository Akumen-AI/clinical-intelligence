"""CLI ingestion for markdown/text hospital policy documents only."""

from __future__ import annotations

import structlog
logger = structlog.get_logger(__name__)

import argparse
import json
import re
from pathlib import Path
from dataclasses import dataclass

from app.database import Base, SessionLocal, engine
from app.providers.rag import get_policy_embedding_provider, get_vector_store, RetrievalScope, RAGChunk


DEFAULT_POLICY_DOCUMENTS_DIR = (
    Path(__file__).resolve().parents[2] / "data" / "policy_documents"
)
GENERIC_HEADINGS = {"table of contents", "contents", "index"}
_HEADING_RE = re.compile(r"^(#{1,6})\s+(.*?)\s*#*\s*$")
_FENCE_RE = re.compile(r"^\s*(```|~~~)")
# A section is split into parts above this size, at paragraph breaks, so one passage
# answers one question instead of a whole chapter.
MAX_SECTION_CHARS = 1600
# Bumped when the way policies are split or embedded changes; older chunks are reported
# as out of date. 3: content-word embeddings (case, punctuation and stop words ignored).
POLICY_INDEX_VERSION = 3
TARGET_PART_CHARS = 1200


def clean_heading(text: str) -> str:
    """A Markdown heading or bold line as a reader sees it: '# **1\\. Scope:**' -> '1. Scope'."""
    text = text.strip().lstrip("#").replace("\\", "")
    text = re.sub(r"(\*\*|__|\*|`)", "", text)
    return re.sub(r"\s+", " ", text).strip().rstrip(":").strip()


def policy_title(path: Path) -> str:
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
        title = clean_heading(line)
        if not title or title.lower() in GENERIC_HEADINGS:
            continue
        below = lines[i + 1] if i + 1 < len(lines) else ""
        if is_h1 and title.isupper() and below.startswith("# "):
            continue  # a letterhead such as "# DEMO HOSPITAL" above the real title
        return title.title() if title.isupper() else title
    return path.stem.replace("_", " ").replace("-", " ")


@dataclass(frozen=True)
class PolicySection:
    heading: str          # the section's own heading, as shown in the document
    path: tuple[str, ...]  # enclosing headings, outermost first
    content: str          # the section's Markdown, heading line included


def _body_without_heading(lines: list[str]) -> str:
    body = lines[1:] if lines and _HEADING_RE.match(lines[0]) else lines
    return "\n".join(body).strip()


def _parts(lines: list[str]) -> list[str]:
    """Split one section into parts of about TARGET_PART_CHARS at blank lines."""
    text = "\n".join(lines).strip()
    if len(text) <= MAX_SECTION_CHARS:
        return [text]
    paragraphs = [p for p in re.split(r"\n\s*\n", text) if p.strip()]
    parts, current = [], ""
    for para in paragraphs:
        if current and len(current) + len(para) > TARGET_PART_CHARS:
            parts.append(current)
            current = para
        else:
            current = f"{current}\n\n{para}" if current else para
    if current:
        parts.append(current)
    return parts


def split_sections(text: str, title: str) -> list[PolicySection]:
    """
    Split a Markdown policy at its headings (levels 1-3), so each searchable passage is one
    section. Headings with no text of their own (a chapter title right before its first
    sub-section) become context for the sections below them. Contents pages are skipped,
    text before the first heading is filed under the policy's title, and long sections are
    split at paragraph breaks. A file with no headings is split by size under its title.
    """
    sections: list[PolicySection] = []
    stack: list[tuple[int, str]] = []
    heading, path, lines = title, (), []
    in_fence = False

    def flush():
        # Skip contents pages and headings with no words of their own (a chapter title before its first sub-section).
        if heading.lower() in GENERIC_HEADINGS or not re.search(r"\w", _body_without_heading(lines)):
            return
        for part in _parts(lines):
            sections.append(PolicySection(heading=heading, path=path, content=part))

    for line in text.splitlines():
        if _FENCE_RE.match(line):
            in_fence = not in_fence
        match = None if in_fence else _HEADING_RE.match(line)
        if match and len(match.group(1)) <= 3 and clean_heading(match.group(2)):
            flush()
            level, name = len(match.group(1)), clean_heading(match.group(2))
            while stack and stack[-1][0] >= level:
                stack.pop()
            path = tuple(h for _, h in stack)
            stack.append((level, name))
            heading, lines = name, [line]
        else:
            lines.append(line)
    flush()
    return sections


def _search_text(title: str, section: PolicySection) -> str:
    """What is embedded: the policy title and heading trail give a short passage its context."""
    trail = " > ".join((title, *section.path, section.heading))
    return f"{trail}\n{section.content}"


def ingest_policy_documents(
    documents_dir: Path | str = DEFAULT_POLICY_DOCUMENTS_DIR,
) -> int:
    """Replace the policy index with chunks from local .md/.txt policy files."""
    documents_path = Path(documents_dir)
    documents_path.mkdir(parents=True, exist_ok=True)

    files = sorted(
        path for path in documents_path.iterdir()
        if path.is_file() and path.suffix.lower() in {".md", ".txt"}
    )
    count = 0
    
    vector_store = get_vector_store()
    embedder = get_policy_embedding_provider()
    
    try:
        # Full rebuild: the policy scope is replaced atomically at the end.
        chunks_to_add = []
        for path in files:
            text = path.read_text(encoding="utf-8")
            title = policy_title(path)
            for chunk_index, section in enumerate(split_sections(text, title)):
                embedding = embedder.embed(_search_text(title, section))
                if embedding:
                    chunks_to_add.append(RAGChunk(
                        content=section.content,
                        embedding=embedding,
                        metadata={
                            "source_document_id": path.name,
                            "section_heading": section.heading,
                            "section_path": " > ".join((*section.path, section.heading)),
                            "chunk_index": chunk_index,
                            "index_version": POLICY_INDEX_VERSION,
                        }
                    ))
                    count += 1
                    
        vector_store.replace_scope(RetrievalScope.POLICY, chunks_to_add)


        return count
    except Exception as e:
        logger.info(f"Error during ingestion: {e}")
        raise


def main() -> None:
    parser = argparse.ArgumentParser(description="Rebuild the hospital policy RAG index")
    parser.add_argument("--documents-dir", type=Path, default=DEFAULT_POLICY_DOCUMENTS_DIR)
    args = parser.parse_args()
    logger.info(json.dumps({"chunks_ingested": ingest_policy_documents(args.documents_dir)}))


if __name__ == "__main__":
    main()
