# Remediation Status

Status of the platform against the original requirements (BRD functional requirements FR-01 to FR-35) and the remediation backlog. The BRD and SDD are kept in `private_docs/`, which is not versioned.

Last updated: 2026-12-12.

## 1. Architecture as implemented

| Area | Implemented | SDD target | Gap |
|---|---|---|---|
| Database | SQLite (dev) or **PostgreSQL** (Docker) via `DATABASE_URL`; Alembic-managed | PostgreSQL | None for single-host deployments |
| Background jobs | **Celery + Redis** workers and beat (durable, late-ack, retries). Eager in-process mode for dev and tests | Celery | None |
| Vector search | FAISS files on a shared volume, with process-safe locking | pgvector | Multi-host deployments need a shared vector DB |
| File storage | Local filesystem or volume behind `LocalStorageProvider` | MinIO/S3 | Object storage not implemented |
| Deployment | `docker-compose.yml`: postgres, redis, api, worker, beat, nginx (+ optional ollama, prometheus/grafana); `docker-compose.prod.yml` adds Caddy TLS, limits, log rotation | Docker Compose + nginx | Backend image is linux/amd64 only (no working PaddleOCR ARM64 runtime) |
| Auth | HttpOnly cookie sessions, rotating refresh tokens, DB-backed RBAC | Gateway auth service | Audit and auth are in-process, not a separate gateway (see ADRs) |

Details: [architecture.md](architecture.md).

## 2. Remediation backlog

| # | Item | Status | Notes |
|---|---|---|---|
| 1 | Remove public `/uploads` access | **Done** | Files only via the authorized `GET /documents/{id}/file`. |
| 2 | Eliminate query-string bearer tokens | **Done** | |
| 3 | DB-backed authorization and patient-level checks on every path | **Done** | Covered by `test_global_authz_guard.py` (real ids, every scoped route). Department heads scoped by visit department. |
| 4 | Lock down `link-patient` | **Done** | Single transaction, including the creator's access grant. |
| 5 | Notes/completeness/report authorization | **Done** | Reports apply one scope per role. |
| 6 | Remove silent invalid-role fallback | **Done** | |
| 7 | Session/revocation design | **Done** | Rotation, reuse detection; disabled users blocked at login and refresh. See [ADR](decisions/cookie-session-auth.md). |
| 8 | Append-only audit | **Done** | |
| 9 | Retention semantics instead of physical deletion | **Done** | Soft delete. Source file, extraction, corrections and audit are retained; derived records and RAG chunks are withdrawn. No timed purge job (policy decision). |
| 10 | Fix migrations; no startup schema mutation | **Done** | Single head. Works without `PYTHONPATH`, honours `DATABASE_URL`, `alembic check` clean on SQLite and PostgreSQL, startup refuses an out-of-date schema. |
| 11 | Durable jobs instead of web-process `BackgroundTasks` | **Done** | Broker mode publishes to Redis; eager mode is opt-in and reported by `/health/queue`. |
| 12 | Explicit, observable failure states | **Done** | Every pipeline path ends in a terminal status with a reason (`failed`, `pending_review` for no-text scans). Broker outages fail uploads fast (503). Stage-level audit entries. |
| 13 | Handwriting quality | **Partial** | Evaluation harness now uses the real pipeline. The Gemini path is still unmeasured (needs a key), so handwriting fields always go to review. Printed documents: 100% on the synthetic set after four extractor fixes. See [evaluation.md](evaluation.md). |
| 14 | Align with SDD architecture | **Partial** | PostgreSQL, Celery, Docker and nginx done. MinIO and pgvector not done (see §1). |
| 15 | Scheduled reports and terminology normalization | **Done / Partial** | Scheduled reports done: cron schedules, CSV/XLSX/PDF files, owner-scoped API and UI, run history, downloads. Terminology: versioned tables, fuzzy matching and an integrity test (which fixed oxycodone being coded as acetaminophen); still a demo subset with no live terminology service. |
| 16 | Repository hygiene | **Done** | CI (backend, migrations, frontend, Docker), frontend tests, zero-warning lint, pinned dependencies, CONTRIBUTING; one-off scripts and generated artifacts removed from version control. |

### Go-live work (December 2026)

| Item | Status |
|---|---|
| User and access management (API + UI, audited, sessions revoked on disable/role change) | Done |
| First-admin bootstrap, forced password change, password policy | Done |
| Account lockout, 15-minute access tokens, CSRF double submit, UI idle timeout | Done |
| TLS (Caddy) production override; backup, restore and an automated restore drill | Done |
| Prometheus metrics, Grafana dashboard, optional Sentry with PHI scrubbing | Done |
| Stuck-document sweeper; retry for failed / pending_review documents | Done |
| Scanned-document OCR verified in Docker (fixed: subprocess import path; ARM64 Paddle segfault → amd64 image) | Done |
| OCR engine crashes reported as failures instead of "blank scan" | Done |
| Review UX: bulk approve (claim required), J/K navigation, "in review by another user" badge | Done |
| Vector store writes incremental (1.8 s → 0.08 s per write at 10k chunks) | Done |
| Frontend: route code splitting (no chunk over 500 kB), component tests, Playwright end-to-end in CI | Done |

## 3. Requirements matrix

| ID | Requirement | Status | Notes |
|---|---|---|---|
| FR-01 | Multi-format upload / bulk | PASS | Single `MAX_UPLOAD_MB` limit enforced in API, validator and nginx |
| FR-02 | Scanner-folder intake | PARTIAL | Celery beat + Redis lock; runtime-configurable folder. Requires the beat process (not available in eager mode) |
| FR-03 | Image preprocessing | PASS | |
| FR-04 | Reject invalid/corrupt files | PASS | |
| FR-05 | Document classification | PARTIAL | LLM classification; without an LLM a deterministic keyword classifier recognises titled documents (100% on the synthetic printed set) and leaves the rest Unknown |
| FR-06 | Layout detection | PARTIAL | LayoutParser backend optional |
| FR-07 | Key field extraction | PARTIAL | LLM or rule-based; rule-based 100% on the synthetic printed set (not yet measured on real documents) |
| FR-08 | Field confidence | PASS | |
| FR-09 | Handwriting extraction | PARTIAL | See backlog #13 |
| FR-10 | Low-confidence verification routing | PASS | |
| FR-11 | Side-by-side verification | PASS | Claim locking, optimistic concurrency, bulk approve, keyboard navigation |
| FR-12 | Correction feedback logging | PARTIAL | Logged and exportable; no retraining loop |
| FR-13 | Write gate | PASS | |
| FR-14 | Canonical patient record | PARTIAL | |
| FR-15 | Terminology normalization | PARTIAL | Inline codes only ([vocabulary-normalization.md](vocabulary-normalization.md)) |
| FR-16 | Patient timeline | PASS | |
| FR-17 | Duplicate detection / reconciliation | PARTIAL | Heuristic matching; reconciliation is department-scoped for department heads |
| FR-18 | Patient NL query | PARTIAL | Quality depends on configured LLM |
| FR-19 | Patient RAG grounding / citations | PARTIAL | Citations verified against retrieved chunks; retrieval quality depends on the embedding provider |
| FR-20 | Patient authorization | PASS | |
| FR-21 | No-grounded-answer fallback | PARTIAL | Returned when no evidence is found or the LLM is unreachable |
| FR-22 | Conversational follow-up | PARTIAL | |
| FR-23 | Policy chatbot isolation | PARTIAL | Separate scope/table, enforced by tests; same process and database as patient data (no network separation) |
| FR-24 | Policy citations | PARTIAL | |
| FR-25 | Policy re-ingestion | PASS | Atomic scope replacement |
| FR-26 | Doctor dashboard | PASS | |
| FR-27 | Department/hospital dashboards | PARTIAL | |
| FR-28 | Natural-language reports | PARTIAL | |
| FR-29 | Scheduled + on-demand export | PASS | On-demand dashboard export; scheduled reports with cron, CSV/XLSX/PDF, owner scope, run history and downloads |
| FR-30 | RBAC across modules | PASS | Plus admin user and access management |
| FR-31 | AI action audit logging | PASS | |
| FR-32 | Proactive context surfacing | PASS | |
| FR-33 | Documentation completeness | PASS | |
| FR-34 | No diagnosis/treatment suggestions | PARTIAL | Phrase guardrail on notes and labels |
| FR-35 | Level 2/3 prototype | FUTURE | |

## 4. Verification (2026-12-12)

| Check | Result |
|---|---|
| Backend tests | 473 passed, hermetic (temporary DB and storage, no network), about 75 s. No deprecation warnings from project code. |
| Migrations | Single head. Fresh SQLite: `alembic upgrade head` + `alembic check` clean. Fresh PostgreSQL 16: `python -m app.db.migrate` + `alembic check` clean. |
| Frontend | `npm run lint` (0 warnings), 40 vitest tests, `npm run build` (largest chunk 403 kB, loaded only on chart pages) |
| Docker (amd64) | `scripts/smoke_test.sh`: a scanned PNG OCR'd by the worker, fields auto-passed, review conflict, soft delete, audit, deep links. `scripts/restore_drill.sh`: data identical after backup, volume wipe and restore. `scripts/e2e.sh`: Playwright admin onboarding → upload → review → user creation. |
