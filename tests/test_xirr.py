import os
import unittest
from datetime import datetime, time, timedelta
from decimal import Decimal
from unittest import mock
from uuid import uuid4

os.environ["APP_TIMEZONE"] = "America/Argentina/Buenos_Aires"
os.environ.setdefault("SECRET_KEY", "test-only-secret-key")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")

from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.core.dates import APP_TZ, today  # noqa: E402
from app.models.asset import Asset  # noqa: E402
from app.models.asset_price import AssetPrice  # noqa: E402
from app.models.corporate_event import CorporateEvent  # noqa: E402
from app.models.transaction import Transaction  # noqa: E402
from app.services.portfolio_service import get_portfolio_summary  # noqa: E402
from app.services.price_fetcher import PriceFetcher  # noqa: E402

USER = uuid4()
RATE = 1000


class XirrTest(unittest.TestCase):
    """100 units bought at USD 1 exactly 365 days ago and still worth USD 1, so the XIRR is the plain yearly gain."""

    def setUp(self):
        engine = create_engine("sqlite://")
        for model in (Asset, AssetPrice, CorporateEvent, Transaction):
            model.__table__.create(engine)
        self.db = Session(engine)
        self.asset = Asset(ticker="XRP", name="Ripple", type="Criptomoneda", currency="USD")
        self.db.add(self.asset)
        self.db.commit()
        for name, value in (
            ("get_dollar_rates", {"blue": RATE, "bolsa": RATE, "cripto": RATE}),
            ("get_asset_prices", {"usd": 1.0, "ars": float(RATE)}),
        ):
            patcher = mock.patch.object(PriceFetcher, name, return_value=value)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.operation("Compra", days_ago=365, quantity=100)

    def tearDown(self):
        self.db.close()
        self.db.get_bind().dispose()

    def operation(self, type_, days_ago, quantity, total=None):
        day = today() - timedelta(days=days_ago)
        self.db.add(Transaction(
            user_id=USER, asset_id=self.asset.id, type=type_, operated_currency="USD",
            timestamp=datetime.combine(day, time(12), tzinfo=APP_TZ),
            quantity=Decimal(quantity), price_per_unit=Decimal(1 if quantity else 0),
            total_value=Decimal(quantity if total is None else total), exchange_rate=Decimal(RATE),
        ))
        self.db.commit()

    def assertXirr(self, expected):
        summary = get_portfolio_summary(self.db, USER)
        for value in (summary.xirr_usd, summary.xirr_ars, summary.assets[0].xirr_usd, summary.assets[0].xirr_ars):
            self.assertAlmostEqual(value, expected, places=4)

    def test_unchanged_price_is_zero(self):
        self.assertXirr(0)

    def test_interest_paid_in_units_counts_once(self):
        self.operation("Intereses", days_ago=180, quantity=10)
        self.assertXirr(10)

    def test_network_fee_counts_once(self):
        self.operation("Fee de Red", days_ago=180, quantity=10)
        self.assertXirr(-10)

    def test_interest_paid_in_cash_is_money_taken_out(self):
        self.operation("Intereses", days_ago=0, quantity=0, total=10)
        self.assertXirr(10)

    def test_sale_is_money_taken_out(self):
        self.operation("Venta", days_ago=0, quantity=40)
        self.assertXirr(0)


if __name__ == "__main__":
    unittest.main()
