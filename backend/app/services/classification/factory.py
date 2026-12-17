import structlog
logger = structlog.get_logger(__name__)

import requests
from app.config import settings
from app.services.classification.base import DocumentClassifier
from app.services.classification.ollama_classifier import OllamaClassifier


def _is_ollama_available(host: str = None) -> bool:
    """Check if Ollama is running and reachable."""
    host = (host or settings.OLLAMA_HOST).rstrip("/")
    try:
        resp = requests.get(f"{host}/api/tags", timeout=3)
        return resp.status_code == 200
    except Exception:
        return False


def get_document_classifier() -> DocumentClassifier:
    """
    Returns the best available classifier.
    Strategy: Ollama (local); Gemini only when configured or explicitly allowed as a
    fallback (settings.cloud_ai_permitted); otherwise the deterministic keyword classifier.
    """
    provider = settings.AI_PROVIDER.lower()

    if provider == "gemini":
        # Explicitly configured for Gemini
        logger.info("[Classification] Using Gemini classifier (configured via AI_PROVIDER).")
        from app.services.classification.gemini_classifier import GeminiClassifier
        return GeminiClassifier()

    # Default / "ollama" provider: try Ollama first, fall back to Gemini
    if _is_ollama_available():
        logger.info("[Classification] Using Ollama classifier (local model detected).")
        return OllamaClassifier()

    # Ollama not available: Gemini only if the operator allowed document text to leave the site.
    if settings.cloud_ai_permitted:
        logger.warning("[Classification] Ollama not available. Falling back to Gemini (ALLOW_CLOUD_AI_FALLBACK=true).")
        from app.services.classification.gemini_classifier import GeminiClassifier
        return GeminiClassifier()

    logger.warning("[Classification] No local LLM classifier (Ollama unreachable; cloud fallback not allowed). "
                   "Using the deterministic keyword classifier.")
    from app.services.classification.keyword_classifier import KeywordClassifier
    return KeywordClassifier()
