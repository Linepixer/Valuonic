from datetime import date, datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, field_validator, model_validator

from app.core.dates import APP_TZ, today

# frontend/src/transactionRules.js applies the same rules before sending; a test there compares both.
TRANSACTION_TYPES = ("Compra", "Venta", "Intereses", "Fee de Red")
CURRENCIES = ("ARS", "USD")
FIRST_DAY = date(2000, 1, 1)
MAX_AMOUNT = 999_999_999_999_999
MAX_PLATFORM_LENGTH = 100
STORED_DECIMALS = Decimal("1e-8")
# Brokers round the unit price they show, so quantity times price rarely gives the exact total.
TOTAL_TOLERANCE = Decimal("0.01")


def _operation_time(value: datetime) -> datetime:
    # The CSV import sends the time as written in the broker's statement, which is local to APP_TIMEZONE.
    if value.tzinfo is None:
        value = value.replace(tzinfo=APP_TZ)
    # Compared as instants: converting a year like 0001 to another time zone overflows.
    if value < datetime.combine(FIRST_DAY, time.min, tzinfo=APP_TZ):
        raise ValueError(f"La fecha tiene que ser del año {FIRST_DAY.year} en adelante.")
    if value >= datetime.combine(today() + timedelta(days=1), time.min, tzinfo=APP_TZ):
        raise ValueError("La fecha no puede ser futura.")
    return value


OperationTime = Annotated[datetime, AfterValidator(_operation_time)]


class TransactionCreate(BaseModel):
    timestamp: OperationTime | None = None
    ticker: str
    type: str
    quantity: Decimal
    price_per_unit: Decimal
    total_value: Decimal
    operated_currency: str
    # Without one, the operation takes the rate of its day.
    exchange_rate: Decimal | None = None
    platform: str | None = None

    @field_validator("type")
    @classmethod
    def _known_type(cls, value: str) -> str:
        if value not in TRANSACTION_TYPES:
            raise ValueError("El tipo tiene que ser Compra, Venta, Intereses o Fee de Red.")
        return value

    @field_validator("operated_currency")
    @classmethod
    def _known_currency(cls, value: str) -> str:
        if value not in CURRENCIES:
            raise ValueError("La moneda tiene que ser ARS o USD.")
        return value

    @field_validator("quantity", "price_per_unit", "total_value", "exchange_rate")
    @classmethod
    def _amount(cls, value: Decimal | None) -> Decimal | None:
        if value is None:
            return None
        if value < 0:
            raise ValueError("Los números no pueden ser negativos.")
        if value > MAX_AMOUNT:
            raise ValueError("Hay un número demasiado grande.")
        return value.quantize(STORED_DECIMALS, rounding=ROUND_HALF_UP)

    @field_validator("platform")
    @classmethod
    def _tidy_platform(cls, value: str | None) -> str | None:
        # PostgreSQL can't store the null character, and a line break would split the row of an exported CSV.
        value = " ".join((value or "").replace("\0", "").split())
        if len(value) > MAX_PLATFORM_LENGTH:
            raise ValueError(f"La plataforma puede tener hasta {MAX_PLATFORM_LENGTH} caracteres.")
        return value or None

    @model_validator(mode="after")
    def _amounts_add_up(self) -> "TransactionCreate":
        if self.exchange_rate == 0:
            raise ValueError("La cotización del dólar tiene que ser mayor a 0.")
        # Interest paid in cash has no units: the total is all there is.
        is_cash_interest = self.type == "Intereses" and self.quantity == 0
        if self.quantity == 0 and not is_cash_interest:
            raise ValueError("La cantidad tiene que ser mayor a 0.")
        if self.price_per_unit == 0 and not is_cash_interest:
            raise ValueError("El precio unitario tiene que ser mayor a 0.")
        if self.total_value == 0:
            raise ValueError("El valor total tiene que ser mayor a 0.")
        if is_cash_interest:
            return self
        difference = abs(self.quantity * self.price_per_unit - self.total_value)
        if difference > max(TOTAL_TOLERANCE, self.total_value * TOTAL_TOLERANCE):
            raise ValueError("El valor total no coincide con la cantidad por el precio unitario.")
        return self


class ExchangeRateResponse(BaseModel):
    # None when there is no price history to take it from.
    rate: float | None


class AvailableQuantityResponse(BaseModel):
    quantity: float


class TransactionResponse(BaseModel):
    """Without the rules above: an old operation that breaks one still has to be listed, or it couldn't be deleted."""

    id: UUID
    timestamp: datetime
    ticker: str
    asset_type: str
    type: str
    quantity: Decimal
    price_per_unit: Decimal
    total_value: Decimal
    operated_currency: str | None = None
    exchange_rate: Decimal | None = None
    platform: str | None = None

    model_config = ConfigDict(from_attributes=True)
