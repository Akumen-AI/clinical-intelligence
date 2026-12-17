import structlog
logger = structlog.get_logger(__name__)

import requests
from app.config import settings
from app.services.extraction.base import ClinicalFieldExtractor
from app.services.extraction.rule_based_extractor import RuleBasedFieldExtractor
from app.services.extraction.ollama_extractor import OllamaFieldExtractor


def _is_ollama_available(host: str = None) -> bool:
    """Check if Ollama is running and reachable."""
    host = (host or settings.OLLAMA_HOST).rstrip("/")
    try:
        resp = requests.get(f"{host}/api/tags", timeout=3)
        return resp.status_code == 200
    except Exception:
        return False


def get_field_extractor() -> ClinicalFieldExtractor:
    """
    Returns the best available field extractor.
    Strategy: configured provider -> Ollama (if available) -> Gemini (only if
    settings.cloud_ai_permitted) -> rule-based fallback.
    """
    provider = settings.AI_PROVIDER.lower()

    if provider == "gemini":
        if settings.GEMINI_API_KEY:
            logger.info("[Field Extraction] Using Gemini field extractor.")
            from app.services.extraction.gemini_extractor import GeminiFieldExtractor
            return GeminiFieldExtractor()
        else:
            logger.info("[Field Extraction] Gemini configured but GEMINI_API_KEY not set. Using Rule-based extractor.")
            return RuleBasedFieldExtractor()

    if _is_ollama_available():
        logger.info("[Field Extraction] Using Ollama field extractor (local model detected).")
        return OllamaFieldExtractor()

    if settings.cloud_ai_permitted:
        logger.warning("[Field Extraction] Ollama not available. Falling back to Gemini (ALLOW_CLOUD_AI_FALLBACK=true).")
        from app.services.extraction.gemini_extractor import GeminiFieldExtractor
        return GeminiFieldExtractor()

    logger.info("[Field Extraction] No local LLM (Ollama unreachable; cloud fallback not allowed). Using Rule-based field extractor.")
    return RuleBasedFieldExtractor()
