import os
import time
import unittest
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

os.environ.setdefault("SECRET_KEY", "test-only-secret-key")
os.environ.setdefault("FRONTEND_URL", "http://localhost:3000")

from fastapi import HTTPException, Response  # noqa: E402

from app.api import auth  # noqa: E402
from app.core import security  # noqa: E402
from app.core.rate_limit import AccountEmails, limiter  # noqa: E402

DAY = 24 * 60 * 60


class AccountEmailsTest(unittest.TestCase):
    """Knowing an email must not be enough to flood its inbox, nor to leave its owner without a link."""

    def setUp(self):
        limiter.reset()
        self.sent = []
        self.user = SimpleNamespace(
            id="1", email="ana@example.com", name="Ana", is_verified=True, hashed_password="the current hash")
        self.db = MagicMock()
        self.db.query.return_value.filter.return_value.first.return_value = self.user
        for target, name, fake in (
            (auth.user_service, "get_user_by_email", lambda db, email: self.user if email == self.user.email else None),
            (auth, "send_password_reset_email", lambda *email: self.sent.append(email)),
            (auth, "send_verification_email", lambda *email: self.sent.append(email)),
        ):
            patcher = patch.object(target, name, fake)
            patcher.start()
            self.addCleanup(patcher.stop)

    def answer(self, endpoint, body):
        try:
            return 200, endpoint.__wrapped__(None, body, self.db)["message"]
        except HTTPException as error:
            return error.status_code, error.detail

    def forgot(self, email="ana@example.com"):
        return self.answer(auth.forgot_password, auth.ForgotPasswordRequest(email=email))

    def resend(self):
        return self.answer(auth.resend_verification, auth.ResendVerificationRequest(email="ana@example.com"))

    def test_ten_a_day_of_both_kinds_together(self):
        self.user.is_verified = False
        for _ in range(5):
            self.assertEqual((self.forgot()[0], self.resend()[0]), (200, 200))
        for ask in (self.forgot, self.resend):
            status, detail = ask()
            self.assertEqual(status, 429)
            self.assertIn("Revisá tu casilla", detail)
        self.assertEqual(len(self.sent), 10)
        with patch("time.time", return_value=time.time() + DAY + 1):
            self.assertEqual(self.forgot()[0], 200)

    def test_an_email_without_an_account_gets_the_same_answers(self):
        self.assertEqual([self.forgot() for _ in range(11)], [self.forgot("nadie@example.com") for _ in range(11)])
        self.assertEqual({email for email, _ in self.sent}, {"ana@example.com"})

    def test_nobody_can_spend_them_without_sending_them(self):
        for _ in range(20):
            self.resend()  # already verified
            self.forgot("ANA@example.com")  # not how the account is written
        self.assertEqual(self.sent, [])
        self.assertEqual((self.forgot()[0], len(self.sent)), (200, 1))

    def test_using_a_link_gives_them_back(self):
        self.assertEqual([self.forgot()[0] for _ in range(11)][-1], 429)
        body = auth.ResetPasswordRequest(token=self.sent[-1][1], new_password="asado con amigos")
        with patch.object(auth, "session_service"):
            auth.reset_password.__wrapped__(None, body, Response(), self.db)
        self.assertEqual(self.forgot()[0], 200)

    def test_the_links_last_at_least_as_long_as_the_wait(self):
        self.forgot()
        self.assertEqual(AccountEmails.LIMIT.get_expiry(), DAY)
        self.assertGreater(security.decode_token(self.sent[0][1])["exp"] - time.time(), DAY - 60)
        self.assertGreaterEqual(security.EMAIL_VERIFICATION_EXPIRE.total_seconds(), DAY)


if __name__ == "__main__":
    unittest.main()
