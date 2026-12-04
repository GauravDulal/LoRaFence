"""Shared fixtures: a freshly migrated SQLite DB per test, an app instance and API helpers."""

from __future__ import annotations

import json
import time
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

import pytest
from alembic.config import Config
from fastapi.testclient import TestClient

from alembic import command
from app.config import Settings
from app.core import protocol
from app.core.security import hash_password
from app.db import session_factory
from app.main import create_app
from app.models import Role, User
from app.services.events import broadcaster

BACKEND = Path(__file__).resolve().parents[1]
REPO = BACKEND.parent
VECTORS = json.loads((REPO / "firmware" / "common" / "test_vectors.json").read_text())
INNER = VECTORS["geofence"]["inner"]
PASSWORD = "correct-horse-battery-staple"


def migrate(url: str) -> None:
    cfg = Config(str(BACKEND / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND / "alembic"))
    cfg.set_main_option("sqlalchemy.url", url)
    cfg.attributes["configure_logger"] = False
    command.upgrade(cfg, "head")


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    url = f"sqlite:///{(tmp_path / 'test.db').as_posix()}"
    migrate(url)
    return Settings(
        env="test",
        database_url=url,
        secret_key="test-secret-key-that-is-long-enough-123",
        engine_dwell_fixes=3,
        login_rate_per_min=1000,
        ingest_rate_per_min=10000,
        static_dir="",
    )


@pytest.fixture
def app(settings: Settings):
    return create_app(settings, background_tasks=False)


@pytest.fixture
def client(app) -> Iterator[TestClient]:
    with TestClient(app) as c:
        yield c


@pytest.fixture
def db(app):
    s = session_factory()()
    try:
        yield s
    finally:
        s.close()


def make_user(email: str, role: Role, *, active: bool = True) -> User:
    s = session_factory()()
    try:
        u = User(email=email, password_hash=hash_password(PASSWORD), role=role, is_active=active)
        s.add(u)
        s.commit()
        s.refresh(u)
        return u
    finally:
        s.close()


def login(client: TestClient, email: str, password: str = PASSWORD) -> dict[str, str]:
    r = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@dataclass
class World:
    admin: dict[str, str]
    operator: dict[str, str]
    viewer: dict[str, str]
    gateway_key: str
    geofence_id: int
    node_id: int
    node_key: bytes
    node_uid: str = "NODE_1"


@pytest.fixture
def world(client: TestClient) -> World:
    make_user("admin@test.io", Role.admin)
    make_user("op@test.io", Role.operator)
    make_user("view@test.io", Role.viewer)
    admin = login(client, "admin@test.io")
    gw = client.post("/api/v1/gateways", json={"name": "gw-1"}, headers=admin).json()
    fence = client.post(
        "/api/v1/geofences", json={"name": "Demo", "inner_ring": INNER, "margin_m": 20}, headers=admin
    ).json()
    node = client.post(
        "/api/v1/nodes",
        json={"node_uid": "NODE_1", "display_name": "Rhino 1", "species": "Rhino", "geofence_id": fence["id"]},
        headers=admin,
    ).json()
    return World(
        admin=admin,
        operator=login(client, "op@test.io"),
        viewer=login(client, "view@test.io"),
        gateway_key=gw["api_key"],
        geofence_id=fence["id"],
        node_id=node["node"]["id"],
        node_key=bytes.fromhex(node["hmac_key_hex"]),
    )


POINTS = {
    "SAFE": (27.6893, 85.3278),
    "WARNING": (27.68875, 85.3275),
    "BREACH": (27.6884, 85.3265),
}


class Collar:
    """Signs LF1 frames like the firmware does and posts them through a gateway."""

    def __init__(self, client: TestClient, w: World) -> None:
        self.client, self.w, self.seq = client, w, 0

    def frame(self, lat: float, lon: float, *, zone: str = "SAFE", hdop: float = 0.9, sats: int = 9,
              fix_unix: int | None = None, seq: int | None = None, key: bytes | None = None) -> str:  # fmt: skip
        if seq is None:
            self.seq += 1
            seq = self.seq
        return protocol.encode(
            key or self.w.node_key, node_uid=self.w.node_uid, seq=seq, fix_unix=fix_unix or int(time.time()),
            lat=lat, lon=lon, hdop=hdop, sats=sats, battery_mv=3900, zone=zone,
        )  # fmt: skip

    def post(self, frame: str, rssi: float | None = -90.0):
        return self.client.post(
            "/api/v1/ingest", json={"frame": frame, "rssi": rssi, "snr": 7.5},
            headers={"X-Gateway-Key": self.w.gateway_key},
        )  # fmt: skip

    def send(self, zone: str, **kw):
        lat, lon = POINTS[zone]
        return self.post(self.frame(lat, lon, zone=kw.pop("reported", zone), **kw))


@pytest.fixture
def collar(client: TestClient, world: World) -> Collar:
    return Collar(client, world)


@pytest.fixture(autouse=True)
def _isolate_broadcaster():
    yield
    broadcaster._subs.clear()
