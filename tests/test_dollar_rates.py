import os
import unittest
from unittest import mock

os.environ["APP_TIMEZONE"] = "America/Argentina/Buenos_Aires"
os.environ.setdefault("SECRET_KEY", "test-only-secret-key")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")

from app.services.price_alerts import QuoteFailureTracker  # noqa: E402
from app.services.price_fetcher import PriceFetcher  # noqa: E402


class MepRateTest(unittest.TestCase):
    """The MEP comes from SPY's two lines on IOL; the blue and the crypto dollar keep their own sources."""

    def setUp(self):
        self.iol = {"SPY": 21680.0, "SPYD": 13.07}
        self.dolarhoy = mock.Mock(return_value=1685.0)
        for name, value in (
            ("_scrape_iol_specific", self.iol.get),
            ("_scrape_dolarhoy", self.dolarhoy),
            ("_fetch_bitso", lambda book: 1760.0),
            ("_cached_rates", None),
            ("_cache_timestamp", 0),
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


if __name__ == "__main__":
    unittest.main()
