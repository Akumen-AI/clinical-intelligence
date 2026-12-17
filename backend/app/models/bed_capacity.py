import uuid
from datetime import datetime, timezone
from sqlalchemy import DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base
from app.db.types import UserRef

# The scope for the whole hospital; every other scope is a department name.
HOSPITAL_SCOPE = "*"


class BedCapacity(Base):
    """Staffed beds, for occupancy: one row for the hospital and one per department that has them set."""
    __tablename__ = "bed_capacity"

    scope: Mapped[str] = mapped_column(String(128), primary_key=True)
    beds: Mapped[int] = mapped_column(Integer, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False)
    updated_by: Mapped[uuid.UUID | None] = mapped_column(UserRef, ForeignKey("users.id"), nullable=True)
