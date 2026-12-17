import structlog
logger = structlog.get_logger(__name__)

"""
Factory for obtaining a handwriting extraction engine.

Currently only Gemini multimodal is supported.  The factory pattern
allows future engines (e.g. a dedicated handwriting-OCR API) to be
added without touching the rest of the pipeline.
"""

from app.config import settings
from app.services.handwriting.base import HandwritingExtractor


def get_handwriting_extractor() -> HandwritingExtractor:
    """
    Returns the best available handwriting extraction engine.

    Currently supports:
      - Gemini multimodal (requires settings.cloud_ai_permitted: page images leave the site)

    Raises:
        ValueError: If no suitable engine is available (no API key).
    """
    if settings.cloud_ai_permitted:
        from app.services.handwriting.gemini_handwriting_extractor import (
            GeminiHandwritingExtractor,
        )
        logger.info("[Handwriting Extraction] Using Gemini multimodal extractor.")
        return GeminiHandwritingExtractor()

    raise ValueError(
        "[Handwriting Extraction] No handwriting extractor available. It sends page images to Gemini, "
        "so it needs GEMINI_API_KEY and either AI_PROVIDER=gemini or ALLOW_CLOUD_AI_FALLBACK=true."
    )
