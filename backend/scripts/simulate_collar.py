"""Simulate a collar + gateway: sign LF1 frames with the collar key and POST them with the gateway key.

Run from backend/ against a running API (default http://127.0.0.1:8000):

    python -m scripts.simulate_collar                 # walk SAFE -> WARNING -> BREACH -> SAFE once
    python -m scripts.simulate_collar --loop --interval 2

Credentials come from the seed's untracked credentials file (see scripts/seed.py).
"""

from __future__ import annotations

import argparse
import json
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from pathlib import Path

from app.core import protocol
from scripts.seed import DEFAULT_CREDS

# Points relative to the seeded "UTC Campus Demo" fence (inner ring + 20 m buffer).
WAYPOINTS = {
    "SAFE": (27.6893, 85.3278),
    "WARNING": (27.68875, 85.3275),
    "BREACH": (27.6884, 85.3265),
}
TOUR = ["SAFE"] * 3 + ["WARNING"] * 3 + ["BREACH"] * 3 + ["SAFE"] * 3


def http(method: str, url: str, *, body: dict | None = None, headers: dict | None = None) -> tuple[int, dict | str]:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)  # noqa: S310 - URL comes from the operator's CLI flag
    req.add_header("Content-Type", "application/json")
    for k, v in (headers or {}).items():
        req.add_header(k, v)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:  # noqa: S310
            raw = resp.read().decode()
            status = resp.status
    except urllib.error.HTTPError as exc:
        raw, status = exc.read().decode(), exc.code
    try:
        return status, json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        return status, raw


@dataclass
class Simulator:
    base_url: str
    gateway_key: str
    node_uid: str
    node_key: bytes
    seq: int = field(default_factory=lambda: int(time.time()))  # monotonic across runs without state

    @classmethod
    def from_credentials(cls, base_url: str, path: Path = DEFAULT_CREDS) -> Simulator:
        creds = json.loads(path.read_text())
        return cls(base_url.rstrip("/"), creds["gateway_api_key"], creds["node_uid"],
                   bytes.fromhex(creds["node_hmac_key_hex"]))  # fmt: skip

    def frame(self, zone: str, *, reported: str | None = None, hdop: float = 0.9, key: bytes | None = None) -> str:
        self.seq += 1
        lat, lon = WAYPOINTS[zone]
        return protocol.encode(
            key or self.node_key, node_uid=self.node_uid, seq=self.seq, fix_unix=int(time.time()),
            lat=lat, lon=lon, hdop=hdop, sats=9, battery_mv=3900, zone=reported or zone,
        )  # fmt: skip

    def post(self, frame: str) -> tuple[int, dict | str]:
        return http("POST", f"{self.base_url}/api/v1/ingest", body={"frame": frame, "rssi": -92.0, "snr": 8.0},
                    headers={"X-Gateway-Key": self.gateway_key})  # fmt: skip

    def send(self, zone: str, **kw) -> tuple[int, dict | str]:
        return self.post(self.frame(zone, **kw))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--url", default="http://127.0.0.1:8000")
    parser.add_argument("--credentials", type=Path, default=DEFAULT_CREDS)
    parser.add_argument("--interval", type=float, default=1.0)
    parser.add_argument("--loop", action="store_true")
    args = parser.parse_args()
    sim = Simulator.from_credentials(args.url, args.credentials)
    while True:
        for zone in TOUR:
            status, body = sim.send(zone)
            summary = body if isinstance(body, str) else {k: body.get(k) for k in ("zone", "alerts")}
            print(f"seq={sim.seq} at={zone:<7} -> {status} {summary}")
            time.sleep(args.interval)
        if not args.loop:
            break


if __name__ == "__main__":
    main()
