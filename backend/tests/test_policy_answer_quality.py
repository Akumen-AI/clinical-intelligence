"""Policy answers come from the passage that answers the question, or not at all.

Regression: "How much notice do I need for annual leave?" was answered with sentences
about chatbot log retention (matched on words like "do", "I" and "for"), shown as
"• •" bullets run together in one paragraph, and cited as if grounded.
"""
import shutil
from pathlib import Path

import pytest

from app.providers.rag import LexicalEmbeddingProvider, content_terms
from app.services import policy_rag_service
from app.services.policy_rag_service import POLICY_NO_GROUNDED_ANSWER, _plain_sentences
from tests.test_policy_chatbot_reingestion import policy_runtime  # noqa: F401  (fixture)

LIBRARY = Path(__file__).parents[1] / "data" / "policy_documents"


@pytest.fixture
def library(client, policy_runtime):  # noqa: F811
    """The checked-in policy library, indexed the way the app indexes it."""
    for source in LIBRARY.glob("*.md"):
        shutil.copy(source, policy_runtime / source.name)
    assert client.post("/api/v1/policy-chat/reindex").json()["chunks_ingested"] > 50
    return policy_runtime


def _ask(client, question):
    res = client.post("/api/v1/policy-chat", json={"question": question})
    assert res.status_code == 200, res.text
    return res.json()


# --- What is searched ---------------------------------------------------------------

def test_case_punctuation_and_stop_words_do_not_change_what_a_question_matches():
    embedder = LexicalEmbeddingProvider()
    assert embedder.embed("How much notice do I need for annual leave?") == embedder.embed("notice annual leave")
    assert embedder.embed("Leave requests") == embedder.embed("leave request")
    assert content_terms("What do I need for it?") == []


def test_a_question_of_only_common_words_finds_nothing(library):
    assert policy_rag_service.retrieve_relevant_policy_chunks("What do I need to do?") == []


def test_the_leave_question_is_matched_to_the_leave_policy(library):
    matches = policy_rag_service.retrieve_relevant_policy_chunks("How much notice do I need for annual leave?")
    assert matches
    assert all(m.chunk.source_document_id == "HR_Policy_Staff_Leave_and_Time_Off.md" for m in matches[:3])
    assert "Section 5: Requesting Leave" in [m.chunk.metadata_json["section_heading"] for m in matches]


def test_an_index_built_by_another_embedder_returns_nothing_instead_of_failing(client, policy_runtime):  # noqa: F811
    from app.providers.rag import get_vector_store
    from app.providers.rag.base import RAGChunk, RetrievalScope

    get_vector_store().replace_scope(RetrievalScope.POLICY, [
        RAGChunk(content="Annual leave needs 14 days notice.", embedding=[0.1] * 256,
                 metadata={"source_document_id": "old.md", "section_heading": "Leave"}),
    ])
    assert policy_rag_service.retrieve_relevant_policy_chunks("annual leave notice") == []
    assert _ask(client, "annual leave notice")["answer"] == POLICY_NO_GROUNDED_ANSWER


# --- When there is no answer --------------------------------------------------------

@pytest.mark.parametrize("question", [
    "Who won the football game?",                 # nothing in the library is close
    "What is on the cafeteria menu on Friday?",
    "Can I park in bay 4?",                       # shares only 'bay' and '4' with the handoff SOP
    "Is there a dress code for weekends?",        # shares only 'code' with the emergency codes
])
def test_a_question_no_policy_answers_says_so_without_sources(client, library, question):
    body = _ask(client, question)
    assert body["answer"] == POLICY_NO_GROUNDED_ANSWER
    assert body["citations"] == []


# --- How a quoted answer reads ------------------------------------------------------

def test_quoted_policy_reads_as_a_markdown_list_with_one_bullet_each(client, library):
    body = _ask(client, "How long are chatbot interaction logs retained?")
    lines = body["answer"].splitlines()
    assert lines and all(line.startswith("- ") for line in lines)
    assert "•" not in body["answer"]
    assert any("Chatbot interaction logs retained for 7 years" in line for line in lines)
    assert {c["document_id"] for c in body["citations"]} == {"Hospital_Policy_Procedures_RAG_25pg.md"}


def test_sentences_drop_bullet_symbols_and_clause_numbers():
    content = "**•** Logs are kept for 7 years.\n5.1. Requests need 14 days notice.\n2.3 Staff may appeal."
    assert list(_plain_sentences(content)) == [
        "Logs are kept for 7 years.", "Requests need 14 days notice.", "Staff may appeal.",
    ]


def test_a_quotation_is_never_cut_at_its_first_full_stop():
    content = "**•** Responses carry a disclaimer: 'This is for reference only. Always apply judgment.' Staff must read it."
    assert list(_plain_sentences(content)) == [
        "Responses carry a disclaimer: 'This is for reference only. Always apply judgment.'",
        "Staff must read it.",
    ]
    assert list(_plain_sentences("The employee's request is logged. It is reviewed.")) == [
        "The employee's request is logged.", "It is reviewed.",
    ]


# --- When the model answers ---------------------------------------------------------

@pytest.fixture
def model(monkeypatch):
    """A stand-in for the configured LLM; set .reply to what it says."""
    class Model:
        reply = ""
        prompts = []

        def generate(self, prompt, context=None):
            self.prompts.append(prompt)
            return self.reply

    stub = Model()
    monkeypatch.setenv("POLICY_LLM_ENABLED", "1")
    monkeypatch.setattr(policy_rag_service, "get_llm_provider", lambda: stub)
    return stub


def test_the_model_is_given_the_leave_policy_and_its_answer_is_clean_markdown(client, library, model):
    model.reply = "<think>Section 5.1 covers this.</think>\n• Request PTO at least 14 days ahead.\n• Leave over 5 days needs 30 days."
    body = _ask(client, "How much notice do I need for annual leave?")
    assert "14 days in advance" in model.prompts[-1]
    assert body["answer"] == "- Request PTO at least 14 days ahead.\n- Leave over 5 days needs 30 days."
    assert body["citations"][0]["document_id"] == "HR_Policy_Staff_Leave_and_Time_Off.md"


@pytest.mark.parametrize("reply", [
    POLICY_NO_GROUNDED_ANSWER,
    "No grounded answer was found in these excerpts.",   # the model's own wording
])
def test_when_the_model_finds_no_answer_policy_text_is_not_quoted_instead(client, library, model, reply):
    model.reply = reply
    body = _ask(client, "How long are chatbot interaction logs retained?")
    assert body["answer"] == POLICY_NO_GROUNDED_ANSWER
    assert body["citations"] == []


def test_when_the_model_is_unavailable_the_policy_is_quoted(client, library, model):
    model.reply = ""
    body = _ask(client, "How long are chatbot interaction logs retained?")
    assert "7 years" in body["answer"] and body["citations"]
