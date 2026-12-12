"""Add retention-safe soft delete to documents

Revision ID: d4e5f6a7b8c9
Revises: 839f155904b5
Create Date: 2026-12-12 00:00:00.000000

Documents are never physically removed by the API. ``deleted_at``/``deleted_by``
withdraw a document from every ORM query (see ``app/db/soft_delete.py``) while the
source file, raw extraction, correction history and audit trail are retained.
"""
from alembic import op
import sqlalchemy as sa


revision = 'd4e5f6a7b8c9'
down_revision = '839f155904b5'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('documents', schema=None) as batch_op:
        batch_op.add_column(sa.Column('deleted_at', sa.DateTime(), nullable=True))
        batch_op.add_column(sa.Column('deleted_by', sa.String(length=36), nullable=True))
        batch_op.create_index('ix_documents_deleted_at', ['deleted_at'], unique=False)


def downgrade() -> None:
    with op.batch_alter_table('documents', schema=None) as batch_op:
        batch_op.drop_index('ix_documents_deleted_at')
        batch_op.drop_column('deleted_by')
        batch_op.drop_column('deleted_at')
