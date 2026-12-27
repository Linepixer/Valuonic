"""Set the real ratio of the CEDEARs that were created with 1

Revision ID: c2f8a61d7e35
Revises: b7e4d92a5c18
Create Date: 2026-12-27 14:40:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c2f8a61d7e35'
down_revision: Union[str, Sequence[str], None] = 'b7e4d92a5c18'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# ticker: (stored, real). AAPL and MELI hold 2 because their January 2024 change was applied on top of the 1.
RATIOS = {
    'AAPL': (2, 20), 'MELI': (2, 120), 'AMD': (1, 10), 'AMZN': (1, 144), 'DIA': (1, 20), 'GOOGL': (1, 58),
    'KO': (1, 5), 'META': (1, 24), 'MSFT': (1, 30), 'NVDA': (1, 24), 'TSLA': (1, 15),
}


def _replace(pairs) -> None:
    # Only the known wrong value is touched, so a ratio someone already corrected is kept.
    query = sa.text('UPDATE assets SET current_ratio = :new WHERE ticker = :ticker AND current_ratio = :old')
    for ticker, old, new in pairs:
        op.execute(query.bindparams(ticker=ticker, old=float(old), new=float(new)))


def upgrade() -> None:
    _replace((ticker, stored, real) for ticker, (stored, real) in RATIOS.items())


def downgrade() -> None:
    _replace((ticker, real, stored) for ticker, (stored, real) in RATIOS.items())
