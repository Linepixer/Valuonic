import os
import unittest
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from unittest import mock

os.environ["APP_TIMEZONE"] = "America/Argentina/Buenos_Aires"
os.environ.setdefault("SECRET_KEY", "test-only-secret-key")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")

from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.core.asset_catalog import SUPPORTED_ASSETS  # noqa: E402
from app.core.dates import today  # noqa: E402
from app.models.asset import Asset  # noqa: E402
from app.models.asset_price import AssetPrice  # noqa: E402
from app.services.price_fetcher import NO_PRICE, PriceFetcher  # noqa: E402
from app.services.transaction_service import resolve_historical_rate, suggested_exchange_rate  # noqa: E402


def utc(*args):
    return datetime(*args, tzinfo=timezone.utc)


class HistoricalRateTest(unittest.TestCase):
    """Each day has a different dollar per reference asset, so a wrong pick shows up in the number."""

    def setUp(self):
        engine = create_engine("sqlite://")
        Asset.__table__.create(engine)
        AssetPrice.__table__.create(engine)
        self.db = Session(engine)
        self.assets = {}
        for ticker in ("SPY", "BTC", "USD", "QQQ"):
            asset = Asset(ticker=ticker, name=ticker, type=SUPPORTED_ASSETS[ticker]["type"], currency="USD")
            self.db.add(asset)
            self.assets[ticker] = asset
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.db.get_bind().dispose()

    def price(self, ticker, ts, usd, ars):
        self.db.add(AssetPrice(asset_id=self.assets[ticker].id, timestamp=ts, price_usd=Decimal(usd), price_ars=Decimal(ars)))
        self.db.commit()

    def rate(self, ticker, ts):
        return resolve_historical_rate(self.db, ticker, ts)

    def test_each_asset_type_uses_its_own_dollar(self):
        day = utc(2026, 3, 10)
        self.price("SPY", day, 10, 15000)
        self.price("BTC", day, 50000, 80000000)
        self.price("USD", day, 1, 1450)
        self.price("QQQ", day, 10, 99999)
        noon = utc(2026, 3, 10, 15)
        self.assertEqual(self.rate("QQQ", noon), 1500)
        self.assertEqual(self.rate("SPY", noon), 1500)
        self.assertEqual(self.rate("USDT", noon), 1600)
        self.assertEqual(self.rate("XRP", noon), 1600)
        self.assertEqual(self.rate("USD", noon), 1450)

    def test_weekend_operation_uses_the_last_trading_day(self):
        self.price("SPY", utc(2026, 3, 6), 10, 15000)
        self.price("SPY", utc(2026, 3, 9), 10, 17000)
        self.assertEqual(self.rate("QQQ", utc(2026, 3, 8, 15)), 1500)

    def test_evening_operation_does_not_take_the_next_days_rate(self):
        self.price("SPY", utc(2026, 3, 10), 10, 15000)
        self.price("SPY", utc(2026, 3, 11), 10, 17000)
        # 22:30 on the 10th in Buenos Aires, already the 11th in UTC.
        self.assertEqual(self.rate("SPY", utc(2026, 3, 11, 1, 30)), 1500)

    def test_operation_older_than_its_reference_falls_back_to_the_mep(self):
        self.price("SPY", utc(2023, 1, 2), 10, 3300)
        self.price("BTC", utc(2023, 6, 21), 30000, 15000000)
        self.assertEqual(self.rate("BTC", utc(2023, 2, 1, 15)), 330)

    def test_operation_older_than_every_price_uses_the_earliest(self):
        self.price("SPY", utc(2023, 1, 2), 10, 3300)
        self.price("SPY", utc(2023, 1, 3), 10, 3400)
        self.assertEqual(self.rate("SPY", utc(2022, 5, 1, 15)), 330)

    def test_zero_prices_are_ignored(self):
        self.price("SPY", utc(2026, 3, 9), 10, 15000)
        self.price("SPY", utc(2026, 3, 10), 0, 0)
        self.assertEqual(self.rate("SPY", utc(2026, 3, 10, 15)), 1500)

    def test_without_any_history_there_is_no_rate(self):
        self.assertIsNone(self.rate("SPY", utc(2026, 3, 10, 15)))

    def test_form_suggests_the_rate_of_a_past_day(self):
        self.price("BTC", utc(2025, 1, 1), 94000, 115150000)
        self.price("BTC", utc(2025, 1, 2), 95000, 142500000)
        with mock.patch.object(PriceFetcher, "get_asset_prices") as live:
            self.assertEqual(suggested_exchange_rate(self.db, "XRP", date(2025, 1, 1)), 1225)
        live.assert_not_called()

    def test_form_suggests_the_live_rate_for_today(self):
        self.price("SPY", utc(2025, 1, 2), 10, 12000)
        with mock.patch.object(PriceFetcher, "get_asset_prices", return_value={"usd": 10.0, "ars": 16500.0}) as live:
            self.assertEqual(suggested_exchange_rate(self.db, "QQQ", today()), 1650)
            self.assertEqual(suggested_exchange_rate(self.db, "QQQ", today() + timedelta(days=1)), 1650)
        live.assert_called_with("SPY", "ETF")

    def test_form_uses_the_last_stored_rate_if_the_live_one_fails(self):
        self.price("SPY", utc(2025, 1, 2), 10, 12000)
        with mock.patch.object(PriceFetcher, "get_asset_prices", return_value=dict(NO_PRICE)):
            self.assertEqual(suggested_exchange_rate(self.db, "QQQ", today()), 1200)


if __name__ == "__main__":
    unittest.main()
