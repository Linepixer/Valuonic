import os
import unittest
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

os.environ.setdefault("SECRET_KEY", "test-only-secret-key")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")

import bcrypt  # noqa: E402
from fastapi import HTTPException, Response  # noqa: E402
from starlette.requests import Request  # noqa: E402

from app.api import auth  # noqa: E402
from app.api.dependencies import get_current_user  # noqa: E402
from app.core import security  # noqa: E402

USER_ID, SESSION_ID = uuid.uuid4(), uuid.uuid4()


class SessionTokenTest(unittest.TestCase):
    """Scripts on the page must never get to see the session token."""

    def setUp(self):
        self.user = SimpleNamespace(
            id=USER_ID, email="ana@example.com", name="Ana", is_active=True, is_verified=True, google_id="1",
            hashed_password=bcrypt.hashpw(b"asado con amigos", bcrypt.gensalt(4)).decode(),
        )
        self.db = MagicMock()
        self.db.query.return_value.filter.return_value.first.return_value = self.user
        self.db.refresh.side_effect = lambda row: setattr(row, "id", SESSION_ID)

    def assert_only_in_the_cookie(self, endpoint, *args, **kwargs):
        response = Response()
        body = endpoint.__wrapped__(None, *args, response=response, db=self.db, **kwargs)
        cookie = response.headers["set-cookie"]
        self.assertIn("HttpOnly", cookie)
        token = cookie.split("access_token=")[1].split(";")[0]
        self.assertEqual(security.decode_token(token)["sid"], str(SESSION_ID))
        self.assertEqual(list(body), ["message"])

    def test_password(self):
        form = SimpleNamespace(username="ana@example.com", password="asado con amigos")
        self.assert_only_in_the_cookie(auth.login, form_data=form)

    def test_email_verification(self):
        self.user.is_verified = False
        self.assert_only_in_the_cookie(auth.verify_email, token=security.create_email_verification_token(USER_ID))

    def test_password_reset(self):
        token = security.create_token(
            {"sub": str(USER_ID), "type": "password_reset", "salt": self.user.hashed_password[-10:]}, timedelta(minutes=5))
        body = auth.ResetPasswordRequest(token=token, new_password="mate y facturas")
        self.assert_only_in_the_cookie(auth.reset_password, body=body)

    def test_google(self):
        info = MagicMock(status_code=200)
        info.json.return_value = {"aud": "client", "email": "ana@example.com", "sub": "1", "email_verified": "true"}
        with patch.object(auth.settings, "GOOGLE_CLIENT_ID", "client", create=True), \
                patch.object(auth.requests, "get", return_value=info):
            self.assert_only_in_the_cookie(auth.google_auth, token_data=auth.GoogleToken(token="t"))

    def test_the_server_only_takes_it_from_the_cookie(self):
        token = security.create_session_token(USER_ID, SESSION_ID, datetime.now(timezone.utc) + timedelta(days=30))

        def user_with(header, value):
            request = Request({"type": "http", "headers": [(header, value.encode())]})
            session = SimpleNamespace(id=SESSION_ID)
            with patch("app.api.dependencies.session_service.get_active_session", return_value=session), \
                    patch("app.api.dependencies.session_service.renew_if_due"):
                return get_current_user(request=request, response=Response(), db=self.db)

        self.assertIs(user_with(b"cookie", f"access_token={token}"), self.user)
        with self.assertRaises(HTTPException) as raised:
            user_with(b"authorization", f"Bearer {token}")
        self.assertEqual(raised.exception.status_code, 401)


if __name__ == "__main__":
    unittest.main()
