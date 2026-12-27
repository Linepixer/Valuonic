import os
import unittest
from datetime import datetime, timezone
from unittest import mock

os.environ["APP_TIMEZONE"] = "America/Argentina/Buenos_Aires"
os.environ.setdefault("SECRET_KEY", "test-only-secret-key")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")

from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app import scheduler  # noqa: E402
from app.models.asset import Asset  # noqa: E402
from app.models.asset_price import AssetPrice  # noqa: E402
from app.services.price_alerts import QuoteFailureTracker  # noqa: E402
from app.services.price_fetcher import DEFAULT_RATES, PriceFetcher  # noqa: E402


class DollarRatesTest(unittest.TestCase):
    """The MEP comes from SPY's two lines on IOL; the blue and the crypto dollar keep their own sources."""

    def setUp(self):
        self.iol = {"SPY": 21680.0, "SPYD": 13.07}
        self.dolarhoy = mock.Mock(return_value=1685.0)
        self.bitso = {"usdt_ars": 1760.0, "xrp_usd": 0.8}
        for name, value in (
            ("_scrape_iol_specific", self.iol.get),
            ("_scrape_dolarhoy", self.dolarhoy),
            ("_fetch_bitso", self.bitso.get),
            ("_cached_rates", None),
            ("_cache_timestamp", 0),
            ("_cached_asset_prices", {}),
            ("_asset_cache_timestamps", {}),
        ):
            patcher = mock.patch.object(PriceFetcher, name, value)
            patcher.start()
            self.addCleanup(patcher.stop)
        for name in ("_failing_since", "_alerted"):
            patcher = mock.patch.object(QuoteFailureTracker, name, type(getattr(QuoteFailureTracker, name))())
            patcher.start()
            self.addCleanup(patcher.stop)

    def refresh(self):
        PriceFetcher._cache_timestamp = 0
        return PriceFetcher.get_dollar_rates()

    def test_mep_is_the_peso_price_over_the_dollar_price(self):
        rates = self.refresh()
        self.assertAlmostEqual(rates["bolsa"], 21680 / 13.07)
        self.assertEqual((rates["blue"], rates["cripto"]), (1685.0, 1760.0))

    def test_dolarhoy_is_only_asked_for_the_blue(self):
        self.refresh()
        self.dolarhoy.assert_called_once_with("https://dolarhoy.com/cotizaciondolarblue")

    def test_a_missing_line_keeps_the_last_mep_and_counts_as_a_failure(self):
        expected = self.refresh()["bolsa"]
        for ticker in ("SPY", "SPYD"):
            with self.subTest(missing=ticker), mock.patch.dict(self.iol, {ticker: None}):
                self.assertEqual(self.refresh()["bolsa"], expected)
                self.assertIn("Dólar MEP (IOL, SPY)", QuoteFailureTracker._failing_since)
        self.refresh()
        self.assertEqual(QuoteFailureTracker._failing_since, {})

    def all_sources_down(self):
        self.iol.clear()
        self.bitso.clear()
        self.dolarhoy.return_value = None

    def test_every_dollar_keeps_its_last_value_when_its_source_fails(self):
        before = self.refresh()
        self.all_sources_down()
        self.assertEqual(self.refresh(), before)
        self.assertEqual(self.refresh(), before)
        self.assertEqual(len(QuoteFailureTracker._failing_since), 3)

    def test_dollar_holdings_are_never_priced_with_a_fixed_number(self):
        self.refresh()
        self.all_sources_down()
        self.refresh()
        self.assertEqual(PriceFetcher.fetch_asset_prices("USD", "Fiat"), {"usd": 1.0, "ars": 1685.0})
        self.assertEqual(PriceFetcher.fetch_asset_prices("USDT", "Criptomoneda"), {"usd": 1.0, "ars": 1760.0})

    def test_xrp_in_pesos_uses_the_last_crypto_dollar(self):
        self.refresh()
        del self.bitso["usdt_ars"]
        self.refresh()
        self.assertAlmostEqual(PriceFetcher.fetch_asset_prices("XRP", "Criptomoneda")["ars"], 0.8 * 1760)

    def restart(self):
        """Empties the cache and runs the first warm-up against a database that has yesterday's prices."""
        PriceFetcher._cached_rates = None
        PriceFetcher._cached_asset_prices = {}
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        for model in (Asset, AssetPrice):
            model.__table__.create(engine)
        with Session(engine) as db:
            for ticker, kind, usd, ars in (("SPY", "ETF", 10, 16000), ("BTC", "Criptomoneda", 50000, 85000000), ("USD", "Fiat", 1, 1650)):
                asset = Asset(ticker=ticker, name=ticker, type=kind, currency="USD")
                db.add(asset)
                db.flush()
                for day, factor in ((1, 2), (2, 1)):
                    db.add(AssetPrice(
                        asset_id=asset.id, timestamp=datetime(2026, 12, day, tzinfo=timezone.utc),
                        price_usd=usd, price_ars=ars * factor,
                    ))
            db.commit()
        with mock.patch.object(scheduler, "SessionLocal", lambda: Session(engine)):
            scheduler.warm_up_cache()

    def test_after_a_restart_during_an_outage_it_uses_the_last_stored_prices(self):
        self.all_sources_down()
        self.restart()
        self.assertEqual(PriceFetcher.get_dollar_rates(), {"bolsa": 1600.0, "cripto": 1700.0, "blue": 1650.0})
        self.assertEqual(PriceFetcher.get_asset_prices("SPY", "ETF"), {"usd": 10.0, "ars": 16000.0})
        self.assertEqual(PriceFetcher.get_asset_prices("BTC", "Criptomoneda"), {"usd": 50000.0, "ars": 85000000.0})

    def test_a_stored_price_is_not_taken_for_a_new_quote(self):
        # The daily job saves what fetch_asset_prices returns, so it must stay None or old prices would repeat.
        self.all_sources_down()
        self.restart()
        self.assertIsNone(PriceFetcher.fetch_asset_prices("SPY", "ETF"))

    def test_after_a_normal_restart_live_quotes_win(self):
        self.restart()
        self.assertEqual(PriceFetcher.get_asset_prices("SPY", "ETF"), {"usd": 13.07, "ars": 21680.0})
        self.assertEqual(PriceFetcher.get_dollar_rates()["blue"], 1685.0)

    def test_defaults_are_only_for_an_empty_database(self):
        self.all_sources_down()
        self.assertEqual(self.refresh(), DEFAULT_RATES)

    def test_a_missing_dollar_line_is_filled_with_the_last_mep_and_reported(self):
        self.iol["QQQ"] = 59750.0
        self.refresh()
        del self.iol["SPYD"]
        self.refresh()
        self.assertAlmostEqual(PriceFetcher.fetch_asset_prices("SPY", "ETF")["usd"], 13.07)
        self.assertAlmostEqual(PriceFetcher.fetch_asset_prices("QQQ", "ETF")["usd"], 59750 * 13.07 / 21680)
        for line in ("SPYD (IOL)", "QQQD (IOL)"):
            self.assertIn(line, QuoteFailureTracker._failing_since)

        self.iol["SPYD"] = 13.10
        self.assertEqual(PriceFetcher.fetch_asset_prices("SPY", "ETF")["usd"], 13.10)
        self.assertNotIn("SPYD (IOL)", QuoteFailureTracker._failing_since)


if __name__ == "__main__":
    unittest.main()
