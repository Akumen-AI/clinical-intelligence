from typing import Dict, List, Optional

import requests

from .base import LLMProvider

_CONNECT_TIMEOUT = 5


class OllamaLLMProvider(LLMProvider):
    """Text generation via a local Ollama server (``/api/generate``)."""

    def __init__(self, host: str, model: str, timeout: int = 120):
        self.host = host.rstrip("/")
        self.model = model
        self.timeout = timeout

    def generate(self, prompt: str, context: Optional[List[Dict[str, str]]] = None) -> str:
        final_prompt = prompt
        if context:
            history_text = "\n".join(f"{t['role'].capitalize()}: {t['content']}" for t in context)
            final_prompt = f"Conversation History:\n{history_text}\n\n{prompt}"
        response = requests.post(
            f"{self.host}/api/generate",
            json={"model": self.model, "prompt": final_prompt, "stream": False, "options": {"temperature": 0}},
            timeout=(_CONNECT_TIMEOUT, self.timeout),
        )
        response.raise_for_status()
        data = response.json()
        # qwen3 "thinking" models may leave 'response' empty and answer in 'thinking'.
        return (data.get("response") or data.get("thinking") or "").strip()
