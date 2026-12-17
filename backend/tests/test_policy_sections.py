"""Policies are indexed one section at a time, so answers cite the passage they came from."""
import shutil
from pathlib import Path

from app.services.policy_ingestion_service import split_sections
from app.services.policy_rag_service import _plain_sentences
from tests.test_policy_chatbot_reingestion import policy_runtime  # noqa: F401  (fixture)

POLICY = """# Patient Handoff

**Document ID:** SOP-1

## Table of Contents
1. Purpose
2. Timing

## Section 1: Purpose
Handoff keeps care safe.

# **2\\. Timing**

## **2.1 Start**
Handoff starts 15 minutes before the shift ends.

```
# not a heading inside code
```
"""


def _labels(sections):
    return [" > ".join((*s.path, s.heading)) for s in sections]


def test_splits_at_headings_with_their_trail_and_skips_contents_and_empty_chapters():
    sections = split_sections(POLICY, "Patient Handoff")
    assert _labels(sections) == [
        "Patient Handoff",                         # the opening text, under the title
        "Patient Handoff > Section 1: Purpose",
        "2. Timing > 2.1 Start",                   # '2. Timing' has no text: it is context only
    ]
    assert "# not a heading inside code" in sections[-1].content


def test_long_sections_are_split_at_paragraphs_under_the_same_heading():
    body = "\n\n".join(f"Rule {i}: " + "word " * 60 for i in range(12))
    sections = split_sections(f"## Visiting\n{body}", "Policy")
    assert len(sections) > 1
    assert {s.heading for s in sections} == {"Visiting"}
    assert all(len(s.content) <= 1600 for s in sections)


def test_a_file_without_headings_is_one_section_under_its_title():
    assert _labels(split_sections("Wash hands before and after contact.", "Hand hygiene")) == ["Hand hygiene"]


def test_answer_sentences_read_as_plain_text():
    content = "## Rules\n| a | b |\n---\n- **Always** check ID\\.\n1) Log it. Then sign."
    assert list(_plain_sentences(content)) == ["Always check ID.", "Log it.", "Then sign."]


def test_a_question_cites_the_section_that_answers_it(client, policy_runtime):  # noqa: F811
    source = Path(__file__).parents[1] / "data" / "policy_documents" / "SOP_Patient_Handoff_and_Shift_Change.md"
    shutil.copy(source, policy_runtime / source.name)
    assert client.post("/api/v1/policy-chat/reindex").json()["chunks_ingested"] > 5

    res = client.post("/api/v1/policy-chat", json={"question": "How many minutes before the scheduled shift end may handoff begin?"})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["citations"][0]["section"] == "Section 3: Handoff Timing"
    assert "15 minutes" in body["answer"]
    assert "**" not in body["answer"] and "#" not in body["answer"]


def test_library_flags_policies_indexed_the_old_way_until_rebuilt(client, policy_runtime):  # noqa: F811
    from app.providers.rag import get_vector_store
    from app.providers.rag.base import RAGChunk, RetrievalScope

    (policy_runtime / "handoff.md").write_text("# Handoff\n\n## Section 1\nUse SBAR.", encoding="utf-8")
    # What an older version stored: the whole file as one chunk, without an index version.
    get_vector_store().replace_scope(RetrievalScope.POLICY, [
        RAGChunk(content="# Handoff ...", embedding=[0.1] * 256, metadata={"source_document_id": "handoff.md", "section_heading": "# Handoff"}),
    ])
    assert client.get("/api/v1/policy-chat/documents").json()[0]["index_outdated"] is True

    client.post("/api/v1/policy-chat/reindex")
    doc = client.get("/api/v1/policy-chat/documents").json()[0]
    assert doc["index_outdated"] is False and doc["sections_indexed"] == 1
