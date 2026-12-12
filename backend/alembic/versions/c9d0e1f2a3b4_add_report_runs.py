"""Add report_runs (scheduled report executions and their files)

Revision ID: c9d0e1f2a3b4
Revises: b8c9d0e1f2a3
Create Date: 2026-12-12 00:00:05.000000
"""
from alembic import op
import sqlalchemy as sa


revision = 'c9d0e1f2a3b4'
down_revision = 'b8c9d0e1f2a3'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        'report_runs',
        sa.Column('id', sa.String(length=36), primary_key=True),
        sa.Column('schedule_id', sa.String(), sa.ForeignKey('scheduled_reports.id', ondelete='CASCADE'), nullable=False),
        sa.Column('status', sa.String(length=20), nullable=False),
        sa.Column('output_format', sa.String(length=10), nullable=False),
        sa.Column('file_uri', sa.String(length=500), nullable=True),
        sa.Column('row_count', sa.Integer(), nullable=True),
        sa.Column('error', sa.Text(), nullable=True),
        sa.Column('created_at', sa.DateTime(), nullable=False),
    )
    op.create_index('ix_report_runs_schedule_id', 'report_runs', ['schedule_id'])


def downgrade() -> None:
    op.drop_index('ix_report_runs_schedule_id', table_name='report_runs')
    op.drop_table('report_runs')
