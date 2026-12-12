import structlog
logger = structlog.get_logger(__name__)

import requests
from app.config import settings
from app.services.classification.base import DocumentClassifier, ClassificationResult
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
    Strategy: Try Ollama first (local), fall back to Gemini if Ollama is unavailable.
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

    # Ollama not available — try Gemini as fallback
    if settings.GEMINI_API_KEY:
        logger.info("[Classification] Ollama not available. Falling back to Gemini classifier.")
        from app.services.classification.gemini_classifier import GeminiClassifier
        return GeminiClassifier()

    logger.warning("[Classification] No classifier available: Ollama is not reachable and GEMINI_API_KEY is not set. "
                   "Documents will be classified as Unknown and routed to manual review.")
    return NullClassifier()


class NullClassifier(DocumentClassifier):
    """Used when no AI provider is reachable: never guesses, always defers to a human."""

    def classify(self, text: str) -> ClassificationResult:
        return ClassificationResult(document_type="Unknown", confidence=0.0)

