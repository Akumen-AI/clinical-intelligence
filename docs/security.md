# Security Model

This document describes what the code enforces today.

| Concern | Source of truth |
|---|---|
| Route-level roles | `backend/app/core/rbac.py` (`RBAC_MATRIX`) |
| Record-level scoping | `backend/app/core/authorization.py` (`AuthorizationService`) |
| Authentication | `backend/app/core/security.py`, `backend/app/api/v1/auth.py` |

## Authentication and sessions

* **Login** (`POST /api/v1/auth/login`, 5 per minute per IP):
  * Credentials are checked with bcrypt. A dummy hash is verified for unknown emails, so response timing does not reveal which accounts exist.
  * Disabled accounts (`users.is_active = false`) get the same generic 401 as a wrong password.
* **Cookies:** `access_token` and `refresh_token` are HttpOnly and `SameSite=Lax`. They are `Secure` unless `COOKIE_SECURE=false`. Tokens are never put in `localStorage` or in URLs.
* **Refresh rotation:**
  * Each refresh token has a `jti` stored in `refresh_tokens` and can be used once.
  * Re-using a rotated token is treated as theft: every refresh token for that user is revoked.
  * Refresh also fails, and revokes the token family, for disabled users.
  * The SPA funnels concurrent 401s into a **single** refresh call (`frontend/src/api/client.js`). Without that, parallel requests would trip reuse detection and log the user out.
* **Per-request revalidation:** `get_current_user` loads the user from the database on every request. Role changes, access-list changes and deactivation therefore take effect immediately, even for unexpired tokens.
* **Bearer header:** `Authorization: Bearer <token>` is accepted as an alternative to the cookie, for scripts and tests.
* **Secret handling:** a missing `SECRET_KEY` is a startup error unless `DEV_MODE=true`. So is the built-in dev secret when not in dev mode.

## Roles

| Role | What it is for |
|---|---|
| `doctor` | Clinical read/write on **assigned** patients (`users.patient_access`); patient Q&A; reports scoped to assigned patients; read-only review queue. |
| `nurse` | Clinical read/write on assigned patients; document intake; **the only role that decides review items** (claim + approve/reject). |
| `hospital_admin` | Global access to clinical records, documents, dashboards and configuration. |
| `department_head` | Department dashboards; **read** on patients who have a visit in one of their `users.department_access` departments; duplicate reconciliation within those departments. |
| `compliance` | Audit log, upload logs, correction-log export, policy uploads. No patient records. |
| `it` | Policy uploads and system configuration. No patient records. |

The frontend mirrors the route-level matrix in `frontend/src/utils/rbac.js` only to hide navigation. The backend is the only enforcement point.

## Record-level rules (`AuthorizationService`)

| Caller | Patients | Documents |
|---|---|---|
| hospital_admin | all | all |
| doctor / nurse | READ and WRITE on ids in `patient_access` | Linked: follow the patient rule. Unlinked: allowed, so they can be reviewed and linked. |
| department_head | READ where the patient has a `Visit` in `department_access`. WRITE only for duplicate merge/ignore. | via patient |
| compliance, it | none | none |

* List endpoints apply the same rules as SQL filters (`get_patient_access_filter`, `get_department_access_filter`), so lists never contain records the caller could not open individually.
* NL reports apply exactly **one** scope per role: doctors and nurses by patient, department heads by department, admins unrestricted.
* The audit log is readable by compliance (and admins) without patient scoping, because that is its purpose.
* A user who registers a new patient while linking a document is granted access to that patient, in the same transaction as the link.
* `backend/tests/test_global_authz_guard.py` walks every patient- and document-scoped route in the OpenAPI schema with a real patient and document. It asserts that a doctor without access is refused.

## Data protection

* Uploaded files are only served through `GET /api/v1/documents/{id}/file`. It checks authorization and sends `Cache-Control: no-store`. There is no public static mount for uploads.
* Uploads are validated by extension, MIME type, magic bytes, size (`MAX_UPLOAD_MB`) and readability. File names are replaced by UUIDs, and `LocalStorageProvider` rejects path traversal.
* Deletion is a retention-safe soft delete. See [operations.md](operations.md#retention-and-deletion).
* The audit log is append-only. No code path updates or deletes entries.

## Concurrency safety

* **Review decisions:**
  * A reviewer claims a document's pending items (`POST /review/documents/{id}/claim`, 15-minute TTL).
  * Others get 409 when they claim or decide those items.
  * Every decision is a conditional `UPDATE ... WHERE version = ?`, so of two simultaneous decisions exactly one wins.
* **Vector store:** FAISS chunk files are written under an exclusive file lock and replaced atomically. Readers reload when the file changes.

## Known gaps

* No CSRF token. Protection relies on `SameSite=Lax` cookies plus JSON request bodies. Keep the UI and API on one origin (Vite proxy, nginx), or add a CSRF token before cross-site deployments.
* No account-management API. Users are created with `backend/scripts/seed_users.py` or directly in the database.
* Rate limits are per process (in-memory slowapi storage). With several API replicas, configure a shared storage backend.
