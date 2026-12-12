# AI Clinical Intelligence Platform

Clinical document intake and verification. The platform turns scanned and digital clinical documents into reviewed, structured patient records, then answers questions grounded in those records and in hospital policy.

**Stack:** FastAPI, Celery and Redis, SQLAlchemy with SQLite or PostgreSQL, PaddleOCR, Ollama or Gemini, FAISS, and React (Vite).

> **⚠️ Safety boundary.** This is an administrative assistant, **not a medical device**. It does not diagnose or recommend treatment. Uncertain AI output never reaches the patient record without a human decision in the review queue. See [docs/product-boundaries.md](docs/product-boundaries.md).

## What it does

- **Intake:**
  - Single, bulk or watched-folder ingestion of PDF, PNG, JPG and TIFF files.
  - Every file is checked for extension, MIME type, magic bytes, size (20 MB default) and readability.
  - Every upload attempt is logged.
- **Processing pipeline (Celery workers):**
  - Image cleanup: deskew, denoise, contrast.
  - OCR: PyMuPDF for digital PDFs, PaddleOCR for scans.
  - Optional Gemini handwriting extraction.
  - LLM document classification.
  - Structured field extraction with confidence scores.
- **Write gate:**
  - Low-confidence fields, illegible fields and unlinked documents go to a review queue.
  - A nurse claims a document, then approves, corrects or rejects each field.
  - Concurrent reviewers are locked out (409).
- **Patient record:**
  - Canonical, normalized clinical entities: medications, diagnoses, allergies, labs, vitals, procedures.
  - Lineage from each entity back to its source field, plus a timeline, a dashboard and duplicate-patient reconciliation.
- **Grounded Q&A:**
  - Patient Q&A cites the patient's own documents, and citations are verified.
  - A separate, isolated policy chatbot answers from hospital policies.
- **Operations:** department and hospital dashboards with export, plus natural-language reports.
- **Security:**
  - HttpOnly cookie sessions with rotating refresh tokens.
  - Database-backed RBAC, plus per-patient and per-department record scoping.
  - Append-only audit log and soft-delete retention.

## Quick start: Docker (full stack)

Requires Docker with Compose v2.24 or later.

```bash
cp .env.example .env                       # then set SECRET_KEY, e.g. openssl rand -hex 32
docker compose up --build -d
docker compose exec api python scripts/seed_users.py     # prints demo logins
```

Open **http://localhost:8080**. Swagger is at **http://localhost:8080/docs**.

The stack runs PostgreSQL, Redis, the API, a Celery worker, Celery beat and nginx. For a local LLM, run [Ollama](https://ollama.com) on the host with `ollama pull qwen3:4b`. Without any LLM, documents still flow through rule-based extraction and manual review. See [docs/operations.md](docs/operations.md).

## Quick start: local development

Requires Python 3.13 and Node 20 or later. Redis is optional: dev mode runs jobs in-process.

```bash
# Backend
cd backend
python3.13 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env                       # DEV_MODE=true runs jobs in-process; no Redis needed
alembic upgrade head
python scripts/seed_users.py               # demo users (passwords are printed)
uvicorn app.main:app --reload --port 8000

# Frontend (second terminal)
cd frontend
npm install
npm run dev                                # http://localhost:5173 (proxies /api to :8000)
```

To use real background workers locally, start Redis and set `CELERY_TASK_ALWAYS_EAGER=false` in `backend/.env`. Then run each of these in its own terminal:

```bash
celery -A app.celery_app worker --loglevel=INFO
celery -A app.celery_app beat --loglevel=INFO
```

For demo data, `python scripts/seed_all_demo_data.py` seeds synthetic patients, documents, labs and notes. It includes a near-duplicate pair (MRN-2006 and MRN-2007), a document awaiting review, and lab trends. It contains no real patient data.

`npm run build` writes the SPA to `backend/app/static`, which FastAPI serves at `http://localhost:8000/ui`. That is a deploy preview only, without hot reload.

## Tests and checks

```bash
cd backend && python -m pytest -q          # 420+ tests, hermetic: temp DB/storage, no network
cd frontend && npm run lint && npm test && npm run build
```

CI (`.github/workflows/ci.yml`) runs these steps:
- Backend tests.
- Migrations on fresh SQLite and PostgreSQL databases, with `alembic check`.
- Frontend lint, tests and build.
- `docker compose build`.

## Roles

| Role | Can |
|---|---|
| Nurse | Intake; review-queue decisions; assigned patients' records and notes; policy chatbot |
| Doctor | Intake; assigned patients' records, dashboard, timeline and Q&A; reports on assigned patients; read-only review queue |
| Hospital admin | Everything clinical and operational; configuration (thresholds, watched folder) |
| Department head | Department dashboards; read patients with visits in their departments; duplicate reconciliation |
| Compliance | Audit log, upload logs, correction-log export, policy uploads |
| IT | Policy uploads, system configuration |

Details are in [docs/security.md](docs/security.md).

## Documentation

| Doc | Contents |
|---|---|
| [docs/architecture.md](docs/architecture.md) | Components, pipeline, job modes, deployment topology |
| [docs/api.md](docs/api.md) | Every endpoint with allowed roles, auth model and conventions |
| [docs/security.md](docs/security.md) | Sessions, RBAC, record scoping, data protection, known gaps |
| [docs/configuration.md](docs/configuration.md) | Every environment variable |
| [docs/operations.md](docs/operations.md) | Running, health checks, migrations, workers, retention, backups |
| [docs/data-model.md](docs/data-model.md) | Tables, relationships, document statuses |
| [docs/audit-logging.md](docs/audit-logging.md) | Audit log contract and naming |
| [docs/evaluation.md](docs/evaluation.md) | Evaluation scripts and current results |
| [docs/vocabulary-normalization.md](docs/vocabulary-normalization.md) | Scope of ICD-10 / SNOMED / RxNorm / LOINC coding |
| [docs/remediation-status.md](docs/remediation-status.md) | Requirement-by-requirement status and open work |
| [docs/decisions/](docs/decisions/) | Architecture decision records |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Dev workflow, migrations, PHI rules |

## Known limitations

- **Handwriting:** the included evaluation scores 0% on synthetic handwriting through the PaddleOCR path. The Gemini path is unmeasured. Human review is mandatory. See [docs/evaluation.md](docs/evaluation.md).
- **Storage:** files and FAISS indexes live on a local filesystem or shared volume, which is fine for a single host. Multi-host deployments need object storage and a shared vector database.
- **Terminology:** codes are captured only when the document states them. There is no live terminology service.
- **Scheduled reports:** the scheduler runs, but export delivery is a placeholder. See [docs/remediation-status.md](docs/remediation-status.md).

## License

See [LICENSE](LICENSE).
