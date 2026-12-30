from fastapi import Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded

FIELD_NAMES = {
    "timestamp": "la fecha",
    "ticker": "el activo",
    "type": "el tipo de operación",
    "quantity": "la cantidad",
    "price_per_unit": "el precio unitario",
    "total_value": "el valor total",
    "operated_currency": "la moneda",
    "exchange_rate": "la cotización del dólar",
    "platform": "la plataforma",
}


def _explain(error: dict) -> str:
    place = error["loc"][1:]
    field = place[-1] if place else None
    # In a list of operations the place starts with the position of the wrong one.
    row = f"Operación {place[0] + 1}: " if place and isinstance(place[0], int) else ""
    own_message = error.get("ctx", {}).get("error")

    if field == "email":
        return "Ese email no es válido"
    if isinstance(own_message, ValueError):
        return f"{row}{own_message}"
    if not place and error["type"] == "too_short":
        return "No hay ninguna operación para guardar."
    if not place and error["type"] == "too_long":
        return f"Se pueden guardar hasta {error['ctx']['max_length']} operaciones por vez."
    if field in FIELD_NAMES:
        return f"{row}{'Falta' if error['type'] == 'missing' else 'Revisá'} {FIELD_NAMES[field]}."
    return "Hay datos inválidos. Revisalos y probá de nuevo."


async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    # FastAPI sends `detail` as a list of objects here, and the screens render `detail` as text: React crashes on it.
    # `input` is left out: it repeats what was sent, and a NaN in it can't be written as JSON.
    errors = [{key: value for key, value in error.items() if key != "input"} for error in exc.errors()]
    first = next((error for error in errors if error["loc"][-1] == "email"), errors[0])
    return JSONResponse(status_code=422, content={"detail": _explain(first), "errors": jsonable_encoder(errors)})


async def rate_limit_handler(request: Request, exc: RateLimitExceeded) -> JSONResponse:
    # slowapi's own handler doesn't send `detail`, so the screens could only say that something had failed.
    return JSONResponse(
        status_code=429,
        content={"detail": "Demasiados intentos seguidos. Esperá un minuto y probá de nuevo."},
    )
