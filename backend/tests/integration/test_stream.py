import pytest
from starlette.websockets import WebSocketDisconnect


def _token(h):
    return h["Authorization"].split(" ", 1)[1]


def test_stream_requires_auth(client):
    with client.websocket_connect("/api/v1/stream") as ws:
        ws.send_json({"type": "auth", "token": "garbage"})
        with pytest.raises(WebSocketDisconnect) as exc:
            ws.receive_json()
    assert exc.value.code == 4401


def test_stream_rejects_wrong_first_message(client):
    with client.websocket_connect("/api/v1/stream") as ws:
        ws.send_json({"type": "hello"})
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()


def test_stream_pushes_telemetry_and_alerts(client, world, collar):
    with client.websocket_connect("/api/v1/stream") as ws:
        ws.send_json({"type": "auth", "token": _token(world.viewer)})
        assert ws.receive_json() == {"type": "ready"}
        collar.send("WARNING")
        msg = ws.receive_json()
        assert msg["type"] == "telemetry" and msg["node_uid"] == "NODE_1" and msg["zone"] == "WARNING"
        assert msg["telemetry"]["seq"] == 1
        alert = ws.receive_json()
        assert alert["type"] == "alert" and alert["alert"]["kind"] == "WARNING"
