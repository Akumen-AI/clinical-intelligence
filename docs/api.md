# API Reference

The backend is a FastAPI application; interactive documentation is generated from the code:

| URL | What |
|---|---|
| `/docs` | Swagger UI |
| `/redoc` | ReDoc |
| `/openapi.json` | Machine-readable schema |
| `/metrics` | Prometheus metrics. **Internal only:** not proxied by nginx. |

In development these are at `http://localhost:8000/...`; behind nginx (Docker) at `http://localhost:8080/...` (except `/metrics`).

## Authentication

* `POST /api/v1/auth/login` sets three cookies:
  * `access_token` (HttpOnly, **15 min**)
  * `refresh_token` (HttpOnly, 7 days)
  * `csrf_token` (readable by JavaScript)

  All three are `SameSite=Lax`, and `Secure` unless `COOKIE_SECURE=false`.
* **CSRF:** state-changing requests authenticated by the cookie must send `X-CSRF-Token` equal to the `csrf_token` cookie; otherwise the server answers 403. The SPA does this automatically. Requests that use `Authorization: Bearer <access token>` (scripts) are not subject to the check.
* **Refresh:** `POST /api/v1/auth/refresh` rotates the refresh token (single use). Re-using an old one revokes all of the user's sessions.
* **Live user checks:** every request re-loads the user. Role changes, access changes and deactivation apply immediately.
* **Forced password change:** users with `must_change_password` (new accounts, admin resets) can only call `/api/v1/auth/*` until they change it. Anything else returns 403 `Password change required`.

## Authorization

Every `/api/v1` route except auth and health passes two checks:
1. **Role:** `RBAC_MATRIX` in `backend/app/core/rbac.py`. Routes with no mapping return 403.
2. **Record:** `AuthorizationService` in `backend/app/core/authorization.py`, which decides which patients and documents the caller may touch. See [security.md](security.md).

The **Roles** column below is the role check. Routes that take a patient or document id also apply the record check.

## Conventions

* Errors are JSON `{"detail": "..."}`. Validation errors (422) list the offending fields.
* Every response has an `X-Correlation-ID` header; send your own to correlate logs.
* Exceeding a rate limit (per client IP) returns **429**.
* Lists paginate either with `skip`/`limit` plus an `X-Total-Count` header, or with `page`/`page_size` plus `total` in the body.

## Endpoints

### Health

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/health` | public | Health |
| GET | `/api/v1/health/ai` | hospital_admin, it | Where document AI runs: provider, local model reachable, whether content may go to Gemini (`cloud_permitted`). Never returns the key. |
| GET | `/api/v1/health/liveness` | public | Liveness |
| GET | `/api/v1/health/queue` | public | Reports `mode`: `eager` or `broker`. |
| GET | `/api/v1/health/readiness` | public | 503 when the database is unreachable. |

### Auth

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/api/v1/auth/change-password` | any signed-in user | Current password required; policy enforced (422). Ends all other sessions. |
| POST | `/api/v1/auth/login` | public | Rate limit 5/min. Generic 401 for wrong password, disabled or locked account. 5 failures lock the account for 15 min. |
| POST | `/api/v1/auth/logout` | public | Logout |
| GET | `/api/v1/auth/me` | any signed-in user | Includes `must_change_password`. |
| POST | `/api/v1/auth/refresh` | public | Refresh |

### User administration

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/admin/users` | hospital_admin | `search`, `role`, `skip`/`limit`; total in `X-Total-Count`. |
| POST | `/api/v1/admin/users` | hospital_admin | Returns a one-time `temporary_password`; the user must change it at first login. |
| GET | `/api/v1/admin/users/{user_id}` | hospital_admin | Get User |
| PATCH | `/api/v1/admin/users/{user_id}` | hospital_admin | Role / `is_active` / `department_access`. Role change or disable ends the user's sessions. Admins cannot demote or disable themselves. |
| DELETE | `/api/v1/admin/users/{user_id}/patients/{patient_id}` | hospital_admin | Revoke Patient Access |
| POST | `/api/v1/admin/users/{user_id}/patients/{patient_id}` | hospital_admin | Grant Patient Access |
| POST | `/api/v1/admin/users/{user_id}/reset-password` | hospital_admin | New temporary password; sessions revoked. |
| POST | `/api/v1/admin/users/{user_id}/unlock` | hospital_admin | Unlock User |

### Documents & intake

| Method | Path | Roles | Notes |
|---|---|---|---|
| DELETE | `/api/v1/documents` | doctor, hospital_admin, nurse | Handler further restricts to `hospital_admin`. Soft-deletes all documents. |
| GET | `/api/v1/documents` | doctor, hospital_admin, nurse | `skip`/`limit` (max 500); total in `X-Total-Count`. Items include `rejection_reason`. |
| GET | `/api/v1/documents/config/watched-folder` | hospital_admin | Get Watched Folder Config |
| PUT | `/api/v1/documents/config/watched-folder` | hospital_admin | Update Watched Folder Config |
| POST | `/api/v1/documents/upload` | doctor, hospital_admin, nurse | Rate limit 10/min. 503 (document marked `failed`) if the job queue is unavailable. |
| GET | `/api/v1/documents/upload-logs` | compliance, hospital_admin | Every upload attempt. Filters: `status` (ACCEPTED, REJECTED), `filename`, `skip`/`limit`. |
| DELETE | `/api/v1/documents/{document_id}` | doctor, hospital_admin, nurse | Soft delete (see [operations](operations.md#retention-and-deletion)). Doctors/nurses only for unlinked documents. |
| GET | `/api/v1/documents/{document_id}` | doctor, hospital_admin, nurse | Get Document |
| POST | `/api/v1/documents/{document_id}/extract` | nurse | Trigger key field extraction |
| GET | `/api/v1/documents/{document_id}/fields` | doctor, hospital_admin, nurse | Get extracted clinical fields |
| GET | `/api/v1/documents/{document_id}/file` | doctor, hospital_admin, nurse | Streams the original file with `no-store` caching. Not listed in OpenAPI. |
| GET | `/api/v1/documents/{document_id}/job-status` | doctor, hospital_admin, nurse | Get Document Job Status |
| GET | `/api/v1/documents/{document_id}/layout` | doctor, hospital_admin, nurse | Get Layout Regions |
| POST | `/api/v1/documents/{document_id}/link-patient` | doctor, hospital_admin, nurse | Link Patient |
| GET | `/api/v1/documents/{document_id}/page` | doctor, hospital_admin, nurse | Page 1 as JPEG, for showing where a value was read. 415 for text documents. Not listed in OpenAPI. |
| POST | `/api/v1/documents/{document_id}/reprocess` | hospital_admin, nurse | Only from `failed` / `pending_review` (else 409). Withdraws the superseded run's pending review items. |
| GET | `/api/v1/documents/{document_id}/status` | doctor, hospital_admin, nurse | Get Document Status |

### Review queue

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/review/config/threshold` | doctor, hospital_admin, nurse | Get active confidence routing threshold |
| PUT | `/api/v1/review/config/threshold` | hospital_admin | Update confidence routing threshold |
| POST | `/api/v1/review/documents/{document_id}/approve-all` | nurse | Requires the claim. `min_confidence` 0.5–1.0. Never approves patient assignment; returns `approved` and `skipped` with reasons. |
| DELETE | `/api/v1/review/documents/{document_id}/claim` | nurse | Release the current reviewer's claim on a document |
| POST | `/api/v1/review/documents/{document_id}/claim` | nurse | 409 if another reviewer holds a live claim (15 min TTL). |
| GET | `/api/v1/review/pending` | doctor, hospital_admin, nurse | Get paginated list of pending review fields |
| PATCH | `/api/v1/review/pending/{review_id}` | nurse | 409 if claimed by someone else or changed concurrently. |
| GET | `/api/v1/review/pending/{review_id}/context` | doctor, hospital_admin, nurse | Get enriched review item with document and bounding box context |
| GET | `/api/v1/review/pending/{review_id}/image` | doctor, hospital_admin, nurse | Get document image region for a pending review field |

### Patients

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/patients` | doctor, hospital_admin, nurse | `search`, `skip`/`limit` (max 500); total in `X-Total-Count`. |
| POST | `/api/v1/patients` | doctor, hospital_admin, nurse | Create Patient |
| GET | `/api/v1/patients/next-mrn` | doctor, hospital_admin, nurse | Get Next Mrn |
| GET | `/api/v1/patients/{patient_id}` | doctor, hospital_admin, nurse | Get Patient |
| PATCH | `/api/v1/patients/{patient_id}` | doctor, hospital_admin, nurse | Update Patient |
| POST | `/api/v1/patients/{patient_id}/ask` | doctor | Rate limit 20/min. |
| GET | `/api/v1/patients/{patient_id}/context-panel` | doctor, hospital_admin, nurse | Get Context Panel |
| GET | `/api/v1/patients/{patient_id}/records` | doctor, hospital_admin, nurse | Get Patient Records |
| GET | `/api/v1/patients/{patient_id}/sources/{field_id}` | doctor, hospital_admin, nurse | Where a value came from: document, page region, who verified it. |

### Timeline

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/timeline` | doctor, hospital_admin, nurse | Get Timeline |
| GET | `/api/v1/timeline/{document_id}` | doctor, hospital_admin, nurse | Get Timeline Event |

### Canonical records

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/canonical-records` | doctor, hospital_admin, nurse | List canonical patient records with optional filters |
| GET | `/api/v1/canonical-records/{record_id}` | doctor, hospital_admin, nurse | Get a single canonical record by ID |

### Notes

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/api/v1/notes` | doctor, nurse | Add Note |
| GET | `/api/v1/notes/{patient_id}` | department_head, doctor, hospital_admin, nurse | Department heads: patients with a visit in their departments. |

### Patient RAG & context

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/context-panel/{patient_id}` | doctor, hospital_admin, nurse | Get Context Panel Route |
| POST | `/api/v1/rag/query` | doctor, hospital_admin, nurse | Rag Query |

### Duplicates

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/duplicates` | department_head, doctor, hospital_admin, nurse | List Duplicate Flags |
| POST | `/api/v1/duplicates/scan` | department_head, hospital_admin | Trigger Duplicate Scan |
| GET | `/api/v1/duplicates/{flag_id}` | department_head, doctor, hospital_admin, nurse | Both records side by side, field comparison, and what a merge would move. Needs read access to both patients. Never reads diagnoses. |
| POST | `/api/v1/duplicates/{flag_id}/ignore` | department_head, hospital_admin | Mark as two different people; optional `reason` is audited. 409 if the pair was already resolved. |
| POST | `/api/v1/duplicates/{flag_id}/merge` | department_head, hospital_admin | Moves documents and clinical entries (never diagnoses) to `keep_patient_id`. 409 if the pair was already resolved. |

### Completeness

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/api/v1/completeness/check` | department_head, doctor, hospital_admin | Check Completeness |
| GET | `/api/v1/completeness/checklists` | department_head, doctor, hospital_admin | Checklist items per complaint type (labels only). |
| GET | `/api/v1/completeness/overview` | department_head, hospital_admin | `department`, `complaint_type`. Gaps per patient (first 200), where documented items came from, and items most often missing. Heads: own departments only. |
| PUT | `/api/v1/completeness/settings` | department_head, hospital_admin | Turn gap flagging on or off by department name. Heads: own departments only. Audited. |
| GET | `/api/v1/completeness/settings/{department_id}` | department_head, hospital_admin | Get Department Setting |
| PUT | `/api/v1/completeness/settings/{department_id}` | department_head, hospital_admin | Update Department Setting |

### Dashboards

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/dashboards/beds` | department_head, hospital_admin | Staffed beds used for occupancy: `{hospital, departments}`. |
| PUT | `/api/v1/dashboards/beds` | department_head, hospital_admin | Handler restricts to `hospital_admin`. Replaces all numbers (1–100000; null or omitted = not set). Audited with before and after. |
| GET | `/api/v1/dashboards/department` | department_head, hospital_admin | Department Dashboard |
| GET | `/api/v1/dashboards/departments` | department_head, hospital_admin | Departments the caller may filter by; `can_view_all` for the hospital-wide view. |
| GET | `/api/v1/dashboards/hospital` | department_head, hospital_admin | Handler rejects `department_head` (hospital-wide view). |
| GET | `/api/v1/dashboards/hospital/export` | department_head, hospital_admin | Export Hospital Dashboard |
| GET | `/api/v1/dashboards/patient/{patient_id}` | doctor, hospital_admin | Get Patient Dashboard |

### Reports

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/api/v1/reports/generate` | department_head, doctor, hospital_admin | Rate limit 5/min. Scoped per role: doctors by assigned patients, department heads by department. |
| POST | `/api/v1/reports/run` | department_head, doctor, hospital_admin | A report from explicit filters (after editing the interpreted plan). Rate limit 20/min. Audited. |
| GET | `/api/v1/reports/runs` | department_head, doctor, hospital_admin | List Runs |
| GET | `/api/v1/reports/runs/{run_id}/file` | department_head, doctor, hospital_admin | Download a generated report (owner or admin; 404 otherwise). Audited. |
| GET | `/api/v1/reports/schedules` | department_head, doctor, hospital_admin | Own schedules (admins: all). Runs use the owner's current access scope. |
| POST | `/api/v1/reports/schedules` | department_head, doctor, hospital_admin | 5-field cron (UTC), at most hourly; filters allowlisted; formats csv/xlsx/pdf. |
| DELETE | `/api/v1/reports/schedules/{schedule_id}` | department_head, doctor, hospital_admin | Delete Schedule |
| PATCH | `/api/v1/reports/schedules/{schedule_id}` | department_head, doctor, hospital_admin | Update Schedule |
| POST | `/api/v1/reports/schedules/{schedule_id}/run` | department_head, doctor, hospital_admin | Run now without shifting the schedule. |

### Policy chatbot

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/api/v1/policy-chat` | doctor, hospital_admin, nurse | Rate limit 20/min. |
| GET | `/api/v1/policy-chat/documents` | compliance, doctor, hospital_admin, it, nurse | The policy library: title, size, sections searchable, `index_outdated` (rebuild needed). |
| POST | `/api/v1/policy-chat/reindex` | compliance, hospital_admin, it | Rebuild the policy index, one passage per section. Audited. |
| GET | `/api/v1/policy-chat/source/{filename}` | doctor, hospital_admin, nurse | Not listed in OpenAPI. |
| POST | `/api/v1/policy-chat/upload` | compliance, hospital_admin, it | Upload Policy Documents |

### Correction logs

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/correction-logs` | compliance, hospital_admin | Filters: `action`, `field_name`, dates, `reviewer_id`, `exported`. Values and notes only for roles with patient access (`values_visible`). |
| POST | `/api/v1/correction-logs/` | compliance, hospital_admin | Log one correction |
| GET | `/api/v1/correction-logs/document/{document_id}` | compliance, hospital_admin | Fetch all logs for a document |
| GET | `/api/v1/correction-logs/export/retraining` | compliance, hospital_admin | Trigger PHI-safe export (GET variant) |
| POST | `/api/v1/correction-logs/export/retraining` | compliance, hospital_admin | Trigger PHI-safe export |
| GET | `/api/v1/correction-logs/summary` | compliance, hospital_admin | Counts by decision and how many await the retraining export. |
| GET | `/api/v1/correction-logs/{log_id}` | compliance, hospital_admin | Fetch single log |

### Audit log

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/audit-log` | compliance | Filters: `actor_user_id`, `action_type`, `patient_id`, dates, `skip`/`limit`. Each event names the actor (`actor_email`, `actor_role`). |
| GET | `/api/v1/audit-log/actions` | compliance | Every recorded action type, for filtering. |
| GET | `/api/v1/audit-log/actors` | compliance | Everyone who appears in the log, with email and role. |
| GET | `/api/v1/audit-log/patient/{id}` | compliance | Get Patient Audit Logs |

### Other

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/` | public | Service banner |
| GET | `/metrics` | internal network | Prometheus metrics (not proxied by nginx) |
| GET | `/ui`, `/ui/*` | public | Built SPA when served by FastAPI; client routes fall back to `index.html`. |
