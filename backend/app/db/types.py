"""Portable column types for identifiers."""
import uuid

from sqlalchemy import String, TypeDecorator
from sqlalchemy.dialects import postgresql


class UserRef(TypeDecorator):
    """A reference to ``users.id``.

    ``users.id`` is a native UUID on PostgreSQL, so a foreign key to it must be UUID
    there; on SQLite it is stored as text. Accepts ``uuid.UUID`` or ``str`` values and
    returns ``uuid.UUID``.
    """

    impl = String(36)
    cache_ok = True

    def load_dialect_impl(self, dialect):
        if dialect.name == "postgresql":
            return dialect.type_descriptor(postgresql.UUID(as_uuid=True))
        return dialect.type_descriptor(String(36))

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if dialect.name == "postgresql":
            return value if isinstance(value, uuid.UUID) else uuid.UUID(str(value))
        return str(value)

    def process_result_value(self, value, dialect):
        if value is None or isinstance(value, uuid.UUID):
            return value
        try:
            return uuid.UUID(str(value))
        except ValueError:
            return value
