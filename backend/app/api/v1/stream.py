"""Authenticated WebSocket push of telemetry and alerts.

Protocol: client connects to ``/api/v1/stream`` and must send ``{"type":"auth","token":"<access>"}``
within 5 s (tokens are never put in URLs, so they don't land in proxy logs). Server then pushes
``{"type":"telemetry"|"alert", ...}`` messages and a ``{"type":"ping"}`` every 25 s.
"""

from __future__ import annotations

import asyncio
import contextlib

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect

from app.db import session_factory
from app.deps import user_from_access_token
from app.services.events import broadcaster

router = APIRouter()
AUTH_TIMEOUT_S = 5.0
PING_INTERVAL_S = 25.0


def _authenticate(token: str, settings) -> bool:
    db = session_factory()()
    try:
        user_from_access_token(db, settings, token)
        return True
    except HTTPException:
        return False
    finally:
        db.close()


@router.websocket("/stream")
async def stream(ws: WebSocket) -> None:
    await ws.accept()
    settings = ws.app.state.settings
    try:
        msg = await asyncio.wait_for(ws.receive_json(), timeout=AUTH_TIMEOUT_S)
    except (TimeoutError, WebSocketDisconnect, ValueError):
        with contextlib.suppress(Exception):
            await ws.close(code=4401)
        return
    token = msg.get("token") if isinstance(msg, dict) and msg.get("type") == "auth" else None
    if not isinstance(token, str) or not await asyncio.to_thread(_authenticate, token, settings):
        await ws.close(code=4401)
        return

    queue = broadcaster.subscribe()
    await ws.send_json({"type": "ready"})

    async def drain_client() -> None:
        while True:  # we only read to notice disconnects; client messages are ignored
            await ws.receive_text()

    reader = asyncio.create_task(drain_client())
    try:
        while not reader.done():
            try:
                event = await asyncio.wait_for(queue.get(), timeout=PING_INTERVAL_S)
            except TimeoutError:
                event = {"type": "ping"}
            await ws.send_json(event)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        reader.cancel()
        broadcaster.unsubscribe(queue)
