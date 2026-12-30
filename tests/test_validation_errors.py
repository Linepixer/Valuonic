import asyncio
import json
import os
import unittest

os.environ.setdefault("SECRET_KEY", "test-only-secret-key")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")

from fastapi.exceptions import RequestValidationError  # noqa: E402
from pydantic import ValidationError  # noqa: E402
from slowapi.errors import RateLimitExceeded  # noqa: E402

from app.core.errors import validation_error_handler  # noqa: E402
from app.main import app  # noqa: E402
from app.schemas.user import UserCreate  # noqa: E402


def rejected(**fields):
    try:
        UserCreate(**fields)
    except ValidationError as error:
        exc = RequestValidationError([{**e, "loc": ("body", *e["loc"])} for e in error.errors()])
        response = asyncio.run(validation_error_handler(None, exc))
        return response.status_code, json.loads(response.body)
    raise AssertionError("the data was accepted")


class ValidationErrorTest(unittest.TestCase):
    """The screens show `detail` as it comes, so it has to be text and not FastAPI's list of errors."""

    def test_the_app_uses_the_handler(self):
        self.assertIs(app.exception_handlers[RequestValidationError], validation_error_handler)

    def test_invalid_email(self):
        status, body = rejected(email="prueba@dominio", password="x")
        self.assertEqual((status, body["detail"]), (422, "Ese email no es válido"))
        self.assertEqual(body["errors"][0]["loc"], ["body", "email"])

    def test_any_other_field(self):
        status, body = rejected(email="prueba@example.com")
        self.assertEqual((status, body["detail"]), (422, "Hay datos inválidos. Revisalos y probá de nuevo."))

    def test_too_many_requests(self):
        response = asyncio.run(app.exception_handlers[RateLimitExceeded](None, None))
        self.assertEqual(response.status_code, 429)
        self.assertIn("Esperá un minuto", json.loads(response.body)["detail"])


if __name__ == "__main__":
    unittest.main()
