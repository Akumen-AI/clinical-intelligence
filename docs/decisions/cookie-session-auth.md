# ADR: Cookie-based sessions with rotating refresh tokens

## Context
The first version stored JWTs in `localStorage`, accepted `?token=` query parameters (which leak into logs and browser history), and trusted role claims inside the token. Refresh tokens could be replayed indefinitely.

## Decision
* Access and refresh tokens are issued as **HttpOnly, SameSite=Lax** cookies. `Secure` is the default, configurable with `COOKIE_SECURE`. JavaScript never sees them.
* The access token carries only the user id (`sub`). Role, patient access, department access and `is_active` are **loaded from the database on every request**.
* Refresh tokens carry a `jti` recorded in `refresh_tokens`. Each one is single-use (rotation). Presenting a used token revokes all of the user's refresh tokens (reuse detection).
* Query-string tokens are not accepted. `Authorization: Bearer` remains accepted for scripts and tests.
* Login is rate-limited (5/min/IP), and timing is equalized for unknown accounts.

## Consequences
* The SPA must send credentials (`withCredentials`), and must make **one** refresh call for all concurrent 401s. See `frontend/src/api/client.js`.
* UI and API should share an origin (Vite proxy in dev, nginx in Docker). Cross-origin deployments need `CORS_ORIGINS`, and a CSRF token should be added (see [security.md](../security.md#known-gaps)).
* Revocation is immediate for refresh tokens and for user changes (role, access, `is_active`). Access tokens still verify until they expire, but every request re-checks the user.
