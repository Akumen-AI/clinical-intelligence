from pydantic import BaseModel, ConfigDict
import uuid
from datetime import datetime

class AuditLogResponse(BaseModel):
    log_id: uuid.UUID
    actor_user_id: uuid.UUID
    action_type: str
    target_entity: str
    patient_id: str | None = None
    rationale: str | None = None
    timestamp: datetime
    outcome: str | None = None
    correlation_id: str | None = None
    context: dict | None = None
    # Who acted, for reading the log without looking users up. None when the account no longer exists.
    actor_email: str | None = None
    actor_role: str | None = None

    model_config = ConfigDict(from_attributes=True)


class AuditActor(BaseModel):
    user_id: uuid.UUID
    email: str | None = None
    role: str | None = None
