import uuid
from datetime import datetime, timezone

from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, Text

from app.database import Base


class ReportRun(Base):
    """One execution of a scheduled report, with the generated file."""

    __tablename__ = "report_runs"

    id = Column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    schedule_id = Column(String, ForeignKey("scheduled_reports.id", ondelete="CASCADE"), nullable=False, index=True)
    status = Column(String(20), nullable=False)  # success | failed
    output_format = Column(String(10), nullable=False)
    file_uri = Column(String(500), nullable=True)  # uploads/reports/<id>.<ext>
    row_count = Column(Integer, nullable=True)
    error = Column(Text, nullable=True)
    created_at = Column(DateTime, nullable=False, default=lambda: datetime.now(timezone.utc).replace(tzinfo=None))
