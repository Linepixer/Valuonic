from fastapi import Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse


async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    # FastAPI sends `detail` as a list of objects here, and the screens render `detail` as text: React crashes on it.
    errors = exc.errors()
    if any(error["loc"][-1] == "email" for error in errors):
        detail = "Ese email no es válido"
    else:
        detail = "Hay datos inválidos. Revisalos y probá de nuevo."
    return JSONResponse(status_code=422, content={"detail": detail, "errors": jsonable_encoder(errors)})
