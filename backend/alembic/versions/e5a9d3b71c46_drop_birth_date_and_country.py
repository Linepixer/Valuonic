"""Drop users.birth_date and users.country, which sign-up asked for and nothing used

Revision ID: e5a9d3b71c46
Revises: c2f8a61d7e35
Create Date: 2026-12-28 23:10:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'e5a9d3b71c46'
down_revision: Union[str, Sequence[str], None] = 'c2f8a61d7e35'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.drop_column('users', 'birth_date')
    op.drop_column('users', 'country')


def downgrade() -> None:
    op.add_column('users', sa.Column('country', sa.String(length=100), nullable=True))
    op.add_column('users', sa.Column('birth_date', sa.DateTime(), nullable=True))
