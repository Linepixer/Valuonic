import threading
import time

from limits import parse
from slowapi import Limiter
from slowapi.util import get_remote_address

limiter = Limiter(key_func=get_remote_address)


class LoginAttempts:
    """
    Wrong passwords per account and address: whoever fails is the one who waits. Blocking the whole account would let
    anyone who knows an email keep its owner out.
    The account also has a limit of its own, much higher, for someone guessing from many addresses at once.
    In memory like the limiter: there is a single API process, and a restart only forgives a few attempts.
    Emails without an account count too, so being blocked doesn't tell which ones have one.
    """

    MAX_PER_ADDRESS = 10
    MAX_PER_ACCOUNT = 100
    WINDOW_SECONDS = 15 * 60
    MAX_TRACKED_EMAILS = 10_000

    _lock = threading.Lock()
    _attempts: dict[str, list[tuple[float, str]]] = {}

    @classmethod
    def allow(cls, email: str, address: str) -> bool:
        """It counts the attempt before the password is checked, or many at the same time would get past the limit."""
        with cls._lock:
            key = cls._key(email)
            recent = cls._recent(key)
            from_address = sum(origin == address for _, origin in recent)
            if from_address >= cls.MAX_PER_ADDRESS or len(recent) >= cls.MAX_PER_ACCOUNT:
                return False
            cls._attempts[key] = [*recent, (time.monotonic(), address)]
            if len(cls._attempts) > cls.MAX_TRACKED_EMAILS:
                cls._attempts = {k: kept for k in cls._attempts if (kept := cls._recent(k))}
            return True

    @classmethod
    def clear(cls, email: str) -> None:
        with cls._lock:
            cls._attempts.pop(cls._key(email), None)

    @classmethod
    def _recent(cls, key: str) -> list[tuple[float, str]]:
        cutoff = time.monotonic() - cls.WINDOW_SECONDS
        return [attempt for attempt in cls._attempts.get(key, []) if attempt[0] > cutoff]

    @staticmethod
    def _key(email: str) -> str:
        # Cut to the longest valid address, so nobody can fill the memory with huge ones.
        return email.strip().lower()[:254]


class AccountEmails:
    """
    Emails that anyone can ask for by knowing the address: password reset and verification. Without a limit per account
    they could flood its inbox, and the mail provider could stop the app from sending any.
    Someone else spending them doesn't leave the owner without a link: they went to the owner's inbox and last at least
    as long as the wait. That only holds if every email counted was sent, so the address counts exactly as it was typed,
    which is how accounts are looked up.
    """

    LIMIT = parse("10/day")

    @classmethod
    def allow(cls, email: str) -> bool:
        return limiter.limiter.hit(cls.LIMIT, "account-emails", email[:254])

    @classmethod
    def clear(cls, email: str) -> None:
        limiter.limiter.clear(cls.LIMIT, "account-emails", email[:254])
