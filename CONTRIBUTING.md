# Contributing

## Setup

See the README quick start. You need Python 3.13 and Node 22.12 or later (CI and Docker use Node 24). Docker is optional; it is required only for the full stack and for testing against PostgreSQL.

## Before you push

```bash
cd backend && python -m pytest -q
cd frontend && npm run lint && npm run check:contrast && npm test && npm run build
```

* **Backend tests are hermetic.** `tests/conftest.py` sets these before importing the app:
  * A temporary database, upload directory and vector store.
  * Unreachable Ollama, Gemini and Redis hosts.
  * Eager Celery.

  A test run must never modify tracked files or your dev database. If `git status` changes after `pytest`, that is a bug.
* **Full stack:** with `docker compose up -d --build` running, `scripts/smoke_test.sh` and `scripts/e2e.sh` exercise the real pipeline and the browser flows. CI runs both, plus `scripts/restore_drill.sh`.
* **Extraction changes:** run `python scripts/evaluate_printed_extraction.py --provider rule` before and after, and do not regress the numbers in `docs/evaluation.md`.
* **Lint runs with `--max-warnings 0`.** Fix hook-dependency warnings properly. For example, use `useCallback`, or read values that must not retrigger an effect through `src/utils/useLatest.js`. Don't suppress the warning.

## Database changes

1. Change the model in `backend/app/models/`.
2. Run `cd backend && alembic revision --autogenerate -m "short description"`.
3. Review the generated file:
   * Use `batch_alter_table` (SQLite).
   * Use portable defaults (`sa.true()`, not `'1'`).
   * No dialect-specific functions in `server_default`.
4. Run `alembic upgrade head && alembic check`. It must print "No new upgrade operations detected".
5. Foreign keys must match the type of the column they reference. Use `GUID` / `String(36)` for string keys and `UserRef` for `users.id`.

The API refuses to start until the database is at head.

## Conventions

* **Background work:** start it from request handlers only through `app.tasks.dispatch.enqueue`. Tasks open their own `SessionLocal()` session.
* **Authorization:** every patient- or document-scoped endpoint must call `AuthorizationService`. `tests/test_global_authz_guard.py` checks this automatically for new routes. New route prefixes need an entry in `RBAC_MATRIX`; otherwise they return 403.
* **Audit:** state changes and PHI access write an audit entry, following [docs/audit-logging.md](docs/audit-logging.md).
* **Configuration:** new settings go in `app/config/__init__.py`, `backend/.env.example` and [docs/configuration.md](docs/configuration.md).
* **Docs:** update `docs/api.md` when you add or change an endpoint.

## Never commit PHI or secrets

* **Data:** only synthetic data may be committed. Never commit real documents, database files, uploads, vector stores, eval reports or exports. `.gitignore` covers these paths; don't force-add them.
* **Secrets:** never commit `.env` files or API keys.
* **Internal specs:** confidential requirement and design documents (BRD/SDD) live in `private_docs/`, which is gitignored. Reference requirement IDs (FR-xx) instead of copying their text.
