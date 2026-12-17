# Security Model

This document describes what the code enforces today.

| Concern | Source of truth |
|---|---|
| Route-level roles | `backend/app/core/rbac.py` (`RBAC_MATRIX`) |
| Record-level scoping | `backend/app/core/authorization.py` (`AuthorizationService`) |
| Authentication | `backend/app/core/security.py`, `backend/app/api/v1/auth.py` |
| CSRF | `backend/app/core/csrf.py` |
| Password policy | `backend/app/core/passwords.py` |
| User administration | `backend/app/api/v1/users.py` |

## Authentication and sessions

* **Login** (`POST /api/v1/auth/login`, 5 per minute per IP):
  * Credentials are checked with bcrypt. A dummy hash is verified for unknown emails, so response timing does not reveal which accounts exist.
  * Disabled accounts (`users.is_active = false`) get the same generic 401 as a wrong password.
  * **Lockout:** 5 consecutive wrong passwords (`LOGIN_MAX_FAILED_ATTEMPTS`) lock the account for 15 minutes (`LOGIN_LOCKOUT_MINUTES`). During the lock even the right password gets the same generic 401. Locks are audited (`account_locked`), and admins can clear them.
* **Cookies:**
  * `access_token` (**15 minutes**) and `refresh_token` (7 days) are HttpOnly and `SameSite=Lax`, and `Secure` unless `COOKIE_SECURE=false`.
  * Tokens are never put in `localStorage` or in URLs.
* **CSRF (double submit):**
  * Login and refresh also set a readable `csrf_token` cookie.
  * Every state-changing request authenticated by the session cookie must echo it in `X-CSRF-Token`. A cross-site page can make the browser send cookies but cannot read the token.
  * Exempt: Bearer-authenticated requests, login and refresh.
* **Passwords:**
  * At least 12 characters; not on a common-password list; must not contain the email name; must not be trivially repetitive.
  * Admin-created users and admin resets get a random temporary password with `must_change_password`. Until it is changed, only `/api/v1/auth/*` works and the UI forces the change-password screen.
  * Changing a password ends all other sessions.
* **Idle timeout:** the SPA signs out after 30 minutes without user activity (`VITE_IDLE_TIMEOUT_MINUTES`).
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

Administrators manage accounts at **Users & Access** (`/admin/users`; API `/api/v1/admin/users`):
* create users (one-time temporary password), change roles, disable or enable, set departments;
* grant or revoke individual patients, reset passwords, clear lockouts.

Every change is audited (`user_created`, `user_role_changed`, `user_deactivated`, `patient_access_granted`, ...). Disabling a user or changing their role ends their sessions immediately. Admins cannot demote or disable themselves. The first admin of a new deployment is created with `python scripts/seed_users.py --admin you@hospital.org`.

The frontend mirrors the route-level matrix in `frontend/src/utils/rbac.js` only to hide navigation. The backend is the only enforcement point.

## Record-level rules (`AuthorizationService`)

| Caller | Patients | Documents |
|---|---|---|
| hospital_admin | all | all |
| doctor / nurse | READ and WRITE on ids in `patient_access` | Linked: follow the patient rule. Unlinked: allowed, so they can be reviewed and linked. |
| department_head | READ where the patient has a `Visit` in `department_access`. WRITE only for duplicate merge/ignore. | via patient |
| compliance, it | none | none |

* List endpoints apply the same rules as SQL filters (`get_patient_access_filter`, `get_department_access_filter`), so lists never contain records the caller could not open individually.
* NL and scheduled reports apply exactly **one** scope per role: doctors and nurses by patient, department heads by department, admins unrestricted. Scheduled reports run with the **owner's current** scope, and are deactivated if the owner is disabled.
* The audit log is readable by compliance (and admins) without patient scoping, because that is its purpose.
* A user who registers a new patient while linking a document is granted access to that patient, in the same transaction as the link.
* `backend/tests/test_global_authz_guard.py` walks every patient- and document-scoped route in the OpenAPI schema with a real patient and document. It asserts that a doctor without access is refused.

## Data protection

* Uploaded files are only served through `GET /api/v1/documents/{id}/file`. It checks authorization and sends `Cache-Control: no-store`. There is no public static mount for uploads.
* Uploads are validated by extension, MIME type, magic bytes, size (`MAX_UPLOAD_MB`) and readability. File names are replaced by UUIDs, and `LocalStorageProvider` rejects path traversal.
* Deletion is a retention-safe soft delete. See [operations.md](operations.md#retention-and-deletion).
* The audit log is append-only. No code path updates or deletes entries.
* **Where AI runs:** with `AI_PROVIDER=ollama` (the default) no document content leaves the site. A `GEMINI_API_KEY` on its own changes nothing: Gemini receives text or page images only when `AI_PROVIDER=gemini` or `ALLOW_CLOUD_AI_FALLBACK=true`. The rule lives in one place (`settings.cloud_ai_permitted`), and admins and IT can see the current routing under Settings → System health (`GET /api/v1/health/ai`).

## AI safety gates

* **Trust gate:** no field bypasses review unless the document was classified with confidence at or above the routing threshold. Without an LLM, the deterministic keyword classifier only reports 0.85 for an unambiguous title; otherwise the document is `Unknown` and everything goes to review.
* **Handwriting:** fields read by the Gemini handwriting extractor **always** go to review (`HANDWRITING_AUTO_ACCEPT=false`), because that path's accuracy is unmeasured.
* **Absent fields** are not queued for review (there is nothing to verify). Missing documentation is surfaced by the completeness check.

## Concurrency safety

* **Review decisions:**
  * A reviewer claims a document's pending items (`POST /review/documents/{id}/claim`, 15-minute TTL).
  * Others get 409 when they claim or decide those items.
  * Every decision is a conditional `UPDATE ... WHERE version = ?`, so of two simultaneous decisions exactly one wins.
* **Vector store:** FAISS chunk files are written under an exclusive file lock and replaced atomically. Readers reload when the file changes.

## Known gaps

* No multi-factor authentication and no self-service "forgot password" (resets go through an admin).
* Rate limits are per process (in-memory slowapi storage). With several API replicas, configure a shared storage backend.
