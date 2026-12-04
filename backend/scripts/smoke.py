"""Live end-to-end smoke test against a running API and its real (seeded) database.

    python -m scripts.smoke --url http://127.0.0.1:8000 [--password ...]

Checks: health/ready, admin login, seeded fence + node, WebSocket stream, signed ingest through the
gateway, dwell-gated BREACH and RETURNED alerts, replay/tamper rejection, telemetry + CSV export,
alert acknowledgement and security headers. Exits non-zero on the first failure.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.request
from pathlib import Path

from websockets.sync.client import connect

from scripts.seed import DEFAULT_CREDS
from scripts.simulate_collar import Simulator, http


class SmokeError(AssertionError):
    pass


def check(cond: bool, label: str) -> None:
    print(f"  [{'ok' if cond else 'FAIL'}] {label}")
    if not cond:
        raise SmokeError(label)


def run(base: str, creds_path: Path, email: str | None, password: str | None) -> None:
    creds = json.loads(creds_path.read_text())
    email = email or creds.get("admin_email") or os.environ.get("LORAFENCE_ADMIN_EMAIL", "admin@lorafence.local")
    password = password or os.environ.get("LORAFENCE_ADMIN_PASSWORD") or creds.get("admin_password")
    check(bool(password), "admin password available (env, flag or credentials file)")

    print("Health")
    s, body = http("GET", f"{base}/api/v1/healthz")
    check(s == 200 and body.get("status") == "ok", "GET /healthz")
    s, body = http("GET", f"{base}/api/v1/readyz")
    check(s == 200, "GET /readyz (database reachable)")
    with urllib.request.urlopen(f"{base}/api/v1/healthz", timeout=10) as resp:  # noqa: S310
        check(resp.headers.get("X-Content-Type-Options") == "nosniff", "security headers present")

    print("Auth")
    s, _ = http("POST", f"{base}/api/v1/auth/login", body={"email": email, "password": "wrong-password-123"})
    check(s == 401, "wrong password rejected")
    s, body = http("POST", f"{base}/api/v1/auth/login", body={"email": email, "password": password})
    check(s == 200 and body["user"]["role"] == "admin", "admin login")
    token = body["access_token"]
    auth = {"Authorization": f"Bearer {token}"}
    s, _ = http("GET", f"{base}/api/v1/nodes")
    check(s == 401, "API requires a token")

    print("Seeded data")
    s, fences = http("GET", f"{base}/api/v1/geofences", headers=auth)
    demo = next((f for f in fences if f["name"] == "UTC Campus Demo"), None)
    check(demo is not None and demo["clearance_m"] >= 19.5, "legacy fence migrated with a valid outer ring")
    s, nodes = http("GET", f"{base}/api/v1/nodes", headers=auth)
    node = next((n for n in nodes if n["node_uid"] == creds["node_uid"]), None)
    check(node is not None and node["geofence_id"] == demo["id"], "demo collar assigned to the fence")
    node_id = node["id"]
    _, before = http("GET", f"{base}/api/v1/alerts?node_id={node_id}&limit=500", headers=auth)
    before_ids = {a["id"] for a in before}

    print("Pipeline")
    sim = Simulator.from_credentials(base, creds_path)
    ws_url = base.replace("http", "ws", 1) + "/api/v1/stream"
    with connect(ws_url, open_timeout=10) as ws:
        ws.send(json.dumps({"type": "auth", "token": token}))
        check(json.loads(ws.recv(timeout=5)) == {"type": "ready"}, "WebSocket authenticated")
        for _ in range(3):
            s, body = sim.send("SAFE")
        check(s == 202 and body["zone"] == "SAFE", "collar settles SAFE")
        msg = json.loads(ws.recv(timeout=5))
        check(msg["type"] == "telemetry" and msg["node_uid"] == sim.node_uid, "live telemetry pushed over WebSocket")
        for _ in range(2):
            s, body = sim.send("BREACH")
        check(body["zone"] == "SAFE", "single bad position does not alarm (dwell)")
        s, body = sim.send("BREACH")
        check(body["zone"] == "BREACH" and "BREACH" in body["alerts"], "BREACH after dwell")
        for _ in range(3):
            s, body = sim.send("SAFE")
        check(body["zone"] == "SAFE" and "RETURNED" in body["alerts"], "RETURNED after coming back")

    print("Attack resistance")
    frame = sim.frame("SAFE")
    check(sim.post(frame)[0] == 202, "fresh frame accepted")
    check(sim.post(frame)[0] == 409, "replayed frame rejected")
    tampered = frame.replace("|S|", "|B|")
    check(sim.post(tampered)[0] in (401, 409), "tampered frame rejected")
    check(sim.post(sim.frame("SAFE", key=b"\x00" * 32))[0] == 401, "wrong collar key rejected")
    s, _ = http("POST", f"{base}/api/v1/ingest", body={"frame": frame}, headers={"X-Gateway-Key": "lfg_nope"})
    check(s == 401, "unknown gateway rejected")
    s, legacy = http("GET", f"{base}/receive-data?data=NODE_1,nan,nan")
    # 404 from the API, or the SPA's index.html when the frontend is served: never a JSON "success".
    check(s == 404 or isinstance(legacy, str), "legacy /receive-data endpoint is gone")

    print("History & alerts")
    s, tel = http("GET", f"{base}/api/v1/nodes/{node_id}/telemetry?limit=20", headers=auth)
    check(s == 200 and len(tel) >= 10, "telemetry stored")
    req = urllib.request.Request(f"{base}/api/v1/nodes/{node_id}/telemetry.csv", headers=auth)
    with urllib.request.urlopen(req, timeout=10) as resp:  # noqa: S310
        check(resp.headers["Content-Type"].startswith("text/csv"), "CSV export")
    _, after = http("GET", f"{base}/api/v1/alerts?node_id={node_id}&limit=500", headers=auth)
    new = [a for a in after if a["id"] not in before_ids]
    check({"BREACH", "RETURNED"} <= {a["kind"] for a in new}, "alerts persisted")
    s, acked = http("POST", f"{base}/api/v1/alerts/{new[0]['id']}/ack", headers=auth)
    check(s == 200 and acked["acknowledged_at"], "alert acknowledged")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--url", default="http://127.0.0.1:8000")
    parser.add_argument("--credentials", type=Path, default=DEFAULT_CREDS)
    parser.add_argument("--email")
    parser.add_argument("--password")
    args = parser.parse_args()
    started = time.perf_counter()
    try:
        run(args.url.rstrip("/"), args.credentials, args.email, args.password)
    except SmokeError as exc:
        print(f"SMOKE FAILED: {exc}")
        sys.exit(1)
    print(f"SMOKE PASSED in {time.perf_counter() - started:.1f}s")


if __name__ == "__main__":
    main()
