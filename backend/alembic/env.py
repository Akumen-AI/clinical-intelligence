import os
import sys
from logging.config import fileConfig
from sqlalchemy import engine_from_config, pool
from alembic import context

backend_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if backend_dir not in sys.path:
    sys.path.insert(0, backend_dir)

from app.config import settings
from app.db.base import Base
import app.models  # noqa: F401  (registers every model on Base.metadata)
from app.models.document import Document
from app.models.extracted_field import ExtractedField
from app.models.pending_review import PendingReview, SystemConfig
from app.models.correction_log import CorrectionLog
from app.models.user import User
from app.models.patient import Patient
from app.models.visit import Visit
from app.models.clinical_entities import Medication, Diagnosis, LabResult, Vital, Procedure
from app.models.canonical_patient_record import CanonicalPatientRecord
from app.models.upload_log import UploadLog
from app.models.layout_region import LayoutRegion
from app.models.rag_chunk import PatientRAGChunk
from app.models.audit_log import AuditLogEntry
from app.models.policy_rag_chunk import PolicyRAGChunk
from app.models.rag_conversation import RAGConversation
from app.models.report_request import ReportRequest
from app.models.patient_duplicate_flag import PatientDuplicateFlag
from app.models.department import Department
from app.models.department_completeness_setting import DepartmentCompletenessSetting

config = context.config
if config.config_file_name:
    fileConfig(config.config_file_name, disable_existing_loggers=False)

# Single source of truth for the database URL (honours DATABASE_URL, e.g. PostgreSQL).
# Percent signs must be escaped for ConfigParser interpolation.
config.set_main_option("sqlalchemy.url", settings.DATABASE_URL.replace("%", "%%"))

target_metadata = Base.metadata

def _compare_type(context, inspected_column, metadata_column, inspected_type, metadata_type):
    """SQLite has no UUID type: UUID columns reflect back as NUMERIC. Not real drift."""
    if context.dialect.name == "sqlite" and type(metadata_type).__name__.upper() in {"UUID", "UUIDTYPE", "GUID"}:
        return False
    return None  # fall back to Alembic's default comparison


def run_migrations_offline() -> None:
    url = config.get_main_option("sqlalchemy.url")
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()

def run_migrations_online() -> None:
    connectable = config.attributes.get("connection", None)
    if connectable is None:
        connectable = engine_from_config(
            config.get_section(config.config_ini_section, {}),
            prefix="sqlalchemy.",
            poolclass=pool.NullPool,
        )
    with connectable.connect() as connection:
        context.configure(
            connection=connection,
            target_metadata=target_metadata,
            render_as_batch=True,
            compare_type=_compare_type,
        )
        with context.begin_transaction():
            context.run_migrations()

if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
