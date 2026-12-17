"""A Gemini key alone never sends document content to Google: the operator must choose Gemini or allow the fallback."""
import pytest

from app.config import settings
from app.services.classification.factory import get_document_classifier
from app.services.classification.gemini_classifier import GeminiClassifier
from app.services.classification.keyword_classifier import KeywordClassifier
from app.services.extraction.factory import get_field_extractor
from app.services.extraction.gemini_extractor import GeminiFieldExtractor
from app.services.extraction.rule_based_extractor import RuleBasedFieldExtractor
from app.services.handwriting.factory import get_handwriting_extractor


@pytest.fixture
def ollama_down(mocker):
    mocker.patch("app.services.classification.factory._is_ollama_available", return_value=False)
    mocker.patch("app.services.extraction.factory._is_ollama_available", return_value=False)


def _configure(mocker, provider="ollama", key="test_key", allow=False):
    mocker.patch.object(settings, "AI_PROVIDER", provider)
    mocker.patch.object(settings, "GEMINI_API_KEY", key)
    mocker.patch.object(settings, "ALLOW_CLOUD_AI_FALLBACK", allow)


@pytest.mark.parametrize("provider,key,allow,expected", [
    ("ollama", "", False, False),
    ("ollama", "k", False, False),  # the key alone is not consent
    ("ollama", "k", True, True),
    ("gemini", "k", False, True),
    ("gemini", "", True, False),
])
def test_cloud_ai_permitted(mocker, provider, key, allow, expected):
    _configure(mocker, provider, key, allow)
    assert settings.cloud_ai_permitted is expected


def test_ollama_down_with_key_stays_local_by_default(mocker, ollama_down):
    _configure(mocker)
    assert isinstance(get_document_classifier(), KeywordClassifier)
    assert isinstance(get_field_extractor(), RuleBasedFieldExtractor)
    with pytest.raises(ValueError, match="ALLOW_CLOUD_AI_FALLBACK"):
        get_handwriting_extractor()


def test_ollama_down_falls_back_to_gemini_only_when_allowed(mocker, ollama_down):
    _configure(mocker, allow=True)
    assert isinstance(get_document_classifier(), GeminiClassifier)
    assert isinstance(get_field_extractor(), GeminiFieldExtractor)
    assert get_handwriting_extractor() is not None


def test_ai_routing_report_is_for_operators_and_never_shows_the_key(client_as, mocker):
    _configure(mocker, key="secret-key-value")
    mocker.patch("app.services.classification.factory._is_ollama_available", return_value=False)
    resp = client_as("it").get("/api/v1/health/ai")
    assert resp.status_code == 200
    body = resp.json()
    assert body == {
        "provider": "ollama", "local_model": settings.OLLAMA_MODEL, "local_model_reachable": False,
        "cloud_key_configured": True, "cloud_fallback_allowed": False, "cloud_permitted": False,
        "handwriting_extraction": False,
    }
    assert "secret-key-value" not in resp.text
    assert client_as("nurse").get("/api/v1/health/ai").status_code == 403
