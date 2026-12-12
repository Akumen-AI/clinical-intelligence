"""Add reviewer claim + optimistic-lock columns to pending_review

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-12-12 00:00:01.000000

A reviewer must claim a pending item before deciding on it; ``version`` is bumped on
every write so concurrent decisions on the same row are detected and rejected (409).
"""
from alembic import op
import sqlalchemy as sa


revision = 'e5f6a7b8c9d0'
down_revision = 'd4e5f6a7b8c9'
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table('pending_review', schema=None) as batch_op:
        batch_op.add_column(sa.Column('claimed_by', sa.String(length=36), nullable=True))
        batch_op.add_column(sa.Column('claimed_at', sa.DateTime(timezone=True), nullable=True))
        batch_op.add_column(sa.Column('version', sa.Integer(), nullable=False, server_default='1'))


def downgrade() -> None:
    with op.batch_alter_table('pending_review', schema=None) as batch_op:
        batch_op.drop_column('version')
        batch_op.drop_column('claimed_at')
        batch_op.drop_column('claimed_by')
