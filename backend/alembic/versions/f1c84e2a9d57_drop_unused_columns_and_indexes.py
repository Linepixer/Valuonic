"""Drop columns that were saved and never read, and the indexes that repeat a primary key

Revision ID: f1c84e2a9d57
Revises: e5a9d3b71c46
Create Date: 2026-12-28 23:45:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'f1c84e2a9d57'
down_revision: Union[str, Sequence[str], None] = 'e5a9d3b71c46'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES_WITH_REPEATED_INDEX = ('asset_prices', 'assets', 'transactions', 'users')


def upgrade() -> None:
    op.drop_column('users', 'picture')
    op.drop_column('users', 'auth_provider')
    op.drop_column('assets', 'currency')
    for table in TABLES_WITH_REPEATED_INDEX:
        op.drop_index(f'ix_{table}_id', table_name=table)


def downgrade() -> None:
    for table in TABLES_WITH_REPEATED_INDEX:
        op.create_index(f'ix_{table}_id', table, ['id'])
    op.add_column('assets', sa.Column('currency', sa.String(length=10), nullable=False, server_default='USD'))
    op.alter_column('assets', 'currency', server_default=None)
    op.add_column('users', sa.Column('auth_provider', sa.String(length=50), nullable=False, server_default='local'))
    op.execute("UPDATE users SET auth_provider = 'google' WHERE google_id IS NOT NULL")
    op.add_column('users', sa.Column('picture', sa.String(length=512), nullable=True))
