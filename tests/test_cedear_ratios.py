import os
import unittest
from datetime import datetime, timezone

os.environ["APP_TIMEZONE"] = "America/Argentina/Buenos_Aires"
os.environ.setdefault("SECRET_KEY", "test-only-secret-key")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")

from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.api.corporate_events import create_corporate_event, delete_corporate_event  # noqa: E402
from app.core.asset_catalog import CEDEAR_RATIOS, SUPPORTED_ASSETS  # noqa: E402
from app.models.asset import Asset  # noqa: E402
from app.models.corporate_event import CorporateEvent  # noqa: E402
from app.schemas.corporate_event import CorporateEventCreate  # noqa: E402
from app.services.catalog_service import get_or_create_catalog_asset  # noqa: E402


class CedearRatioTest(unittest.TestCase):
    def setUp(self):
        engine = create_engine("sqlite://")
        for model in (Asset, CorporateEvent):
            model.__table__.create(engine)
        self.db = Session(engine)
        self.addCleanup(engine.dispose)
        self.addCleanup(self.db.close)

    def test_every_cedear_in_the_catalog_has_its_ratio(self):
        cedears = {ticker for ticker, spec in SUPPORTED_ASSETS.items() if spec["type"] in ("ETF", "Acción")}
        self.assertEqual(set(CEDEAR_RATIOS), cedears)

    def test_new_assets_start_with_their_real_ratio(self):
        self.assertEqual(get_or_create_catalog_asset(self.db, "AAPL").current_ratio, 20)
        self.assertEqual(get_or_create_catalog_asset(self.db, "BTC").current_ratio, 1)

    def test_a_ratio_change_updates_it_and_deleting_the_change_restores_it(self):
        asset = get_or_create_catalog_asset(self.db, "AAPL")
        # Admin sends new ratio / current ratio: going from 20 to 40 doubles the holdings.
        multiplier = 40 / asset.current_ratio
        self.assertEqual(multiplier, 2)
        event = create_corporate_event(
            CorporateEventCreate(asset_id=asset.id, type="split", ratio=multiplier, timestamp=datetime(2027, 1, 4, tzinfo=timezone.utc)),
            self.db, None,
        )
        self.assertEqual(asset.current_ratio, 40)
        delete_corporate_event(event.id, self.db, None)
        self.assertEqual(asset.current_ratio, 20)


if __name__ == "__main__":
    unittest.main()
