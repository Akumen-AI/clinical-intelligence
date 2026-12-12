"""Compatibility shim: re-exports the single application engine/session factory.

There is exactly one engine (``app.database.engine``) so that API requests, Celery
tasks and tests all share the same configuration.
"""
from typing import Generator

from sqlalchemy.orm import Session

from app.database import DATABASE_URL, SessionLocal, engine

sync_engine = engine
SyncSessionLocal = SessionLocal


def get_sync_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


get_db = get_sync_db
