"""Bring the database schema to the latest Alembic revision.

    python -m app.db.migrate

* SQLite, or any database that already has an ``alembic_version`` table: runs
  ``alembic upgrade head`` (the full migration chain).
* A brand-new, empty PostgreSQL database: creates the schema from the SQLAlchemy models
  and stamps it at ``head``. The early migration history was written for SQLite only
  (it changes the type of ``users.id`` after other tables reference it), so it cannot be
  replayed on PostgreSQL; every migration added after the current head runs normally.

``alembic check`` (CI) guarantees models and migrations describe the same schema.
"""
import os

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect

BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


def _alembic_config() -> Config:
    return Config(os.path.join(BACKEND_DIR, "alembic.ini"))


def upgrade_database() -> str:
    from app.database import Base, engine
    import app.models  # noqa: F401  (register every table on Base.metadata)

    cfg = _alembic_config()
    tables = set(inspect(engine).get_table_names())
    if engine.dialect.name != "sqlite" and not tables:
        Base.metadata.create_all(engine)
        command.stamp(cfg, "head")
        return "bootstrapped"
    command.upgrade(cfg, "head")
    return "upgraded"


if __name__ == "__main__":
    print(f"Database {upgrade_database()} to head.")
