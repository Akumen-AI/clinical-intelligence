"""Resolve stored document URIs to absolute filesystem paths.

Documents store portable relative URIs such as ``uploads/<id>.pdf``. The ``uploads/``
prefix maps to ``settings.UPLOAD_DIR`` (which may live anywhere, e.g. a Docker volume);
any other relative path is resolved against the backend directory.
"""
import os

from app.config import BACKEND_DIR, settings

UPLOADS_PREFIX = "uploads/"


def resolve_storage_path(uri: str) -> str:
    if not uri:
        return uri
    if os.path.isabs(uri):
        return uri
    normalized = uri.replace("\\", "/")
    if normalized.startswith(UPLOADS_PREFIX):
        return os.path.abspath(os.path.join(settings.UPLOAD_DIR, normalized[len(UPLOADS_PREFIX):]))
    return os.path.abspath(os.path.join(str(BACKEND_DIR), normalized))
