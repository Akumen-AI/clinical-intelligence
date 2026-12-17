# Architecture

## Components

```
            browser
               │  one origin (cookies are first-party)
               ▼
   ┌──────────────────────────┐
   │ nginx (frontend image)   │  SPA static files, history fallback,
   │  or Vite dev server      │  proxies /api, /docs, /openapi.json
   └────────────┬─────────────┘
                ▼
   ┌──────────────────────────┐        ┌─────────────┐
   │ FastAPI API (uvicorn)    │──────▶ │ PostgreSQL  │  (SQLite in local dev)
   │  auth, RBAC, authz,      │        └─────────────┘
   │  audit, RAG, reports     │──┐     ┌─────────────┐
   └────────────┬─────────────┘  └──▶  │ Redis       │  Celery broker/results,
                │ task.delay()          └──────┬──────┘  folder-watcher lock
                ▼                              │
   ┌──────────────────────────┐                │
   │ Celery worker (threads)  │◀───────────────┘
   │  preprocess → OCR →      │        ┌──────────────────────────┐
   │  classify → extract →    │──────▶ │ shared volume /data       │
   │  route → RAG index       │        │  uploads/, vector_store/, │
   └──────────────────────────┘        │  scanner_intake/          │
   ┌──────────────────────────┐        └──────────────────────────┘
   │ Celery beat              │  folder scan every 30 s,
   └──────────────────────────┘  scheduled reports every 60 s
                ▲
   Ollama (local LLM) and/or Google Gemini (cloud), both optional
```

| Component | Code | Notes |
|---|---|---|
| API | `backend/app/main.py`, `app/api/**`, `app/routers/**` | FastAPI. Every `/api/v1` route except auth and health passes `check_rbac`. |
| Settings | `backend/app/config/__init__.py` | Single source of configuration. See [configuration.md](configuration.md). |
| Database | `backend/app/database.py`, `app/models/**`, `backend/alembic/` | SQLAlchemy 2.0. Alembic owns the schema, and the API refuses to start if the DB is not at head. |
| Jobs | `backend/app/celery_app.py`, `app/tasks/**`, `app/tasks/dispatch.py` | Celery on Redis. `enqueue()` is the only way request handlers start background work. |
| OCR / vision | `app/services/preprocessing_service.py`, `text_extraction_service.py`, `layout_detection_service.py` | OpenCV, PyMuPDF, PaddleOCR (in a spawned subprocess per page, with timeouts), LayoutParser (optional). |
| AI providers | `app/services/classification/`, `app/services/extraction/`, `app/services/handwriting/`, `app/providers/rag/` | Ollama or Gemini, with deterministic fallbacks: rule-based extraction, a keyword classifier (title-based, never guesses), and extractive policy answers. |
| Observability | `app/core/observability.py`, `app/core/logging_config.py` | Prometheus `/metrics`, optional Sentry with PHI scrubbing, JSON logs. |
| Housekeeping | `app/tasks/maintenance_tasks.py`, `app/tasks/report_tasks.py` | Stuck-document sweeper; scheduled report runs. |
| Retrieval | `app/providers/rag/faiss_provider.py` | FAISS HNSW index per scope (`patient`, `policy`), persisted as pickles in `VECTOR_STORE_DIR`. |
| Frontend | `frontend/src/**` | React 18 + Vite + Tailwind. All API calls go through `src/api/client.js`. |

### Frontend layout

- `src/app/` is the shell: rail, top bar, ⌘K palette, the global policy sheet (⌘/) and session guard. `routes.js` is the single source for pages, navigation and which roles may open them; its keys mirror `backend/app/core/rbac.py`.
- `src/design-system/` holds the tokens (`tokens.css`, light and dark), primitives (built on Radix) and domain components such as the document viewer, confidence band and charts. Features import from `src/design-system/index.js` only. The dev build serves a reference of every token and component at `/_ds`.
- `src/features/<area>/` has one folder per area: home, verify, documents, patients, insights, policies, quality, compliance, settings and auth. Pure helpers live next to their screens, with tests in `__tests__/`.
- Server state goes through React Query (`src/api/queries.js`). Colours come only from tokens: `npm run check:contrast` checks every text pair (4.5:1) and every mark on a scanned page (3:1). Inline `style` is used only for computed sizes and positions.

## Document pipeline

`POST /api/v1/documents/upload` runs these steps:

1. Validates each file (extension, MIME, magic bytes, size, readability) and logs to `upload_logs`.
2. Stores the file as `uploads/<uuid>.<ext>` and creates a `documents` row with status `QUEUED`.
3. Calls `enqueue(process_document_task, ...)`, which publishes to Redis. In eager mode it runs in-process after the response.

`process_document_task` (worker) then works through these statuses:

| Status | What happens |
|---|---|
| `PREPROCESSING` → `preprocessed` | Deskew, denoise and contrast; PDFs are rendered to PNG. This status also triggers layout detection. |
| `classifying` | OCR (PyMuPDF text, or PaddleOCR). Low OCR confidence routes to Gemini handwriting extraction only when cloud AI is permitted (`AI_PROVIDER=gemini` or `ALLOW_CLOUD_AI_FALLBACK=true`). |
| `classified` | Classification into Prescription, Lab Report, Discharge Summary, Referral, Admission Form or Unknown. Uses the LLM, or the keyword classifier when no LLM is reachable. |
| `extracting` | Field extraction plus confidence scoring, then `route_document_fields`. |
| `extracted` / `unlinked` | Fields at or above `CONFIDENCE_THRESHOLD` go to `canonical_patient_records`; the rest go to `pending_review`. A document without a patient becomes `unlinked`, with a `patient_assignment` review item. |

End states (the UI stops polling at these):

| Status | Meaning |
|---|---|
| `extracted` | Pipeline finished. |
| `unlinked` | Waiting to be linked to a patient. |
| `committed` | Written to the canonical record. |
| `pending_review` | No text could be extracted; a human must look at the scan. |
| `failed` | Retries exhausted, or the queue was unavailable. `rejection_reason` explains which. |

Transient failures retry with backoff (5 s, 10 s, 20 s). Every stage writes an audit entry carrying the uploader's id and the request's correlation id.

**Write gate.** These go to the review queue for a nurse's decision:
* any field below the confidence threshold;
* every field of a document that fails the trust gate (unknown or low-confidence classification);
* every handwriting-extracted field.

Absent fields are not queued. An OCR engine crash is retried and then ends `failed`, never "no text".

When a document is linked to a patient, the reviewed fields and OCR text are indexed for patient RAG (`index_document_task`).

## Retrieval-augmented answers

* **Patient Q&A** (`POST /patients/{id}/ask`):
  * Retrieval is filtered to the patient's chunks.
  * The LLM must answer in JSON with chunk citations. Citations are checked against the retrieved set, and an answer without valid citations is replaced by "no grounded answer".
  * Conversations are append-only (`rag_messages`).
* **Policy chatbot** (`POST /policy-chat`):
  * Uses a separate FAISS scope and table (`policy_rag_chunks`), with no patient columns and no patient imports (`tests/test_policy_rag_isolation.py`).
  * Uses the LLM when it is available and otherwise falls back to an extractive answer.
  * Re-ingestion atomically replaces the whole policy scope.

## Job execution modes

| Mode | When | Behaviour |
|---|---|---|
| Broker (`CELERY_TASK_ALWAYS_EAGER=false`) | Production, Docker Compose | Jobs survive API restarts. Late acks plus `reject_on_worker_lost` re-queue jobs from crashed workers. If Redis is down, uploads fail fast with 503 and the document is marked `failed`. |
| Eager (`true`, default when `DEV_MODE=true`) | Local dev without Redis, tests | Jobs run in the API process after the response. Not durable. `/api/v1/health/queue` reports `"mode": "eager"`. |

Workers use Celery's **threads** pool. OCR spawns a subprocess per page, which the default prefork pool forbids because its children are daemonic.

## Deployment topology (docker-compose.yml)

| Service | Image | Role |
|---|---|---|
| `postgres` | postgres:16 | Database (volume `pgdata`) |
| `redis` | redis:7 (AOF on) | Broker, results, locks |
| `api` | `backend/Dockerfile` (linux/amd64) | Runs `python -m app.db.migrate` on start (`RUN_MIGRATIONS=true`), then uvicorn |
| `worker` | same image | `celery -A app.celery_app worker` |
| `beat` | same image | `celery -A app.celery_app beat` |
| `frontend` | `frontend/Dockerfile` | nginx with the built SPA. Proxies `/api` to `api:8000`. Published on `HTTP_PORT` (8080) |
| `ollama` | ollama/ollama | Optional, `--profile ollama` |

Optional: `caddy` (TLS, `docker-compose.prod.yml`), and `prometheus` + `grafana` (`--profile monitoring`).

`api`, `worker` and `beat` share the `appdata` volume (`/data`: uploads, vector store, scanner intake, beat schedule) and the `models` volume (PaddleOCR model cache).

## Not implemented (by design or not yet)

* Object storage (S3/MinIO): files live on a local or volume filesystem behind `LocalStorageProvider`.
* pgvector: FAISS files on a shared volume. Fine for one host; a multi-host deployment needs a shared vector database.
* Live terminology services (FR-15). See [vocabulary-normalization.md](vocabulary-normalization.md).
