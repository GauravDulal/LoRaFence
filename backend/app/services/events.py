"""In-process pub/sub used to push live updates to WebSocket clients.

`publish` is thread-safe: sync route handlers (run in Starlette's threadpool) hand messages to
each subscriber's event loop with ``call_soon_threadsafe``. Single-process only; for multiple
API replicas swap this for Redis/Postgres LISTEN-NOTIFY (documented in CLAUDE.md).
"""

from __future__ import annotations

import asyncio
import threading
from typing import Any

_MAX_QUEUE = 1000


class Broadcaster:
    def __init__(self) -> None:
        self._subs: set[tuple[asyncio.AbstractEventLoop, asyncio.Queue[dict[str, Any]]]] = set()
        self._lock = threading.Lock()

    def subscribe(self) -> asyncio.Queue[dict[str, Any]]:
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=_MAX_QUEUE)
        with self._lock:
            self._subs.add((asyncio.get_running_loop(), q))
        return q

    def unsubscribe(self, q: asyncio.Queue[dict[str, Any]]) -> None:
        with self._lock:
            self._subs = {s for s in self._subs if s[1] is not q}

    @property
    def subscriber_count(self) -> int:
        return len(self._subs)

    def publish(self, message: dict[str, Any]) -> None:
        with self._lock:
            subs = list(self._subs)
        for loop, q in subs:
            try:
                loop.call_soon_threadsafe(_offer, q, message)
            except RuntimeError:  # loop closed
                self.unsubscribe(q)


def _offer(q: asyncio.Queue[dict[str, Any]], message: dict[str, Any]) -> None:
    if q.full():  # slow consumer: drop oldest rather than block producers
        q.get_nowait()
    q.put_nowait(message)


broadcaster = Broadcaster()
