# Operations

## Running the stack

**Docker Compose (local / evaluation):**

```bash
cp .env.example .env          # set SECRET_KEY=$(openssl rand -hex 32)
docker compose up --build -d
docker compose exec api python scripts/seed_users.py   # synthetic demo users (passwords printed)
open http://localhost:8080
```

**Platform:** the backend image is built for **linux/amd64**. PaddleOCR has no working Linux ARM64 runtime: Paddle 3.2.2, the newest ARM64 wheel, segfaults during inference. On Apple Silicon, Docker runs the image under emulation, which is correct but slower (a scanned page takes tens of seconds). Production servers are expected to be x86_64. The first build takes a while because it downloads the OCR models into the image; later code-only builds take seconds.

* Logs: `docker compose logs -f api worker`.
* Scale workers: `docker compose up -d --scale worker=3`. Each container runs `WORKER_CONCURRENCY` threads.
* To use an Ollama on the host, keep `OLLAMA_HOST=http://host.docker.internal:11434`. To run it in the stack instead, use `docker compose --profile ollama up -d`, set `OLLAMA_HOST=http://ollama:11434`, and pull the model with `docker compose exec ollama ollama pull qwen3:4b`.

For running locally without Docker, see the README quick start.

## Production deployment

```bash
# .env: SECRET_KEY, POSTGRES_PASSWORD, DOMAIN (e.g. clinic.example.org)
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec api \
  python scripts/seed_users.py --admin you@hospital.org      # first admin; temporary password printed
```

* **Caddy** terminates TLS on ports 80/443 and obtains and renews a Let's Encrypt certificate for `DOMAIN`. Nothing else is published.
* The override forces `DEV_MODE=false` and `COOKIE_SECURE=true`, requires `POSTGRES_PASSWORD`, adds memory limits (worker 4 GB for OCR) and log rotation, and uses `restart: always`.
* The first admin signs in with the temporary password, is forced to choose a new one, then creates everyone else under **Users & Access**.
* To test the HTTPS setup locally, set `DOMAIN=localhost` (Caddy uses its internal CA; your browser will warn).

## Verifying a deployment

| Script | What it proves |
|---|---|
| `scripts/smoke_test.sh` | Through nginx: login, a **scanned** image and a digital PDF processed by the worker (OCR → extraction), review claim conflict (409), soft delete, audit trail, SPA deep links, broker mode. |
| `scripts/e2e.sh` | Real browser (Playwright/Chromium): first admin login → forced password change → upload → review queue → user creation. Install the browser once: `cd frontend && npx playwright install chromium`. |
| `scripts/restore_drill.sh` | Backup, **destroy all volumes**, restore, and compare counts of documents, users and files. Throwaway stacks only. |

All three run in CI (`docker-stack` job). Set `COMPOSE_PROJECT` / `HTTP_PORT` to target a non-default stack.

## Health checks

| Endpoint | Use | Fails when |
|---|---|---|
| `GET /api/v1/health/liveness` | Liveness probe | Process is down |
| `GET /api/v1/health/readiness` | Readiness probe (used by compose) | Database unreachable (503) |
| `GET /api/v1/health/queue` | Queue depth | Redis unreachable in broker mode (503). Reports `mode: eager` or `mode: broker`. |

## Database migrations

* Alembic owns the schema. On startup the API checks the database revision and **refuses to start** if it is not at head.
* **SQLite / existing databases:** `cd backend && alembic upgrade head`. This reads `DATABASE_URL` and needs no `PYTHONPATH`.
* **Any database:** `python -m app.db.migrate`. This is what the Docker entrypoint runs.
  * An empty PostgreSQL database is created from the models and stamped at head. The early migration history was SQLite-only and cannot be replayed on PostgreSQL.
  * Every other database runs `alembic upgrade head`.
* **New migration:** `alembic revision --autogenerate -m "..."`, review it, then run `alembic check`. CI fails if models and migrations disagree, on both SQLite and PostgreSQL.

## After upgrading

* **Policy index:** policies are now indexed one section at a time, so answers cite the passage they came from. An index built by an older version still works, but cites whole documents. Rebuild it once: Policies → Rebuild index (admin, IT or compliance), or `cd backend && python -m app.services.policy_ingestion_service`. The library flags policies that need it.
* **Bed numbers:** occupancy is measured against staffed beds set under Settings → Processing (admins). Until they are set, occupancy shows as not available rather than an assumed figure. The demo seed sets them.
* **Cloud AI:** a `GEMINI_API_KEY` no longer sends anything to Google on its own when `AI_PROVIDER=ollama`. If you relied on Gemini as a fallback when Ollama is down, or on handwriting extraction, set `ALLOW_CLOUD_AI_FALLBACK=true`. Settings → System health shows the current routing.

## Background jobs

| Process | Command | Notes |
|---|---|---|
| Worker | `celery -A app.celery_app worker --loglevel=INFO` | Threads pool, configured in `celery_app.py`. |
| Beat | `celery -A app.celery_app beat --loglevel=INFO` | Folder scan every `WATCHED_FOLDER_POLL_INTERVAL_SECONDS`; scheduled reports every 60 s; stuck-document sweep every 5 min. Run exactly one. |

* Delivery is at-least-once (late acks). Tasks are written to be re-runnable: re-processing a document creates a new extraction run.
* Failures retry three times with exponential backoff. The document then ends in `failed`, with `rejection_reason` and an audit entry. In eager mode there is nothing to retry on, so the failure is recorded immediately.
* An OCR engine **crash** is a failure, not "no text": it is retried and reported as `failed` (`OCR engine crashed …`) instead of silently sending the scan to manual review.
* **Stuck documents:** the sweeper marks anything without progress for `STUCK_DOCUMENT_MINUTES` (default 30) as `failed`, with a timeout reason.
* **Retry:** nurses and admins can re-run `failed` and `pending_review` documents (**Retry** on the intake page, or `POST /api/v1/documents/{id}/reprocess`). The new extraction run supersedes the old one.
* Eager mode (`CELERY_TASK_ALWAYS_EAGER=true`) needs no worker or beat, but jobs die with the API process and the folder watcher does not run.

## Scanner folder intake

* Beat runs `tasks.scan_watched_folder_task`. It takes a Redis lock, so only one scan runs at a time, then ingests new files from `WATCHED_FOLDER_PATH` through the same validation and pipeline as uploads.
* Admins can change the folder at runtime: `PUT /api/v1/documents/config/watched-folder`.

## Retention and deletion

`DELETE /api/v1/documents/{id}` and admin "delete all" are **soft deletes**.

| What | Effect |
|---|---|
| `documents.deleted_at` / `deleted_by` | Set. An ORM-wide filter (`app/db/soft_delete.py`) hides the document from every query and endpoint (404). |
| Derived records: clinical entities, canonical records, visits, pending reviews, patient RAG chunks (database and FAISS) | Removed, so the document no longer contributes to patient views, reports or RAG answers. They can be rebuilt from the retained extraction. |
| Original and processed files, `extracted_fields`, `extraction_runs`, `layout_regions`, `correction_logs`, `upload_logs`, audit log | **Retained.** |
| Audit | A `document_deleted` (or `documents_deleted_all`) entry records counts of what was withdrawn. |

Code that genuinely needs deleted rows opts in with `.execution_options(include_deleted=True)`.

No purge job exists yet. Physically destroying records after a retention period is a policy decision; implement it as an explicit, audited job.

## Backups and restore

```bash
scripts/backup.sh                                   # → backups/<UTC timestamp>/ (keeps the newest 7)
BACKUP_KEEP=30 scripts/backup.sh
scripts/restore.sh backups/20261212T101500Z         # asks for confirmation; replaces ALL data
```

* A backup contains a `pg_dump` (custom format), a tarball of the `/data` volume (uploads, generated reports, vector store, scanner intake), the schema revision, and SHA-256 checksums. Restore verifies the checksums, stops the workers, restores, migrates to head, and restarts.
* For the production stack, set `COMPOSE_FILES="-f docker-compose.yml -f docker-compose.prod.yml"`.
* Backups contain PHI: store them encrypted and off the host. Schedule `scripts/backup.sh` with cron or systemd timers.
* Prove restores work with `scripts/restore_drill.sh` on a throwaway stack (also run in CI). Redis holds only transient queue state and needs no backup.

## Scheduled reports

* Users with report access create schedules from the report page (or `POST /api/v1/reports/schedules`), using a cron expression (UTC, at most hourly) and CSV/XLSX/PDF output.
* Beat runs due schedules every minute, in the **owner's current** access scope, and writes files to `UPLOAD_DIR/reports/`. Each run is recorded in `report_runs`, and files are downloaded through the authorized `/api/v1/reports/runs/{id}/file` endpoint.
* A schedule whose owner is disabled is deactivated on its next run.

## Observability

* **Logs** are JSON (`structlog`), one object per line. Each request logs method, URL, status and duration.
* **Metrics:** Prometheus format at `GET /metrics` on the API (internal; nginx does not proxy it):
  * `clinical_documents{status}` and `clinical_documents_failed_24h`
  * `clinical_review_backlog` and `clinical_review_oldest_pending_seconds`
  * `clinical_queue_depth`
  * `clinical_http_requests_total` and `clinical_http_request_duration_seconds` by route template (never raw ids)
* **Dashboards:** `docker compose --profile monitoring up -d` starts Prometheus (`localhost:9090`) and Grafana (`localhost:3001`, user `admin`, password `GRAFANA_PASSWORD`) with a provisioned "Clinical Intelligence — Operations" dashboard.
* **Errors:** set `SENTRY_DSN` to report exceptions from the API and workers. Bodies, query strings, cookies, headers, user data and local variables are stripped first.
* `X-Correlation-ID` is accepted or generated per request, returned in the response, passed to Celery tasks, and stored on audit entries.
* Authorization denials log `authz.access_denied` with user, role and resource, never PHI values.
