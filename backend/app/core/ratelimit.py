"""Small thread-safe token-bucket rate limiter (per process).

Adequate for a single API process; for multiple replicas put a shared limiter (e.g. at the
reverse proxy) in front. Documented in CLAUDE.md.
"""

from __future__ import annotations

import threading
import time


class RateLimiter:
    def __init__(self, per_minute: int) -> None:
        self.capacity = float(max(per_minute, 1))
        self.rate = self.capacity / 60.0
        self._buckets: dict[str, tuple[float, float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        with self._lock:
            tokens, last = self._buckets.get(key, (self.capacity, now))
            tokens = min(self.capacity, tokens + (now - last) * self.rate)
            if tokens < 1.0:
                self._buckets[key] = (tokens, now)
                return False
            self._buckets[key] = (tokens - 1.0, now)
            if len(self._buckets) > 10_000:  # bound memory
                self._buckets.clear()
            return True

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()
