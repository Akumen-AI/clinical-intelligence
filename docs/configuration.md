# Configuration

All backend settings are declared in one place, `backend/app/config/__init__.py`. Values are resolved in this order (highest precedence first):

1. Real environment variables.
2. `backend/.env`, which is also loaded into `os.environ` on import so Celery workers see the same values as the API.
3. The defaults below.

Start from `backend/.env.example` for local runs, or the root `.env.example` for Docker Compose.

Relative paths are resolved against `backend/`, not the current directory. That includes `sqlite:///./x.db` URLs.

## Security

| Variable | Default | Purpose |
|---|---|---|
| `DEV_MODE` | `false` | `true` allows a built-in development JWT secret and makes jobs run eagerly by default. **Never in production.** |
| `SECRET_KEY` | (empty) | JWT signing key. Required unless `DEV_MODE=true`. Startup fails if it is missing, or if it equals the dev secret while `DEV_MODE` is off. |
| `COOKIE_SECURE` | `true` | `Secure` flag on auth cookies. Browsers accept Secure cookies on `http://localhost`. Set `false` only for plain-HTTP access via another hostname. |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `15` | Access-token lifetime. The SPA refreshes transparently. |
| `LOGIN_MAX_FAILED_ATTEMPTS` | `5` | Consecutive wrong passwords before the account locks. |
| `LOGIN_LOCKOUT_MINUTES` | `15` | Lock duration. Admins can unlock earlier. |
| `CSRF_PROTECTION` | `true` | Double-submit CSRF check for cookie-authenticated state changes. Disable only for debugging. |
| `REFRESH_TOKEN_EXPIRE_DAYS` | `7` | Refresh-token lifetime. |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000` | Comma-separated browser origins allowed to call the API with credentials. Not needed when the UI and API share an origin (Vite proxy, nginx). |

## Storage

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | `sqlite:///backend/clinical_platform.db` | SQLAlchemy URL for the app **and** Alembic. PostgreSQL: `postgresql+psycopg://user:pass@host:5432/db`. |
| `UPLOAD_DIR` | `uploads` | Original and preprocessed document files. Stored URIs look like `uploads/<id>.pdf` and resolve against this directory. |
| `VECTOR_STORE_DIR` | `data/vector_store` | FAISS chunk stores (`patient_store.pkl`, `policy_store.pkl`). Must be shared by the API and all workers. |
| `MAX_UPLOAD_MB` | `20` | Per-file upload limit. Keep nginx `client_max_body_size` above it. |

## Background jobs

| Variable | Default | Purpose |
|---|---|---|
| `CELERY_TASK_ALWAYS_EAGER` | follows `DEV_MODE` | `true`: jobs run inside the API process, after the HTTP response (no Redis needed; **not durable**). `false`: jobs are published to Redis and run by `celery worker`. |
| `CELERY_BROKER_URL` | `redis://localhost:6379/0` | Broker. Also used for the folder-watcher lock. |
| `CELERY_RESULT_BACKEND` | `redis://localhost:6379/0` | Result store. |
| `WATCHED_FOLDER_PATH` | `backend/app/data/scanner_intake` | Folder scanned by Celery beat for new documents. Can be overridden at runtime by an admin (stored in `system_config`). |
| `WATCHED_FOLDER_POLL_INTERVAL_SECONDS` | `30` | Beat interval for the folder scan. |
| `STUCK_DOCUMENT_MINUTES` | `30` | The beat sweeper (every 5 min) marks documents with no progress for this long as `failed`, so they can be retried. |

## AI providers

| Variable | Default | Purpose |
|---|---|---|
| `AI_PROVIDER` | `ollama` | `ollama` (local) or `gemini` (document content is sent to Google). With `ollama`, if Ollama is unreachable, classification and extraction use the deterministic keyword classifier and rule-based extraction, with manual review. |
| `OLLAMA_HOST` | `http://localhost:11434` | Ollama server for classification, extraction, RAG answers and report parsing. In Docker: `http://host.docker.internal:11434` or `http://ollama:11434`. |
| `OLLAMA_MODEL` | `qwen3:4b` | Ollama model name. |
| `OLLAMA_TIMEOUT` | `120` | Read timeout (seconds) for Ollama calls. |
| `GEMINI_API_KEY` | (empty) | Used only when `AI_PROVIDER=gemini` or `ALLOW_CLOUD_AI_FALLBACK=true`. A key on its own sends nothing to Google. |
| `ALLOW_CLOUD_AI_FALLBACK` | `false` | With `AI_PROVIDER=ollama`: let classification and extraction fall back to Gemini when Ollama is unreachable, and allow handwriting extraction (page images go to Gemini). Leave off unless your data-processing agreement covers it. Admins and IT can see the current routing under Settings → System health. |
| `POLICY_LLM_ENABLED` | `true` | `false` makes the policy chatbot always use the extractive answer. |
| `REPORT_LLM_ENABLED` | `true` | `false` makes NL reports always use the rule-based filter parser. |
| `REPORT_LLM_MODEL` / `REPORT_LLM_URL` | `OLLAMA_MODEL` / `OLLAMA_HOST/api/generate` | Override the model used to parse report requests. |

Unless `AI_PROVIDER=gemini`, embeddings use a deterministic hashed bag-of-words. That needs no network, but it matches on shared words, not meaning.

## Pipeline thresholds

| Variable | Default | Purpose |
|---|---|---|
| `DOCUMENT_CLASSIFICATION_THRESHOLD` | `0.80` | Below this, a document is flagged `needs_manual_review`. |
| `CONFIDENCE_THRESHOLD` | `0.80` | Field confidence below this routes to the review queue. An admin can override it at runtime (`PUT /review/config/threshold`). |
| `RAG_SIMILARITY_THRESHOLD` | `0.5` | Minimum similarity for a patient chunk to be used as evidence. |
| `DUPLICATE_THRESHOLD` | `0.80` | Name-similarity threshold for duplicate-patient flags. |
| `OCR_PAGE_TIMEOUT` | `120` | Per-page timeout (seconds) for the PaddleOCR subprocess. |
| `HANDWRITING_EXTRACTION_ENABLED` | `true` | Route low-confidence OCR to Gemini handwriting extraction. Needs `GEMINI_API_KEY` and either `AI_PROVIDER=gemini` or `ALLOW_CLOUD_AI_FALLBACK=true`; otherwise those pages go to manual review. |
| `HANDWRITING_OCR_CONFIDENCE_THRESHOLD` | `0.85` | Per-fragment OCR confidence considered "low". |
| `HANDWRITING_LOW_CONFIDENCE_PROPORTION` | `0.15` | Proportion of low-confidence fragments that triggers handwriting routing. |
| `HANDWRITING_CONSECUTIVE_LOW_CONFIDENCE_COUNT` | `3` | Consecutive low-confidence fragments that trigger handwriting routing. |
| `HANDWRITING_AUTO_ACCEPT` | `false` | Allow handwriting-extracted fields to bypass review. Keep `false` until a measured evaluation justifies it. |

## Observability

| Variable | Default | Purpose |
|---|---|---|
| `SENTRY_DSN` | (empty) | Enables Sentry error tracking for the API and workers. Request bodies, query strings, cookies, headers, user data and local variables are stripped before sending. |
| `SENTRY_ENVIRONMENT` | `development` | Environment tag on Sentry events. |

Prometheus metrics are always available at `GET /metrics` on the API (internal; not proxied by nginx).

## Frontend (build time)

| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_BASE_URL` | `/api/v1` | API base. Use a full URL only for a separately hosted API; then also set `CORS_ORIGINS` and `COOKIE_SECURE` appropriately. |
| `VITE_BASE` | `/ui/` for `npm run build`, `/` in dev | Path the SPA is served from. `/ui/` when FastAPI serves `backend/app/static`; `/` for the nginx image. Also sets the router basename. |
| `VITE_OUT_DIR` | `../backend/app/static` | Build output directory. |
| `VITE_IDLE_TIMEOUT_MINUTES` | `30` | Sign out after this long without user activity. |

## Docker Compose (`.env` at the repository root)

| Variable | Default | Purpose |
|---|---|---|
| `SECRET_KEY` | **required** | Passed to every backend container. |
| `POSTGRES_USER` / `POSTGRES_PASSWORD` / `POSTGRES_DB` | `clinical` | Bundled PostgreSQL credentials. |
| `HTTP_PORT` | `8080` | Host port for the UI and API (nginx). |
| `WORKER_CONCURRENCY` | `2` | Celery worker threads per worker container. |
| `DOMAIN` | (none) | Public hostname. Required by `docker-compose.prod.yml`, where Caddy obtains its TLS certificate. |
| `GRAFANA_PASSWORD` | `change-me` | Grafana admin password (`--profile monitoring`). |
| `SENTRY_DSN` | (empty) | Forwarded to backend containers. |
| `AI_PROVIDER`, `OLLAMA_HOST`, `OLLAMA_MODEL`, `GEMINI_API_KEY`, `ALLOW_CLOUD_AI_FALLBACK` | see above | Forwarded to the backend containers. |
