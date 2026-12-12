"""CSRF protection for cookie-authenticated requests (double-submit token).

Login and refresh set a readable ``csrf_token`` cookie next to the HttpOnly session
cookies. A state-changing request that authenticates **with the session cookie** must
echo it in the ``X-CSRF-Token`` header. A cross-site page can make the browser send the
cookie but cannot read it, so it cannot forge the header.

Not checked:
* safe methods (GET, HEAD, OPTIONS);
* requests carrying ``Authorization: Bearer`` (no ambient credential; scripts, tests);
* requests without a session cookie (they are rejected as unauthenticated anyway);
* login and refresh (no session yet / only rotates tokens, response unreadable cross-site).
"""
import hmac

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

SAFE_METHODS = {"GET", "HEAD", "OPTIONS", "TRACE"}
EXEMPT_PATHS = {"/api/v1/auth/login", "/api/v1/auth/refresh"}
CSRF_COOKIE = "csrf_token"
CSRF_HEADER = "x-csrf-token"


class CSRFMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        if (
            request.method not in SAFE_METHODS
            and request.url.path not in EXEMPT_PATHS
            and not request.headers.get("authorization")
            and request.cookies.get("access_token")
        ):
            expected = request.cookies.get(CSRF_COOKIE, "")
            supplied = request.headers.get(CSRF_HEADER, "")
            if not expected or not hmac.compare_digest(expected, supplied):
                return JSONResponse(status_code=403, content={"detail": "CSRF token missing or invalid"})
        return await call_next(request)
