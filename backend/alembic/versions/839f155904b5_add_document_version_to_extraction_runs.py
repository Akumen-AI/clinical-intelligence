"""Add document_version to extraction_runs

Revision ID: 839f155904b5
Revises: c3b631682549
Create Date: 2026-09-30 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '839f155904b5'
down_revision: Union[str, None] = 'c3b631682549'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('extraction_runs', sa.Column('document_version', sa.Integer(), nullable=True))


def downgrade() -> None:
    op.drop_column('extraction_runs', 'document_version')
