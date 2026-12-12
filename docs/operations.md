# Operations

## Running the stack

**Docker Compose (recommended):**

```bash
cp .env.example .env          # set SECRET_KEY=$(openssl rand -hex 32)
docker compose up --build -d
docker compose exec api python scripts/seed_users.py   # prints generated demo passwords
open http://localhost:8080
```

* Logs: `docker compose logs -f api worker`.
* Scale workers: `docker compose up -d --scale worker=3`. Each container runs `WORKER_CONCURRENCY` threads.
* To use an Ollama on the host, keep `OLLAMA_HOST=http://host.docker.internal:11434`. To run it in the stack instead, use `docker compose --profile ollama up -d`, set `OLLAMA_HOST=http://ollama:11434`, and pull the model with `docker compose exec ollama ollama pull qwen3:4b`.

For running locally without Docker, see the README quick start.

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

## Background jobs

| Process | Command | Notes |
|---|---|---|
| Worker | `celery -A app.celery_app worker --loglevel=INFO` | Threads pool, configured in `celery_app.py`. |
| Beat | `celery -A app.celery_app beat --loglevel=INFO` | Folder scan every `WATCHED_FOLDER_POLL_INTERVAL_SECONDS`; scheduled reports every 60 s. Run exactly one. |

* Delivery is at-least-once (late acks). Tasks are written to be re-runnable: re-processing a document creates a new extraction run.
* Failures retry three times with exponential backoff. The document then ends in `failed`, with `rejection_reason` and an audit entry.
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

## Backups

| Data | Location (Docker) | How |
|---|---|---|
| Database | volume `pgdata` | `docker compose exec postgres pg_dump -U clinical clinical > backup.sql` |
| Files and vector store | volume `appdata` (`/data`) | Snapshot the volume. The vector store can be rebuilt by re-indexing. |
| Broker | volume `redisdata` | Transient; no backup needed. |

## Observability

* Logs are JSON (`structlog`). Each request logs method, URL, status and duration.
* `X-Correlation-ID` is accepted or generated per request, returned in the response, passed to Celery tasks, and stored on audit entries.
* Authorization denials log `authz.access_denied` with user, role and resource, never PHI values.
