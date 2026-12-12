# API Reference

The backend is a FastAPI application. Interactive documentation is generated from the code:

| URL | What |
|---|---|
| `/docs` | Swagger UI (try requests in the browser) |
| `/redoc` | ReDoc |
| `/openapi.json` | Machine-readable schema |

In development these are at `http://localhost:8000/docs`. Behind nginx (Docker) they are proxied at `http://localhost:8080/docs`.

## Authentication

* `POST /api/v1/auth/login` with `{"email", "password"}` sets two **HttpOnly** cookies, `access_token` (24 h) and `refresh_token` (7 days). Both are `SameSite=Lax`. They are `Secure` unless `COOKIE_SECURE=false`.
* Browsers send the cookies automatically; the SPA uses `withCredentials`. Scripts may instead send `Authorization: Bearer <access token>`.
* `POST /api/v1/auth/refresh` rotates the refresh token: each one is single-use. Presenting an already-used refresh token revokes **all** of that user's sessions (reuse detection).
* Every request re-loads the user from the database, so role changes and deactivation (`is_active = false`) apply immediately. Disabled users cannot log in or refresh.
* Tokens are never accepted in the query string.

## Authorization

Two layers apply to every `/api/v1` route except auth and health:

1. **Role check:** `RBAC_MATRIX` in `backend/app/core/rbac.py` maps route prefixes and methods to roles. Unmapped routes return 403.
2. **Record check:** `AuthorizationService` in `backend/app/core/authorization.py` decides *which* patients and documents the caller may touch. See [security.md](security.md).

The **Roles** column below is the role check. Endpoints that take a patient or document id also apply the record check.

## Conventions

* Errors are JSON, `{"detail": "..."}`. Validation errors (422) return a list of field errors.
* Every response carries `X-Correlation-ID`. Send your own to correlate logs.
* Rate limits (per client IP) answer **429** when exceeded.
* List endpoints use either `skip`/`limit` with an `X-Total-Count` header, or `page`/`page_size` with `total` in the body (review queue, canonical records).

## Endpoints


### Health

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/health` | public | Health |
| GET | `/api/v1/health/liveness` | public | Liveness |
| GET | `/api/v1/health/queue` | public | Reports `mode`: `eager` or `broker`. |
| GET | `/api/v1/health/readiness` | public | 503 when the database is unreachable. |

### Auth

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/api/v1/auth/login` | public | Rate limit 5/min. |
| POST | `/api/v1/auth/logout` | public | Logout |
| GET | `/api/v1/auth/me` | any signed-in user | Get Me |
| POST | `/api/v1/auth/refresh` | public | Refresh |

### Documents & intake

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/documents` | doctor, hospital_admin, nurse | `skip`/`limit` (max 500); total in `X-Total-Count`. |
| DELETE | `/api/v1/documents` | doctor, hospital_admin, nurse | Handler further restricts to `hospital_admin`. Soft-deletes all documents. |
| GET | `/api/v1/documents/config/watched-folder` | hospital_admin | Get Watched Folder Config |
| PUT | `/api/v1/documents/config/watched-folder` | hospital_admin | Update Watched Folder Config |
| POST | `/api/v1/documents/upload` | doctor, hospital_admin, nurse | Rate limit 10/min. 503 (document marked `failed`) if the job queue is unavailable. |
| GET | `/api/v1/documents/upload-logs` | compliance, hospital_admin | Get Upload Logs |
| GET | `/api/v1/documents/{document_id}` | doctor, hospital_admin, nurse | Get Document |
| DELETE | `/api/v1/documents/{document_id}` | doctor, hospital_admin, nurse | Soft delete (see [operations](operations.md#retention-and-deletion)). Doctors/nurses only for unlinked documents. |
| POST | `/api/v1/documents/{document_id}/extract` | nurse | Trigger key field extraction |
| GET | `/api/v1/documents/{document_id}/fields` | doctor, hospital_admin, nurse | Get extracted clinical fields |
| GET | `/api/v1/documents/{document_id}/file` | doctor, hospital_admin, nurse | Streams the original file with `no-store` caching. Not listed in OpenAPI. |
| GET | `/api/v1/documents/{document_id}/job-status` | doctor, hospital_admin, nurse | Get Document Job Status |
| GET | `/api/v1/documents/{document_id}/layout` | doctor, hospital_admin, nurse | Get Layout Regions |
| POST | `/api/v1/documents/{document_id}/link-patient` | doctor, hospital_admin, nurse | Link Patient |
| GET | `/api/v1/documents/{document_id}/status` | doctor, hospital_admin, nurse | Get Document Status |

### Review queue

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/review/config/threshold` | doctor, hospital_admin, nurse | Get active confidence routing threshold |
| PUT | `/api/v1/review/config/threshold` | hospital_admin | Update confidence routing threshold |
| POST | `/api/v1/review/documents/{document_id}/claim` | nurse | 409 if another reviewer holds a live claim (15 min TTL). |
| DELETE | `/api/v1/review/documents/{document_id}/claim` | nurse | Release the current reviewer's claim on a document |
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
| POST | `/api/v1/rag/query` | doctor, hospital_admin, nurse | Rag Query |

### Patient RAG & context

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/context-panel/{patient_id}` | doctor, hospital_admin, nurse | Get Context Panel Route |

### Duplicates

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/duplicates` | department_head, doctor, hospital_admin, nurse | List Duplicate Flags |
| POST | `/api/v1/duplicates/scan` | department_head, hospital_admin | Trigger Duplicate Scan |
| POST | `/api/v1/duplicates/{flag_id}/ignore` | department_head, hospital_admin | Ignore Duplicate Flag |
| POST | `/api/v1/duplicates/{flag_id}/merge` | department_head, hospital_admin | Merge Duplicate Patients |

### Completeness

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/api/v1/completeness/check` | department_head, doctor, hospital_admin | Check Completeness |
| GET | `/api/v1/completeness/settings/{department_id}` | department_head, hospital_admin | Get Department Setting |
| PUT | `/api/v1/completeness/settings/{department_id}` | department_head, hospital_admin | Update Department Setting |

### Dashboards

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/dashboards/department` | department_head, hospital_admin | Department Dashboard |
| GET | `/api/v1/dashboards/hospital` | department_head, hospital_admin | Handler rejects `department_head` (hospital-wide view). |
| GET | `/api/v1/dashboards/hospital/export` | department_head, hospital_admin | Department heads must pass their own `department`. |
| GET | `/api/v1/dashboards/patient/{patient_id}` | doctor, hospital_admin | Get Patient Dashboard |

### Reports

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/api/v1/reports/generate` | doctor, hospital_admin | Rate limit 5/min. |

### Policy chatbot

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/api/v1/policy-chat` | doctor, hospital_admin, nurse | Rate limit 20/min. |
| GET | `/api/v1/policy-chat/source/{filename}` | doctor, hospital_admin, nurse | Not listed in OpenAPI. |
| POST | `/api/v1/policy-chat/upload` | compliance, hospital_admin, it | Upload Policy Documents |

### Correction logs

| Method | Path | Roles | Notes |
|---|---|---|---|
| POST | `/api/v1/correction-logs/` | compliance, hospital_admin | Log one correction |
| GET | `/api/v1/correction-logs/document/{document_id}` | compliance, hospital_admin | Fetch all logs for a document |
| GET | `/api/v1/correction-logs/export/retraining` | compliance, hospital_admin | Trigger PHI-safe export (GET variant) |
| POST | `/api/v1/correction-logs/export/retraining` | compliance, hospital_admin | Trigger PHI-safe export |
| GET | `/api/v1/correction-logs/{log_id}` | compliance, hospital_admin | Fetch single log |

### Audit log

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/api/v1/audit-log` | compliance | Get Audit Logs |
| GET | `/api/v1/audit-log/patient/{id}` | compliance | Get Patient Audit Logs |

### Other

| Method | Path | Roles | Notes |
|---|---|---|---|
| GET | `/` | public | Service banner |
| GET | `/ui`, `/ui/*` | public | Built SPA (when `frontend` was built into `backend/app/static`). Client routes fall back to `index.html`. |
