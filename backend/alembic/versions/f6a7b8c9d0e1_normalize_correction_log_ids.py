"""Store correction_logs document/field references as dashed text ids

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-12-12 00:00:02.000000

correction_logs.extracted_field_id/document_id reference String(36) primary keys but
were created as UUID columns. On SQLite that stored 32-char hex, so the values never
matched the dashed ids they point to. Fresh databases now create String(36) columns
(see 004); this migration converts existing SQLite rows. No-op on PostgreSQL (004
could never be applied there before this fix).
"""
from alembic import op
import sqlalchemy as sa


revision = 'f6a7b8c9d0e1'
down_revision = 'e5f6a7b8c9d0'
branch_labels = None
depends_on = None

_COLUMNS = ("extracted_field_id", "document_id")


def _dashed(col: str) -> str:
    return (
        f"lower(substr({col},1,8) || '-' || substr({col},9,4) || '-' || substr({col},13,4)"
        f" || '-' || substr({col},17,4) || '-' || substr({col},21,12))"
    )


def upgrade() -> None:
    bind = op.get_bind()
    if bind.dialect.name != "sqlite":
        return
    # A previously interrupted batch migration can leave this temp table behind.
    op.execute("DROP TABLE IF EXISTS _alembic_tmp_correction_logs")
    for col in _COLUMNS:
        op.execute(f"UPDATE correction_logs SET {col} = {_dashed(col)} WHERE length({col}) = 32")
    with op.batch_alter_table("correction_logs", schema=None) as batch_op:
        for col in _COLUMNS:
            batch_op.alter_column(col, type_=sa.String(length=36), existing_nullable=False)


def downgrade() -> None:
    # Dashed text ids are valid input for the previous column type; nothing to undo.
    pass
