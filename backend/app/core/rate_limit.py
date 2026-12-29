import threading
import time

from slowapi import Limiter
from slowapi.util import get_remote_address

limiter = Limiter(key_func=get_remote_address)


class LoginAttempts:
    """
    Wrong passwords per account, because the limit per IP doesn't stop someone trying from many addresses.
    In memory like the limiter: there is a single API process, and a restart only forgives a few attempts.
    Emails without an account count too, so being blocked doesn't tell which ones have one.
    """

    MAX_FAILURES = 10
    WINDOW_SECONDS = 15 * 60
    MAX_TRACKED_EMAILS = 10_000

    _lock = threading.Lock()
    _failures: dict[str, list[float]] = {}

    @classmethod
    def is_blocked(cls, email: str) -> bool:
        with cls._lock:
            return len(cls._recent(cls._key(email))) >= cls.MAX_FAILURES

    @classmethod
    def record_failure(cls, email: str) -> None:
        with cls._lock:
            key = cls._key(email)
            cls._failures[key] = [*cls._recent(key), time.monotonic()]
            if len(cls._failures) > cls.MAX_TRACKED_EMAILS:
                cls._failures = {k: recent for k in cls._failures if (recent := cls._recent(k))}

    @classmethod
    def clear(cls, email: str) -> None:
        with cls._lock:
            cls._failures.pop(cls._key(email), None)

    @classmethod
    def _recent(cls, key: str) -> list[float]:
        cutoff = time.monotonic() - cls.WINDOW_SECONDS
        return [moment for moment in cls._failures.get(key, []) if moment > cutoff]

    @staticmethod
    def _key(email: str) -> str:
        # Cut to the longest valid address, so nobody can fill the memory with huge ones.
        return email.strip().lower()[:254]
