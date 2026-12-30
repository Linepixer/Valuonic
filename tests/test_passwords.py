import contextlib
import os
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

os.environ.setdefault("SECRET_KEY", "test-only-secret-key")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")

import bcrypt  # noqa: E402
from fastapi import HTTPException, Response  # noqa: E402
from pydantic import ValidationError  # noqa: E402

from app.api import auth, users  # noqa: E402
from app.core import rate_limit  # noqa: E402
from app.core.passwords import password_problem  # noqa: E402
from app.core.rate_limit import LoginAttempts  # noqa: E402
from app.schemas.user import ChangePasswordRequest, UserCreate  # noqa: E402
from app.services import user_service  # noqa: E402

TOO_LONG = "abcd efgh " * 7 + "xyz"
GOOD = "asado con amigos"
HOME = "198.51.100.1"
ELSEWHERE = "203.0.113.9"


def without_limiter(endpoint):
    return endpoint.__wrapped__


class PasswordRulesTest(unittest.TestCase):
    def test_accepted(self):
        for password in (GOOD, "gato rojo", "ñandúes 🐦🐦", "abcd efgh " * 7 + "xy", "perez1990"):
            self.assertIsNone(password_problem(password), password)

    def test_rejected(self):
        for password, reason in {
            "": "al menos 8", "a": "al menos 8", "1234567": "al menos 8",
            TOO_LONG: "demasiado larga", "ñandú " * 10: "demasiado larga",
            "12345678": "muy común", "87654321": "muy común", "        ": "muy común", "qwertyui": "muy común",
            "Contraseña123": "muy común", "Hola123!": "muy común", "boca2024": "muy común", "1q2w3e4r": "muy común",
        }.items():
            self.assertIn(reason, password_problem(password) or "accepted", password)

    def test_little_more_than_the_name_or_email(self):
        person = {"name": "Ana Pérez", "email": "anap.contable@example.com"}
        for password in ("perez1990", "PÉREZ_22", "contable1", "anap.contable", "anap.contable@example.com",
                         "Anap.Contable@example.com1", "contable@example"):
            self.assertIn("se parece a tu nombre", password_problem(password, **person) or "accepted", password)
        self.assertIsNone(password_problem("asado con perez", **person))


class EndpointTest(unittest.TestCase):
    """None of them may fail with a 500 or save a password that doesn't meet the rules."""

    def setUp(self):
        LoginAttempts._attempts = {}
        self.user = SimpleNamespace(
            id="1", email="ana@example.com", name="Ana", is_active=True, is_verified=True,
            hashed_password=bcrypt.hashpw(b"a", bcrypt.gensalt(4)).decode(),  # few rounds, to keep the tests quick
        )
        self.db = MagicMock()
        self.db.query.return_value.filter.return_value.first.return_value = self.user

    def login(self, password, email="ana@example.com", address=HOME):
        request = SimpleNamespace(client=SimpleNamespace(host=address))
        form = SimpleNamespace(username=email, password=password)
        with patch.object(auth.session_service, "start_session"):
            return without_limiter(auth.login)(request, Response(), form, self.db)

    def assert_rejected(self, status, call, *args, **kwargs):
        with self.assertRaises(HTTPException) as raised:
            call(*args, **kwargs)
        self.assertEqual(raised.exception.status_code, status)
        return raised.exception.detail

    def test_an_old_short_password_still_signs_in(self):
        self.login("a")

    def test_a_too_long_password_is_just_wrong(self):
        known = self.assert_rejected(401, self.login, TOO_LONG)
        self.db.query.return_value.filter.return_value.first.return_value = None
        self.assertEqual(self.assert_rejected(401, self.login, TOO_LONG), known)

    def test_sign_up(self):
        self.db.query.return_value.filter.return_value.first.return_value = None
        for password in ("", "a", "12345678", TOO_LONG, "ana@example"):
            data = UserCreate(email="ana@example.com", name="Ana", password=password)
            self.assert_rejected(422, without_limiter(users.create_user), None, data, self.db)
        self.db.add.assert_not_called()

    def test_change(self):
        before = self.user.hashed_password
        for password in ("b", "12345678", TOO_LONG):
            body = ChangePasswordRequest(current_password="a", new_password=password)
            self.assert_rejected(422, without_limiter(users.change_password), None, body, self.db, self.user)
        body = ChangePasswordRequest(current_password=TOO_LONG, new_password=GOOD)
        self.assert_rejected(400, without_limiter(users.change_password), None, body, self.db, self.user)
        self.assertEqual(self.user.hashed_password, before)

    def test_reset(self):
        payload = {"sub": "1", "type": "password_reset", "salt": self.user.hashed_password[-10:]}
        for _ in range(LoginAttempts.MAX_PER_ADDRESS):
            LoginAttempts.allow(self.user.email, HOME)
        reset = without_limiter(auth.reset_password)
        with patch.object(auth.jwt, "decode", return_value=payload), patch.object(auth, "session_service"):
            for password in ("b", "12345678", TOO_LONG):
                body = auth.ResetPasswordRequest(token="t", new_password=password)
                self.assert_rejected(422, reset, None, body, Response(), self.db)
            reset(None, auth.ResetPasswordRequest(token="t", new_password=GOOD), Response(), self.db)
        self.assertTrue(user_service.verify_password(GOOD, self.user.hashed_password))
        self.assertTrue(LoginAttempts.allow(self.user.email, HOME))

    def test_a_name_that_does_not_fit_is_invalid(self):
        with self.assertRaises(ValidationError):
            UserCreate(email="ana@example.com", password=GOOD, name="a" * 101)

    def test_ten_wrong_passwords_block_whoever_typed_them_for_a_while(self):
        with patch.object(rate_limit.time, "monotonic", return_value=1000.0) as clock:
            for _ in range(10):
                self.assert_rejected(401, self.login, "mala")
            self.assertIn("Esperá 15 minutos", self.assert_rejected(429, self.login, "a"))
            self.assert_rejected(429, self.login, "a", " ANA@example.com")
            self.assert_rejected(401, self.login, "mala", "otra@example.com")
            clock.return_value += LoginAttempts.WINDOW_SECONDS + 1
            self.login("a")

    def test_someone_else_failing_does_not_keep_the_owner_out(self):
        for _ in range(10):
            self.assert_rejected(401, self.login, "mala", address=ELSEWHERE)
        self.assert_rejected(429, self.login, "mala", address=ELSEWHERE)
        self.login("a")

    def test_guessing_from_many_addresses_blocks_the_account_for_a_while(self):
        with patch.object(rate_limit.time, "monotonic", return_value=1000.0) as clock:
            for n in range(100):
                self.assert_rejected(401, self.login, "mala", address=f"203.0.113.{n}")
            self.assert_rejected(429, self.login, "a")
            self.assert_rejected(401, self.login, "mala", "otra@example.com")
            clock.return_value += LoginAttempts.WINDOW_SECONDS + 1
            self.login("a")

    def test_attempts_at_the_same_time_do_not_get_past_the_limit(self):
        checked = []

        def check(*_):
            checked.append(True)
            with contextlib.suppress(HTTPException):
                self.login("mala")  # another one arrives before this one is answered
            return False

        with patch.object(auth.user_service, "verify_password", check):
            self.assert_rejected(401, self.login, "mala")
        self.assertEqual(len(checked), 10)

    def test_signing_in_forgives_the_previous_mistakes(self):
        for _ in range(3):
            for _ in range(9):
                self.assert_rejected(401, self.login, "mala")
            self.login("a")

    def test_the_memory_it_uses_is_bounded(self):
        with patch.object(LoginAttempts, "MAX_TRACKED_EMAILS", 50), \
                patch.object(rate_limit.time, "monotonic", return_value=1000.0) as clock:
            for n in range(50):
                LoginAttempts.allow(f"{n}@example.com", HOME)
            clock.return_value += LoginAttempts.WINDOW_SECONDS + 1
            LoginAttempts.allow("x" * 100_000, HOME)
        self.assertEqual([len(key) for key in LoginAttempts._attempts], [254])


if __name__ == "__main__":
    unittest.main()
