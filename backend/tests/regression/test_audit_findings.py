"""One regression test (or more) per Critical/High AUDIT.md finding. Names carry the finding id."""

import json
import math

import pytest

from app.core.geo import Fence
from app.models import Geofence, Node
from scripts.seed import LEGACY_FENCES, seed
from tests.conftest import INNER

# Outer rings exactly as shipped in the legacy sketches (they do not contain their inner rings).
LEGACY_OUTER = {
    "UTC Campus Demo": [[27.688800, 85.328268], [27.689017, 85.327027], [27.689680, 85.327534],
                        [27.689683, 85.328488]],
    "UTC Campus Demo (collar variant)": [[27.688950, 85.328428], [27.689117, 85.326897], [27.689780, 85.327374],
                                         [27.689790, 85.328648]],
}  # fmt: skip


# --- C2: inner zone not contained in outer zone ---------------------------------------------------


def test_c2_rejects_outer_not_containing_inner(client, world):
    body = {"name": "Legacy", "inner_ring": INNER, "outer_ring": LEGACY_OUTER["UTC Campus Demo"]}
    r = client.post("/api/v1/geofences", json=body, headers=world.admin)
    assert r.status_code == 422


@pytest.mark.parametrize("name", list(LEGACY_FENCES))
def test_c2_legacy_polygons_were_broken(name):
    with pytest.raises(Exception, match="contain"):
        Fence.from_rings(LEGACY_FENCES[name][1], LEGACY_OUTER[name])


def test_c2_legacy_polygons_fixed_on_seed(settings, db, tmp_path):
    creds_path = tmp_path / "creds.json"
    first = seed(db, settings, creds_path)
    again = seed(db, settings, creds_path)  # idempotent: nothing duplicated or rotated
    assert first == again
    fences = db.query(Geofence).all()
    assert sorted(g.name for g in fences) == sorted(LEGACY_FENCES)
    for g in fences:
        fence = Fence.from_rings(g.inner_ring, g.outer_ring, min_margin_m=g.margin_m - 0.5)
        assert fence.clearance_m >= 19.5
    assert db.query(Node).count() == 1
    stored = json.loads(creds_path.read_text())
    assert stored["gateway_api_key"].startswith("lfg_") and len(stored["node_hmac_key_hex"]) == 64


# --- C3: unauthenticated ingest + stored XSS via node id ------------------------------------------


def test_c3_ingest_requires_gateway_key(client, collar):
    frame = collar.frame(27.6893, 85.3278)
    assert client.post("/api/v1/ingest", json={"frame": frame}).status_code == 401
    assert client.get("/api/v1/nodes").status_code == 401


@pytest.mark.parametrize("uid", ["<img src=x onerror=alert(1)>", "node_1", "A" * 17, "NODE 1"])
def test_c3_html_node_id_rejected(client, world, collar, uid):
    r = client.post("/api/v1/nodes", json={"node_uid": uid, "display_name": "x"}, headers=world.admin)
    assert r.status_code == 422
    frame = collar.frame(27.6893, 85.3278).replace("NODE_1", uid)
    assert collar.post(frame).status_code in (400, 422)


# --- H1: NaN/Infinity poisoned the JSON feed ------------------------------------------------------


@pytest.mark.parametrize("lat,lon", [("nan", "nan"), ("inf", "0.000000"), ("91.000000", "0.000000"),
                                     ("0.000000", "-180.500000"), ("1e3", "2")])  # fmt: skip
def test_h1_nan_inf_rejected_and_feed_stays_valid(client, world, collar, lat, lon):
    good = collar.frame(27.6893, 85.3278)
    parts = good.split("|")
    parts[4], parts[5] = lat, lon
    assert collar.post("|".join(parts)).status_code == 400
    collar.post(good)
    r = client.get(f"/api/v1/nodes/{world.node_id}/telemetry", headers=world.viewer)
    payload = json.loads(r.text, parse_constant=lambda c: pytest.fail(f"non-standard JSON constant {c}"))
    assert all(math.isfinite(t["lat"]) and math.isfinite(t["lon"]) for t in payload)
    assert client.get("/api/v1/nodes", headers=world.viewer).status_code == 200


# --- H3: every poll appended duplicates ------------------------------------------------------------


def test_h3_duplicate_seq_ignored(client, world, collar):
    frame = collar.frame(27.6893, 85.3278)
    assert collar.post(frame).status_code == 202
    for _ in range(5):
        assert collar.post(frame).status_code == 409
    older = collar.frame(27.6893, 85.3278, seq=0)
    assert collar.post(older).status_code == 409
    tel = client.get(f"/api/v1/nodes/{world.node_id}/telemetry", headers=world.viewer).json()
    assert [t["seq"] for t in tel] == [1]


# --- H4: no integrity/authenticity on the radio link -----------------------------------------------


@pytest.mark.parametrize("field,value", [(4, "27.700000"), (9, "B"), (2, "99"), (10, "0" * 16)])
def test_h4_tampered_frame_rejected(client, world, collar, field, value):
    parts = collar.frame(27.6893, 85.3278).split("|")
    parts[field] = value
    assert collar.post("|".join(parts)).status_code == 401
    assert client.get(f"/api/v1/nodes/{world.node_id}/telemetry", headers=world.viewer).json() == []


def test_h4_replay_rejected(collar):
    frames = [collar.frame(27.6893, 85.3278) for _ in range(3)]
    assert [collar.post(f).status_code for f in frames] == [202, 202, 202]
    assert [collar.post(f).status_code for f in frames] == [409, 409, 409]


# --- H6: GPS jitter at the boundary flipped buzzers every fix ---------------------------------------


def test_h6_boundary_jitter_does_not_flap(client, world, collar):
    collar.send("SAFE")
    edge_in, edge_out = (27.68962, 85.3280), (27.68975, 85.3280)  # either side of the inner edge
    for i in range(12):
        lat, lon = edge_in if i % 2 else edge_out
        collar.post(collar.frame(lat, lon))
    alerts = client.get("/api/v1/alerts", headers=world.viewer).json()
    assert alerts == []


def test_h6_bad_hdop_ignored(client, world, collar):
    collar.send("SAFE")
    for _ in range(6):
        assert collar.send("BREACH", hdop=8.0).json()["fix_used"] is False
    for _ in range(6):
        assert collar.send("BREACH", sats=3).json()["fix_used"] is False
    assert client.get("/api/v1/alerts", headers=world.viewer).json() == []


# --- H8: raw packet forwarded in an unencoded GET query string -------------------------------------


def test_h8_ingest_rejects_query_string_get(client, world, collar):
    frame = collar.frame(27.6893, 85.3278)
    h = {"X-Gateway-Key": world.gateway_key}
    assert client.get("/api/v1/ingest", params={"frame": frame}, headers=h).status_code == 405
    assert client.get("/receive-data", params={"data": "NODE_1,27.6892,85.3278"}).status_code == 404
    r = client.post("/api/v1/ingest", content=f"frame={frame}", headers={**h, "Content-Type": "text/plain"})
    assert r.status_code == 422


def test_admin_only_bootstrap(settings, db):
    from scripts.seed import ensure_admin

    with pytest.raises(SystemExit):
        ensure_admin(db, settings)  # no password configured
    prod_like = settings.model_copy(update={"admin_email": "Boss@Park.local", "admin_password": "a-strong-password-1"})
    assert ensure_admin(db, prod_like) is True
    assert ensure_admin(db, prod_like) is False
    assert db.query(Geofence).count() == 0 and db.query(Node).count() == 0
