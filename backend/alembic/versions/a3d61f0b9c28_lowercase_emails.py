"""Store emails in lowercase, the way they are looked up now

Revision ID: a3d61f0b9c28
Revises: f1c84e2a9d57
Create Date: 2026-12-29 23:55:00.000000

"""
from typing import Sequence, Union

from alembic import op


revision: str = 'a3d61f0b9c28'
down_revision: Union[str, Sequence[str], None] = 'f1c84e2a9d57'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Fails on the unique index if two accounts only differ in capitals: which one stays can't be decided here.
    op.execute("UPDATE users SET email = lower(email) WHERE email <> lower(email)")


def downgrade() -> None:
    pass
