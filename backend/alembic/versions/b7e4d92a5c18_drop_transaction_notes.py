"""Drop transactions.notes, which no screen or import ever filled

Revision ID: b7e4d92a5c18
Revises: a3c61f0d2b94
Create Date: 2026-12-27 12:50:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'b7e4d92a5c18'
down_revision: Union[str, Sequence[str], None] = 'a3c61f0d2b94'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_column('transactions', 'notes')


def downgrade() -> None:
    op.add_column('transactions', sa.Column('notes', sa.String(length=500), nullable=True))
