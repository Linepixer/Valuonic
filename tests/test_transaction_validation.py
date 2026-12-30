import asyncio
import json
import os
import unittest
from datetime import datetime, timezone
from decimal import Decimal
from unittest.mock import patch
from urllib.parse import urlencode

os.environ["APP_TIMEZONE"] = "America/Argentina/Buenos_Aires"
os.environ.setdefault("SECRET_KEY", "test-only-secret-key")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")

from sqlalchemy import create_engine, event  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402
from sqlalchemy.pool import StaticPool  # noqa: E402

from app.api.dependencies import get_current_user  # noqa: E402
from app.core.rate_limit import limiter  # noqa: E402
from app.database import get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models.asset import Asset  # noqa: E402
from app.models.asset_price import AssetPrice  # noqa: E402
from app.models.corporate_event import CorporateEvent  # noqa: E402
from app.models.transaction import Transaction  # noqa: E402
from app.models.user import User  # noqa: E402

NOW = datetime(2026, 12, 30, 15, 0, tzinfo=timezone.utc)
GOOD = {
    "timestamp": "2026-12-01T15:00:00Z", "ticker": "SPY", "type": "Compra", "quantity": 10, "price_per_unit": 1000,
    "total_value": 10000, "operated_currency": "ARS", "exchange_rate": 1500, "platform": "IOL",
}


@event.listens_for(Transaction, "load")
@event.listens_for(Transaction, "refresh")
def _restore_time_zone(transaction, *_):
    # PostgreSQL gives it back with the time; SQLite drops it.
    if transaction.timestamp.tzinfo is None:
        transaction.__dict__["timestamp"] = transaction.timestamp.replace(tzinfo=timezone.utc)


def call(method, path, body=None, params=None):
    """Runs a request through the whole app. FastAPI's TestClient needs a package that the image doesn't have."""
    content = body if isinstance(body, bytes) else json.dumps(body).encode()
    scope = {
        "type": "http", "method": method, "path": path, "raw_path": path.encode(), "query_string": urlencode(params or {}).encode(),
        "headers": [(b"content-type", b"application/json")], "client": ("203.0.113.1", 1), "server": ("test", 80), "scheme": "http",
        "http_version": "1.1", "root_path": "",
    }
    sent = []

    async def receive():
        return {"type": "http.request", "body": content, "more_body": False}

    async def send(message):
        sent.append(message)

    asyncio.run(app(scope, receive, send))
    answer = b"".join(message.get("body", b"") for message in sent)
    return sent[0]["status"], json.loads(answer) if answer else None


class TransactionApiTest(unittest.TestCase):
    """Sent to the real endpoints, against a database in memory."""

    def setUp(self):
        limiter.reset()
        engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
        self.addCleanup(engine.dispose)
        for model in (User, Asset, AssetPrice, CorporateEvent, Transaction):
            model.__table__.create(engine)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        user = User(email="ana@example.com")
        self.db.add(user)
        self.db.commit()
        app.dependency_overrides = {get_db: lambda: self.db, get_current_user: lambda: user}
        self.addCleanup(app.dependency_overrides.clear)
        clock = patch("app.schemas.transaction.today", return_value=NOW.date())
        clock.start()
        self.addCleanup(clock.stop)

    def post(self, path="/transactions/", **changes):
        return call("POST", path, {**GOOD, **changes})

    def assert_rejected(self, message, **changes):
        status, answer = self.post(**changes)
        self.assertEqual(status, 422, changes)
        self.assertIn(message, answer["detail"], changes)
        self.assertEqual(self.db.query(Transaction).count(), 0)

    def test_a_good_operation_is_saved_as_sent(self):
        saved = self.post()[1]
        self.assertEqual((saved["ticker"], saved["type"], saved["platform"]), ("SPY", "Compra", "IOL"))
        self.assertEqual([Decimal(saved[f]) for f in ("quantity", "price_per_unit", "total_value", "exchange_rate")], [10, 1000, 10000, 1500])

    def test_numbers(self):
        self.assert_rejected("negativos", quantity=-10)
        self.assert_rejected("negativos", price_per_unit=-1000)
        self.assert_rejected("negativos", exchange_rate=-1500)
        self.assert_rejected("La cantidad", quantity=0, total_value=0)
        self.assert_rejected("La cantidad", quantity="0.000000001")
        self.assert_rejected("El precio unitario", price_per_unit=0, total_value=0)
        self.assert_rejected("El valor total", type="Intereses", quantity=0, price_per_unit=0, total_value=0)
        self.assert_rejected("El valor total", total_value=0)
        self.assert_rejected("La cotización", exchange_rate=0)
        self.assert_rejected("demasiado grande", quantity=1e20)
        self.assert_rejected("no coincide", total_value=5)
        self.assert_rejected("Revisá la cantidad", quantity="diez")
        self.assert_rejected("Revisá la cantidad", quantity="Infinity")

    def test_a_number_that_is_not_one_even_for_json(self):
        status, answer = self.post(quantity=float("nan"))
        self.assertEqual((status, answer["detail"]), (422, "Revisá la cantidad."))

    def test_dates(self):
        for too_old in ("0001-01-01T00:00:00Z", "0026-01-01T10:00:00Z", "1999-12-31T23:59:00-03:00", "0001-01-01T00:00:00+14:00"):
            self.assert_rejected("año 2000", timestamp=too_old)
        for future in ("2026-12-31T00:00:00-03:00", "2030-01-01T00:00:00Z", "9999-12-31T23:59:59-12:00"):
            self.assert_rejected("futura", timestamp=future)
        for fine in ("2000-01-01T00:00:00-03:00", "2026-12-30T23:59:00-03:00"):
            self.assertEqual(self.post(timestamp=fine)[0], 201, fine)

    def test_type_and_currency(self):
        for wrong in ("Regalo", "", "compra", "x" * 60):
            self.assert_rejected("El tipo", type=wrong)
        for wrong in ("EUR", "Pesos", "ars", "", "PESOSARGENTINOS"):
            self.assert_rejected("La moneda", operated_currency=wrong)
        self.assert_rejected("Revisá la moneda", operated_currency=None)

    def test_a_missing_field_is_named(self):
        _, answer = call("POST", "/transactions/", {k: v for k, v in GOOD.items() if k != "quantity"})
        self.assertEqual(answer["detail"], "Falta la cantidad.")

    def test_platform(self):
        self.assert_rejected("hasta 100 caracteres", platform="x" * 101)
        self.assertEqual(self.post(platform="  Banco,\n Galicia\0 ")[1]["platform"], "Banco, Galicia")
        self.assertIsNone(self.post(platform="   ")[1]["platform"])

    def test_interest_paid_in_cash_has_only_a_total(self):
        self.assertEqual(self.post(type="Intereses", quantity=0, price_per_unit=0, total_value=35.5)[0], 201)

    def test_brokers_round_the_unit_price(self):
        self.assertEqual(self.post(quantity=3, price_per_unit=33.33, total_value=100)[0], 201)

    def test_without_a_rate_it_takes_the_one_of_its_day(self):
        spy = Asset(ticker="SPY", name="SPY", type="ETF", current_ratio=60)
        self.db.add(spy)
        self.db.commit()
        self.db.add(AssetPrice(asset_id=spy.id, price_usd=10, price_ars=14000, timestamp=datetime(2026, 12, 1)))
        self.db.commit()
        self.assertEqual(Decimal(self.post(exchange_rate=None)[1]["exchange_rate"]), 1400)

    def test_a_wrong_row_is_named_and_nothing_is_saved(self):
        status, answer = call("POST", "/transactions/bulk", [GOOD, GOOD, {**GOOD, "operated_currency": "EUR"}])
        self.assertEqual((status, answer["detail"]), (422, "Operación 3: La moneda tiene que ser ARS o USD."))
        self.assertEqual(self.db.query(Transaction).count(), 0)

    def test_the_size_of_a_list(self):
        self.assertIn("ninguna", call("POST", "/transactions/bulk", [])[1]["detail"])
        self.assertIn("hasta 5000", call("POST", "/transactions/bulk", [GOOD] * 5001)[1]["detail"])

    def test_an_old_operation_that_breaks_the_rules_can_still_be_listed_and_deleted(self):
        self.post()
        old = self.db.query(Transaction).one()
        old.type, old.operated_currency, old.quantity, old.timestamp = "Regalo", None, -1, datetime(26, 1, 1)
        self.db.commit()
        listed = call("GET", "/transactions/")[1]
        self.assertEqual(len(listed), 1)
        self.assertEqual(call("DELETE", f"/transactions/{listed[0]['id']}")[0], 204)

    def available(self, at="2026-12-10T12:00:00Z", ticker="SPY"):
        return call("GET", "/transactions/available", params={"ticker": ticker, "at": at})[1]["quantity"]

    def test_available_to_sell(self):
        self.assertEqual(self.available(), 0)
        self.post(quantity=10)
        self.post(quantity=4, total_value=4000, type="Venta", timestamp="2026-12-05T15:00:00Z")
        self.assertEqual((self.available("2026-11-30T12:00:00Z"), self.available("2026-12-10T12:00:00Z")), (0, 6))
        # On December 2nd there were 10, but 4 of them are sold later.
        self.assertEqual(self.available("2026-12-02T12:00:00Z"), 6)
        self.assertEqual(self.available(ticker="BTC"), 0)
        self.assertEqual(call("GET", "/transactions/available", params={"ticker": "SPY", "at": "0026-01-01T00:00:00Z"})[0], 422)

    def test_available_to_sell_around_a_split(self):
        self.post(quantity=10)
        spy = self.db.query(Asset).filter_by(ticker="SPY").one()
        self.db.add(CorporateEvent(asset_id=spy.id, type="stock_split", ratio=3, timestamp=datetime(2026, 12, 15)))
        self.db.commit()
        self.assertEqual((self.available("2026-12-14T12:00:00Z"), self.available("2026-12-15T12:00:00Z")), (10, 30))

    def test_selling_more_than_there_was_is_saved_and_reported(self):
        self.assertEqual(call("POST", "/transactions/bulk", [GOOD, {**GOOD, "type": "Venta"}])[1]["oversold"], [])
        too_much = [{**GOOD, "ticker": "KO"}, {**GOOD, "ticker": "KO", "type": "Venta", "quantity": 11, "total_value": 11000, "timestamp": "2026-12-02T15:00:00Z"}]
        status, answer = call("POST", "/transactions/bulk", too_much)
        self.assertEqual((status, answer["oversold"]), (201, ["KO"]))

    def test_a_few_cents_under_zero_are_not_reported(self):
        def oversold(ticker, sold):
            sale = {**GOOD, "ticker": ticker, "type": "Venta", "quantity": sold, "total_value": sold * 1000, "timestamp": "2026-12-02T15:00:00Z"}
            return call("POST", "/transactions/bulk", [{**GOOD, "ticker": ticker}, sale])[1]["oversold"]

        self.assertEqual(oversold("XRP", 10.005), [])
        self.assertEqual(oversold("BTC", 10.05), ["BTC"])

    def test_adding_decimals_leaves_no_noise(self):
        # In floats, 0.7 + 0.1 is slightly less than 0.8, and selling the 0.8 would warn.
        for quantity in (0.7, 0.1):
            self.post(ticker="BTC", quantity=quantity, total_value=quantity * 1000)
        self.assertEqual(self.available(ticker="BTC"), 0.8)


if __name__ == "__main__":
    unittest.main()
