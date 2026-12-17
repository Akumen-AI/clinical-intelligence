"""Add bed_capacity (staffed beds per hospital and department, for occupancy)

Revision ID: d0e1f2a3b4c5
Revises: c9d0e1f2a3b4
Create Date: 2026-12-16 00:00:00.000000
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = 'd0e1f2a3b4c5'
down_revision = 'c9d0e1f2a3b4'
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    # users.id is UUID on PostgreSQL and String(36) elsewhere (see app.db.types.UserRef).
    user_col_type = postgresql.UUID(as_uuid=True) if bind.dialect.name == 'postgresql' else sa.String(length=36)
    op.create_table(
        'bed_capacity',
        sa.Column('scope', sa.String(length=128), primary_key=True),
        sa.Column('beds', sa.Integer(), nullable=False),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=False),
        sa.Column('updated_by', user_col_type, sa.ForeignKey('users.id'), nullable=True),
    )


def downgrade() -> None:
    op.drop_table('bed_capacity')
