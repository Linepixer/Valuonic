from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from typing import Dict, Iterable, Optional
from uuid import UUID

from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.core.asset_catalog import MEP_REFERENCE, SUPPORTED_ASSETS, dollar_reference_ticker, normalize_ticker
from app.core.dates import APP_TZ, local_date, today
from app.models.asset import Asset
from app.models.asset_price import AssetPrice
from app.models.transaction import Transaction
from app.schemas.transaction import TransactionCreate
from app.services.catalog_service import get_or_create_catalog_asset
from app.services.price_fetcher import PriceFetcher


def rates_cutoff(timestamp: datetime) -> datetime:
    """
    Prices stored before this instant belong to the operation's day or earlier. They mark their day at 00:00 UTC,
    still the evening before in APP_TIMEZONE, so comparing instants would give an operation made after 21:00 in
    Buenos Aires the next day's rate.
    """
    return datetime.combine(local_date(timestamp) + timedelta(days=1), time.min, tzinfo=timezone.utc)


def resolve_historical_rate(db: Session, ticker: str, timestamp: datetime) -> Optional[Decimal]:
    """
    Dollar rate of the operation's day for that kind of asset, taken from the daily prices. Days without a price
    (weekends, holidays) use the last one before. None only when there is no price history at all.
    """
    def prices_of(reference: str):
        return (
            db.query(AssetPrice)
            .join(Asset, Asset.id == AssetPrice.asset_id)
            .filter(Asset.ticker == reference, AssetPrice.price_usd > 0, AssetPrice.price_ars > 0)
        )

    # The MEP history is the longest, so it covers operations older than the reference's first price.
    for reference in (dollar_reference_ticker(ticker), MEP_REFERENCE):
        price = (
            prices_of(reference)
            .filter(AssetPrice.timestamp < rates_cutoff(timestamp))
            .order_by(desc(AssetPrice.timestamp))
            .first()
        )
        if price:
            return price.price_ars / price.price_usd

    earliest = prices_of(MEP_REFERENCE).order_by(AssetPrice.timestamp).first()
    return earliest.price_ars / earliest.price_usd if earliest else None


def last_stored_rates(db: Session) -> Dict[str, float]:
    """Latest rates in the price history, under the names PriceFetcher.get_dollar_rates uses."""
    now = datetime.now(timezone.utc)
    rates = {name: resolve_historical_rate(db, ticker, now) for name, ticker in (("bolsa", "SPY"), ("cripto", "BTC"), ("blue", "USD"))}
    return {name: float(rate) for name, rate in rates.items() if rate is not None}


def suggested_exchange_rate(db: Session, ticker: str, day: date) -> Optional[Decimal]:
    """
    Dollar rate the manual form proposes: the one an import would get for that day, or the live one for today, whose
    price is not stored until the evening.
    """
    if day >= today():
        reference = dollar_reference_ticker(ticker)
        live = PriceFetcher.get_asset_prices(reference, SUPPORTED_ASSETS[reference]["type"])
        if live["usd"] > 0 and live["ars"] > 0:
            return Decimal(str(live["ars"])) / Decimal(str(live["usd"]))
    return resolve_historical_rate(db, ticker, datetime.combine(day, time(12), tzinfo=APP_TZ))


def bulk_create_transactions(db: Session, user_id: UUID, txs_in: Iterable[TransactionCreate]) -> int:
    """Creates the transactions in one commit; callers must have checked the tickers against the catalog."""
    asset_ids = {}
    created = 0
    for tx_in in txs_in:
        ticker = normalize_ticker(tx_in.ticker)
        if ticker not in asset_ids:
            asset_ids[ticker] = get_or_create_catalog_asset(db, ticker).id

        exchange_rate = tx_in.exchange_rate
        if not exchange_rate and tx_in.timestamp:
            exchange_rate = resolve_historical_rate(db, ticker, tx_in.timestamp)

        db_tx = Transaction(
            user_id=user_id,
            asset_id=asset_ids[ticker],
            type=tx_in.type,
            quantity=tx_in.quantity,
            price_per_unit=tx_in.price_per_unit,
            total_value=tx_in.total_value,
            operated_currency=tx_in.operated_currency,
            exchange_rate=exchange_rate,
            platform=tx_in.platform,
        )
        if tx_in.timestamp:
            db_tx.timestamp = tx_in.timestamp
        db.add(db_tx)
        created += 1

    db.commit()
    return created
