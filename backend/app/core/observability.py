"""Metrics (Prometheus) and optional error tracking (Sentry).

``GET /metrics`` is served by the API but **not** proxied by nginx, so it is reachable
only inside the deployment network (Prometheus scrapes ``api:8000/metrics``).

Operational gauges are computed from the database at scrape time, so they are correct
no matter which process (API or Celery worker) did the work.
"""
import time
from datetime import datetime, timedelta, timezone

import structlog
from prometheus_client import CONTENT_TYPE_LATEST, CollectorRegistry, Counter, Histogram, generate_latest
from prometheus_client.core import GaugeMetricFamily
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import Response

log = structlog.get_logger(__name__)

REGISTRY = CollectorRegistry()

HTTP_REQUESTS = Counter(
    "clinical_http_requests_total", "HTTP requests", ["method", "route", "status"], registry=REGISTRY
)
HTTP_LATENCY = Histogram(
    "clinical_http_request_duration_seconds", "HTTP request latency", ["method", "route"], registry=REGISTRY,
    buckets=(0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30),
)


class PlatformCollector:
    """Database-derived gauges, evaluated on every scrape."""

    def describe(self):
        # Declared empty so registration never runs collect() (no DB access at import time).
        return []

    def collect(self):
        import app.database as database
        from sqlalchemy import func
        from app.models.document import Document
        from app.models.pending_review import PendingReview, ReviewStatus

        db = database.SessionLocal()
        try:
            by_status = GaugeMetricFamily("clinical_documents", "Active documents by pipeline status", labels=["status"])
            for status, count in db.query(Document.status, func.count()).group_by(Document.status).all():
                by_status.add_metric([str(getattr(status, "value", status))], count)
            yield by_status

            day_ago = (datetime.now(timezone.utc) - timedelta(hours=24)).replace(tzinfo=None)
            failed = db.query(func.count(Document.document_id)).filter(
                Document.status == "failed", func.coalesce(Document.updated_at, Document.uploaded_at) >= day_ago
            ).scalar()
            yield GaugeMetricFamily("clinical_documents_failed_24h", "Documents that failed in the last 24h", value=failed or 0)

            pending = db.query(PendingReview).filter(PendingReview.status == ReviewStatus.PENDING)
            yield GaugeMetricFamily("clinical_review_backlog", "Pending review items", value=pending.count())
            oldest = db.query(func.min(PendingReview.created_at)).filter(PendingReview.status == ReviewStatus.PENDING).scalar()
            age = 0.0
            if oldest is not None:
                oldest = oldest if oldest.tzinfo else oldest.replace(tzinfo=timezone.utc)
                age = (datetime.now(timezone.utc) - oldest).total_seconds()
            yield GaugeMetricFamily("clinical_review_oldest_pending_seconds", "Age of the oldest pending review item", value=age)
        except Exception as exc:  # never break the scrape
            log.error("metrics.collect_failed", error=str(exc))
        finally:
            db.close()

        from app.celery_app import is_eager
        if not is_eager():
            try:
                import redis
                from app.config import settings
                depth = redis.Redis.from_url(settings.CELERY_BROKER_URL, socket_connect_timeout=1).llen("celery")
                yield GaugeMetricFamily("clinical_queue_depth", "Jobs waiting in the Celery queue", value=depth)
            except Exception:
                yield GaugeMetricFamily("clinical_queue_up", "1 if the broker is reachable", value=0)


REGISTRY.register(PlatformCollector())


def route_template(request) -> str:
    """Full route template, e.g. /api/v1/documents/{document_id}.

    Built from the real path by swapping path-parameter values for ``{name}``. (With
    lazily included routers, ``scope["route"].path`` lacks the mount prefix.)
    """
    if request.scope.get("route") is None:
        return "unmatched"
    import re
    path = request.url.path
    params = request.scope.get("path_params") or {}
    # Longest values first so multi-segment {x:path} params are replaced whole.
    for name, value in sorted(params.items(), key=lambda kv: -len(str(kv[1]))):
        value = str(value)
        if value:
            path = re.sub(r"(?<=/)" + re.escape(value) + r"(?=/|$)", "{" + name + "}", path, count=1)
    return path


class MetricsMiddleware(BaseHTTPMiddleware):
    """Counts and times requests by route *template* (never raw paths: no ids/PHI in labels)."""

    async def dispatch(self, request, call_next):
        start = time.perf_counter()
        response = await call_next(request)
        template = route_template(request)
        if template != "/metrics":
            HTTP_REQUESTS.labels(request.method, template, str(response.status_code)).inc()
            HTTP_LATENCY.labels(request.method, template).observe(time.perf_counter() - start)
        return response


def metrics_response() -> Response:
    return Response(generate_latest(REGISTRY), media_type=CONTENT_TYPE_LATEST)


def _scrub(event, hint):
    """Sentry: drop anything that could carry PHI (bodies, query strings, cookies, headers)."""
    request = event.get("request") or {}
    for key in ("data", "query_string", "cookies", "headers"):
        request.pop(key, None)
    event["request"] = request
    event.pop("user", None)
    return event


def init_error_tracking(dsn: str, environment: str) -> None:
    if not dsn:
        return
    import sentry_sdk
    sentry_sdk.init(
        dsn=dsn,
        environment=environment,
        send_default_pii=False,
        max_request_body_size="never",
        include_local_variables=False,  # locals may hold extracted clinical text
        before_send=_scrub,
        traces_sample_rate=0.0,
    )
    log.info("sentry.enabled", environment=environment)
