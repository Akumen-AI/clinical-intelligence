import structlog
logger = structlog.get_logger(__name__)

import requests
import json
from app.config import settings

_CONNECT_TIMEOUT = 10
from app.services.classification.base import DocumentClassifier, ClassificationResult
from app.utils.json_parser import clean_and_parse_json

class OllamaClassifier(DocumentClassifier):
    def __init__(self, host: str = None, model: str = None):
        self.host = (host or settings.OLLAMA_HOST).rstrip("/")
        self.model = model or settings.OLLAMA_MODEL

    def classify(self, text: str) -> ClassificationResult:
        # Truncate text to 4000 characters to prevent excessive memory/context usage
        truncated_text = text[:4000] if text else ""
        prompt = self._get_prompt(truncated_text)
        # The /no_think modifier was causing qwen3 to hang or output invalid formats.

        response = requests.post(
            f"{self.host}/api/generate",
            json={
                "model": self.model,
                "prompt": prompt,
                "stream": False,
                "format": "json",
                "options": {
                    "num_thread": 4,
                    "num_ctx": 4096,
                    "temperature": 0.0
                }
            },
            timeout=(_CONNECT_TIMEOUT, settings.OLLAMA_TIMEOUT)
        )
        response.raise_for_status()
        data = response.json()

        # qwen3 thinking models may put output in 'thinking' field
        # with an empty 'response'. Check 'response' first, fall back to 'thinking'.
        raw_response = data.get("response", "").strip()
        if not raw_response:
            raw_response = data.get("thinking", "").strip()

        if not raw_response:
            logger.info(f"Ollama returned empty response and thinking fields.")
            return ClassificationResult(document_type="Unknown", confidence=0.0)

        result_json = clean_and_parse_json(raw_response, default={"document_type": "Unknown", "confidence": 0.0})

        return ClassificationResult(
            document_type=result_json.get("document_type", "Unknown"),
            confidence=float(result_json.get("confidence", 0.0))
        )
