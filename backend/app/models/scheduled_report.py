import uuid
from sqlalchemy import Boolean, Column, DateTime, String
from sqlalchemy import JSON

from app.database import Base


class ScheduledReport(Base):
    __tablename__ = "scheduled_reports"

    # Generated in Python (the SQLite-only randomblob() server default broke PostgreSQL).
    id = Column(String, primary_key=True, default=lambda: uuid.uuid4().hex)
    user_id = Column(String, index=True)
    report_definition = Column(JSON, nullable=False)
    schedule = Column(String, nullable=False)
    output_format = Column(String, nullable=False)
    destination = Column(String, nullable=False)
    is_active = Column(Boolean, default=True)
    last_run_at = Column(DateTime, nullable=True)
    next_run_at = Column(DateTime, nullable=True)
    failure_state = Column(String, nullable=True)
