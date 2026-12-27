"""Drop exchange_rate_history: the dollar rate of an operation now comes from asset_prices

Revision ID: a3c61f0d2b94
Revises: 4f2c9a7e1b30
Create Date: 2026-12-26 23:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a3c61f0d2b94'
down_revision: Union[str, Sequence[str], None] = '4f2c9a7e1b30'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_table('exchange_rate_history')


def downgrade() -> None:
    op.create_table(
        'exchange_rate_history',
        sa.Column('id', sa.UUID(), nullable=False),
        sa.Column('timestamp', sa.DateTime(timezone=True), nullable=False),
        sa.Column('rate_type', sa.String(length=20), nullable=False),
        sa.Column('rate_value', sa.Numeric(precision=24, scale=8), nullable=False),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_exchange_rate_history_id'), 'exchange_rate_history', ['id'], unique=False)
    op.create_index(op.f('ix_exchange_rate_history_rate_type'), 'exchange_rate_history', ['rate_type'], unique=False)
