import os
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

os.environ.setdefault("SECRET_KEY", "test-only-secret-key")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")

from fastapi import HTTPException, Response  # noqa: E402
from sqlalchemy import create_engine  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.api import auth, users  # noqa: E402
from app.core.rate_limit import LoginAttempts, limiter  # noqa: E402
from app.models.user import User  # noqa: E402
from app.schemas.user import UserCreate  # noqa: E402

PASSWORD = "asado con amigos"
REQUEST = SimpleNamespace(client=SimpleNamespace(host="203.0.113.1"))


class EmailCapitalsTest(unittest.TestCase):
    """However someone types their email, it is the same account."""

    def setUp(self):
        limiter.reset()
        LoginAttempts._attempts = {}
        engine = create_engine("sqlite://")
        self.addCleanup(engine.dispose)
        User.__table__.create(engine)
        self.db = Session(engine)
        self.addCleanup(self.db.close)
        self.sent = []
        for target, name, fake in (
            (users, "send_verification_email", lambda to, _token: self.sent.append(to)),
            (auth, "send_verification_email", lambda to, _token: self.sent.append(to)),
            (auth, "send_password_reset_email", lambda to, _token: self.sent.append(to)),
            (auth, "session_service", MagicMock()),
        ):
            patcher = patch.object(target, name, fake)
            patcher.start()
            self.addCleanup(patcher.stop)

    def sign_up(self, email, verified=True):
        user = users.create_user.__wrapped__(REQUEST, UserCreate(email=email, password=PASSWORD), self.db)
        user.is_verified = verified
        self.db.commit()
        return user

    def login(self, email, password=PASSWORD):
        form = SimpleNamespace(username=email, password=password)
        return auth.login.__wrapped__(REQUEST, Response(), form, self.db)

    def forgot(self, email):
        return auth.forgot_password.__wrapped__(REQUEST, auth.ForgotPasswordRequest(email=email), self.db)

    def assert_status(self, status, call, *args):
        with self.assertRaises(HTTPException) as caught:
            call(*args)
        self.assertEqual(caught.exception.status_code, status)

    def test_signing_in(self):
        self.sign_up("Ana@Example.com")
        for typed in ("Ana@Example.com", "ana@example.com", "ANA@EXAMPLE.COM", " ana@example.com "):
            self.assertEqual(self.login(typed)["message"], "Sesión iniciada")

    def test_one_account_and_one_email_per_address(self):
        self.sign_up("Ana@example.com")
        for typed in ("ana@example.com", "ANA@example.com", "Ana@EXAMPLE.com"):
            self.assert_status(400, self.sign_up, typed)
        self.assertEqual((self.db.query(User).count(), self.sent), (1, ["ana@example.com"]))

    def test_recovering_the_password_and_verifying(self):
        user = self.sign_up("Ana@example.com", verified=False)
        self.forgot("ana@EXAMPLE.com")
        auth.resend_verification.__wrapped__(REQUEST, auth.ResendVerificationRequest(email="ANA@example.com"), self.db)
        self.assertEqual(self.sent, [user.email] * 3)

    def test_the_limits_are_shared(self):
        self.sign_up("ana@example.com")
        self.sent.clear()
        for number in range(10):
            self.forgot("ana@example.com" if number % 2 else "ANA@example.com")
        self.assert_status(429, self.forgot, "Ana@example.com")
        self.assertEqual(len(self.sent), 10)
        for number in range(LoginAttempts.MAX_PER_ADDRESS):
            self.assert_status(401, self.login, "ana@example.com" if number % 2 else "ANA@example.com", "otra")
        self.assert_status(429, self.login, "Ana@example.com")

    def test_google_enters_the_same_account(self):
        user = self.sign_up("Ana@example.com")
        info = MagicMock(status_code=200)
        info.json.return_value = {"aud": "client", "email": "ANA@example.com", "sub": "42", "email_verified": "true"}
        with patch.object(auth.settings, "GOOGLE_CLIENT_ID", "client"), patch.object(auth.requests, "get", return_value=info):
            auth.google_auth.__wrapped__(REQUEST, auth.GoogleToken(token="x"), Response(), self.db)
        self.assertEqual((self.db.query(User).count(), user.google_id), (1, "42"))

    def test_an_admin_written_with_capitals_is_still_an_admin(self):
        user = self.sign_up("ana@example.com")
        with patch.dict(os.environ, {"ADMIN_EMAILS": "otro@example.com, Ana@Example.com"}):
            self.assertTrue(user.is_admin)


if __name__ == "__main__":
    unittest.main()
