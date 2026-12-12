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

    model_config = ConfigDict(from_attributes=True)
