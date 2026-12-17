"""Self-contained policy-only retrieval and grounded answer generation."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass

from app.database import SessionLocal
from app.models.policy_rag_chunk import PolicyRAGChunk
from app.providers.rag import content_terms, get_llm_provider, get_vector_store, RetrievalScope

try:
    from app.config import settings
except ModuleNotFoundError:
    class _EnvironmentSettings:
        AI_PROVIDER = os.getenv("AI_PROVIDER", "ollama")
        OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "qwen3:4b")
        GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")
        OLLAMA_TIMEOUT = int(os.getenv("OLLAMA_TIMEOUT", "120"))
    settings = _EnvironmentSettings()


POLICY_NO_GROUNDED_ANSWER = "No grounded answer found in the hospital policy index."
# The extractive fallback quotes a sentence only if it contains more than this share of the
# question's content words: one shared word ("leave", "code") is not an answer.
EXTRACTIVE_MIN_COVERAGE = 0.5
_BULLET_RE = re.compile(r"^\s*(?:[-*+\u2022\u25e6\u25aa\u2023\u00b7]|\d+(?:\.\d+)+\.?|\d+[.)])\s+")
_THINK_RE = re.compile(r"<think>.*?</think>", re.DOTALL | re.IGNORECASE)


@dataclass(frozen=True)
class PolicyChunkMatch:
    chunk: PolicyRAGChunk
    similarity: float


@dataclass(frozen=True)
class PolicyAnswer:
    text: str
    # The passages the answer rests on; empty when no policy answers the question.
    matches: list[PolicyChunkMatch]

    @property
    def grounded(self) -> bool:
        return bool(self.matches)


def retrieve_relevant_policy_chunks(query: str, top_k: int = 5) -> list[PolicyChunkMatch]:
    """The policy passages most like the question, leaving out those too weak to be relevant."""
    from app.providers.rag import get_policy_embedding_provider
    embedder = get_policy_embedding_provider()
    query_vector = embedder.embed(query)
    if not query_vector or not any(query_vector):
        return []

    # Strict boundary: only the policy scope is ever searched here.
    chunks = get_vector_store().search(
        scope=RetrievalScope.POLICY,
        query_vector=query_vector,
        top_k=top_k,
        filters=None,
    )

    # The vector store returns generic RAGChunks; callers expect PolicyRAGChunk.
    matches = []
    for chunk in chunks:
        score = chunk.metadata.get("_score", 0.0)
        if score < embedder.min_similarity:
            continue
        doc = PolicyRAGChunk(
            source_document_id=chunk.metadata.get("source_document_id", "Unknown"),
            content=chunk.content,
            metadata_json=chunk.metadata,
        )
        matches.append(PolicyChunkMatch(chunk=doc, similarity=score))
    return matches


def _quote_is_open(text: str) -> bool:
    """True when the text opens a quotation it does not close ("'This is for reference only.")."""
    opened = len(re.findall(r"(?:^|[\s(\[:])[\'\"\u201c\u2018]", text))
    closed = len(re.findall(r"[\'\"\u201d\u2019](?=[\s,.;:)\]!?]|$)", text))
    return opened > closed


def _sentences(line: str):
    """Split a line into sentences, but never inside a quotation."""
    current = ""
    for piece in re.split(r"(?:(?<=[.!?])|(?<=[.!?][\'\"”’]))\s+", line):
        current = f"{current} {piece}" if current else piece
        if not _quote_is_open(current):
            if current.strip():
                yield current.strip()
            current = ""
    if current.strip():
        yield current.strip()


def _plain_sentences(content: str):
    """
    The sentences of a policy passage as a reader would quote them: headings, table rows
    and rules are skipped, and Markdown emphasis, escapes, bullets and clause numbers removed.
    """
    for raw in content.splitlines():
        line = raw.strip()
        if not line or line.startswith(("#", "|")) or re.fullmatch(r"[-*_=\s]{3,}", line):
            continue
        line = re.sub(r"(\*\*|__|`)", "", line.replace("\\", ""))
        line = _BULLET_RE.sub("", line).strip()
        yield from _sentences(line)


def _question_terms(query: str) -> set[str]:
    """The words a supporting sentence should share with the question. A bare number
    ("bay 4") says little about the topic, so numbers count only if nothing else does."""
    terms = set(content_terms(query))
    words = {term for term in terms if not term.isdigit()}
    return words or terms


def _extractive_answer(query: str, matches: list[PolicyChunkMatch]) -> PolicyAnswer:
    """Up to three policy sentences that cover most of the question, as a Markdown list."""
    query_terms = _question_terms(query)
    if not query_terms:
        return PolicyAnswer(POLICY_NO_GROUNDED_ANSWER, [])
    candidates = []
    for match in matches:
        for sentence in _plain_sentences(match.chunk.content):
            coverage = len(query_terms & set(content_terms(sentence))) / len(query_terms)
            if coverage > EXTRACTIVE_MIN_COVERAGE:
                candidates.append((coverage, match.similarity, sentence, match))
    candidates.sort(key=lambda item: (item[0], item[1]), reverse=True)

    selected, used, seen = [], [], set()
    for _, _, sentence, match in candidates:
        if sentence.lower() in seen:
            continue
        seen.add(sentence.lower())
        selected.append(sentence)
        if match not in used:
            used.append(match)
        if len(selected) == 3:
            break
    if not selected:
        return PolicyAnswer(POLICY_NO_GROUNDED_ANSWER, [])
    return PolicyAnswer("\n".join(f"- {sentence}" for sentence in selected), used)


def _as_markdown(text: str) -> str:
    """Model output as clean Markdown: reasoning dropped, '•' bullets made list items."""
    text = _THINK_RE.sub("", text).strip()
    return "\n".join(
        re.sub(r"^(\s*)[\u2022\u25e6\u25aa\u00b7]\s*", r"\1- ", line) for line in text.splitlines()
    ).strip()


def _call_policy_llm(query: str, context: str) -> str | None:
    """Use the configured LLM provider."""
    if os.getenv("POLICY_LLM_ENABLED", "1").lower() not in {"1", "true", "yes"}:
        return None

    prompt = (
        "Answer only from the supplied hospital policy excerpts. Give a concise, readable answer "
        "as 1-3 short Markdown bullet points starting with '- '. Paraphrase and synthesize the "
        "relevant policy; do not copy the excerpt verbatim and do not mention the retrieval "
        "process or source markers. If the excerpts do not answer the question, reply with "
        f"exactly this sentence and nothing else: {POLICY_NO_GROUNDED_ANSWER}"
        f"\nQuestion: {query}\nPolicy excerpts:\n{context}"
    )

    try:
        return get_llm_provider().generate(prompt)
    except Exception:
        return None


def answer_policy_question(query: str) -> PolicyAnswer:
    """Answer from the policy library, with the passages the answer rests on."""
    matches = retrieve_relevant_policy_chunks(query)
    if not matches:
        return PolicyAnswer(POLICY_NO_GROUNDED_ANSWER, [])

    context = "\n\n".join(
        "[Policy source: "
        f"{match.chunk.source_document_id}; "
        f"section: {(match.chunk.metadata_json or {}).get('section_heading', 'Unspecified section')}]\n"
        f"{match.chunk.content}"
        for match in matches
    )

    llm_answer = _as_markdown(_call_policy_llm(query, context) or "")
    if llm_answer:
        # The model read the passages and found no answer in them: say so, rather than
        # quoting sentences that only share a word with the question.
        if "no grounded answer" in llm_answer.lower():
            return PolicyAnswer(POLICY_NO_GROUNDED_ANSWER, [])
        return PolicyAnswer(llm_answer, matches)

    # No model available: quote the policy directly, if it covers the question.
    return _extractive_answer(query, matches)


def generate_policy_answer(query: str) -> str:
    return answer_policy_question(query).text
