"""Central application settings.

Every environment variable the backend reads is declared here. Values come from
(highest precedence first): process environment, then ``backend/.env``.

``backend/.env`` is also loaded into ``os.environ`` on import so that the few
modules that still call ``os.getenv`` directly (and Celery worker processes,
which never import ``app.main``) see the same configuration as the API.
"""
from pathlib import Path
from typing import List, Optional

from dotenv import load_dotenv
from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
ENV_FILE = BACKEND_DIR / ".env"

# Never override variables that are already set in the real environment.
load_dotenv(ENV_FILE, override=False)


def _resolve(path: str) -> str:
    """Resolve a possibly relative path against the backend directory (not the CWD)."""
    p = Path(path)
    return str(p if p.is_absolute() else (BACKEND_DIR / p).resolve())


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(ENV_FILE), env_file_encoding="utf-8", extra="ignore")

    # --- Security ---
    SECRET_KEY: str = ""
    DEV_MODE: bool = False
    COOKIE_SECURE: bool = True
    # Short-lived access token; the SPA refreshes transparently (single shared refresh call).
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 15
    LOGIN_MAX_FAILED_ATTEMPTS: int = 5
    # Double-submit CSRF check for cookie-authenticated state changes (app/core/csrf.py).
    CSRF_PROTECTION: bool = True
    LOGIN_LOCKOUT_MINUTES: int = 15
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    CORS_ORIGINS: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000"

    # --- Storage ---
    DATABASE_URL: str = "sqlite:///" + str(BACKEND_DIR / "clinical_platform.db")
    UPLOAD_DIR: str = "uploads"
    VECTOR_STORE_DIR: str = "data/vector_store"
    MAX_UPLOAD_MB: int = 20

    # --- Background jobs ---
    CELERY_BROKER_URL: str = "redis://localhost:6379/0"
    CELERY_RESULT_BACKEND: str = "redis://localhost:6379/0"
    # When true, tasks run in-process (no Redis/worker needed). Not durable: use only for
    # local development and tests. Unset → follows DEV_MODE (eager in dev, broker in prod).
    CELERY_TASK_ALWAYS_EAGER: Optional[bool] = None

    # --- Observability ---
    SENTRY_DSN: str = ""            # empty = error tracking off
    SENTRY_ENVIRONMENT: str = "development"

    # --- AI providers ---
    AI_PROVIDER: str = "ollama"
    OLLAMA_HOST: str = "http://localhost:11434"
    OLLAMA_MODEL: str = "qwen3:4b"
    OLLAMA_TIMEOUT: int = 120  # seconds — read timeout for Ollama API calls
    GEMINI_API_KEY: str = ""
    # With AI_PROVIDER=ollama, a Gemini key alone never sends document content to Google.
    # Set true to let classification, extraction and handwriting fall back to Gemini.
    ALLOW_CLOUD_AI_FALLBACK: bool = False
    POLICY_LLM_ENABLED: bool = True
    REPORT_LLM_ENABLED: bool = True
    REPORT_LLM_MODEL: str = ""
    REPORT_LLM_URL: str = ""

    # --- Pipeline thresholds ---
    DOCUMENT_CLASSIFICATION_THRESHOLD: float = 0.80
    CONFIDENCE_THRESHOLD: float = 0.80  # Default confidence threshold for routing extracted fields
    RAG_SIMILARITY_THRESHOLD: float = 0.5  # Similarity threshold for RAG chunks
    DUPLICATE_THRESHOLD: float = 0.80
    OCR_PAGE_TIMEOUT: int = 120  # seconds — per-page timeout for OCR subprocess

    WATCHED_FOLDER_PATH: str = str(BACKEND_DIR / "app" / "data" / "scanner_intake")
    WATCHED_FOLDER_POLL_INTERVAL_SECONDS: int = 30
    # Documents still mid-pipeline after this long are marked failed by the sweeper.
    STUCK_DOCUMENT_MINUTES: int = 30

    # --- Handwriting Extraction Settings ---
    HANDWRITING_EXTRACTION_ENABLED: bool = True
    HANDWRITING_OCR_CONFIDENCE_THRESHOLD: float = 0.85
    HANDWRITING_LOW_CONFIDENCE_PROPORTION: float = 0.15
    HANDWRITING_CONSECUTIVE_LOW_CONFIDENCE_COUNT: int = 3
    # Handwriting-extracted fields always go to review unless this is enabled. Enable only
    # after scripts/evaluate_handwriting_extraction.py shows acceptable precision.
    HANDWRITING_AUTO_ACCEPT: bool = False

    @field_validator("UPLOAD_DIR", "VECTOR_STORE_DIR", "WATCHED_FOLDER_PATH")
    @classmethod
    def _absolute_paths(cls, v: str) -> str:
        return _resolve(v)

    @field_validator("DATABASE_URL")
    @classmethod
    def _absolute_sqlite(cls, v: str) -> str:
        # sqlite:///./relative.db would otherwise depend on the working directory.
        prefix = "sqlite:///"
        if v.startswith(prefix) and not v.startswith(prefix + "/") and ":memory:" not in v:
            return prefix + _resolve(v[len(prefix):])
        return v

    @model_validator(mode="after")
    def _default_eager_from_dev_mode(self):
        if self.CELERY_TASK_ALWAYS_EAGER is None:
            self.CELERY_TASK_ALWAYS_EAGER = self.DEV_MODE
        return self

    @property
    def cloud_ai_permitted(self) -> bool:
        """
        Whether document content may be sent to Gemini: it is the chosen provider, or the
        operator explicitly allowed it as a fallback. A key on its own is never enough.
        """
        if not self.GEMINI_API_KEY:
            return False
        return str(self.AI_PROVIDER).lower() == "gemini" or bool(self.ALLOW_CLOUD_AI_FALLBACK)

    @property
    def cors_origins(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def max_upload_bytes(self) -> int:
        return self.MAX_UPLOAD_MB * 1024 * 1024

    @property
    def report_llm_url(self) -> str:
        return self.REPORT_LLM_URL or f"{self.OLLAMA_HOST.rstrip('/')}/api/generate"


settings = Settings()
