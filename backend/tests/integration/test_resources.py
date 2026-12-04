from tests.conftest import INNER, VECTORS

LEGACY_OUTER = [[27.688800, 85.328268], [27.689017, 85.327027], [27.689680, 85.327534], [27.689683, 85.328488]]


def test_geofence_crud_and_validation(client, world):
    g = client.get(f"/api/v1/geofences/{world.geofence_id}", headers=world.viewer).json()
    assert g["clearance_m"] >= 19.5 and len(g["outer_ring"]) >= 4

    v = client.post("/api/v1/geofences/validate", json={"name": "x", "inner_ring": INNER, "outer_ring": LEGACY_OUTER},
                    headers=world.operator).json()  # fmt: skip
    assert v["valid"] is False and "contain" in v["errors"][0]
    v = client.post("/api/v1/geofences/validate", json={"name": "x", "inner_ring": INNER, "margin_m": 30},
                    headers=world.operator).json()  # fmt: skip
    assert v["valid"] is True and v["clearance_m"] >= 29.5

    explicit = {"name": "Explicit", "inner_ring": INNER, "outer_ring": VECTORS["geofence"]["outer"], "margin_m": 20}
    r = client.post("/api/v1/geofences", json=explicit, headers=world.admin)
    assert r.status_code == 201
    gid = r.json()["id"]
    assert client.post("/api/v1/geofences", json=explicit, headers=world.admin).status_code == 409

    upd = dict(explicit, name="Explicit v2", outer_ring=None, margin_m=40)
    r = client.put(f"/api/v1/geofences/{gid}", json=upd, headers=world.admin)
    assert r.status_code == 200 and r.json()["version"] == 2 and r.json()["clearance_m"] >= 39.5
    bad = dict(upd, outer_ring=LEGACY_OUTER)
    assert client.put(f"/api/v1/geofences/{gid}", json=bad, headers=world.admin).status_code == 422
    clash = dict(upd, name="Demo")
    assert client.put(f"/api/v1/geofences/{gid}", json=clash, headers=world.admin).status_code == 409
    assert client.put("/api/v1/geofences/999", json=upd, headers=world.admin).status_code == 404
    assert client.get("/api/v1/geofences/999", headers=world.viewer).status_code == 404
    assert client.delete(f"/api/v1/geofences/{gid}", headers=world.admin).status_code == 204
    assert len(client.get("/api/v1/geofences", headers=world.viewer).json()) == 1


def test_deleting_assigned_geofence_detaches_node(client, world):
    assert client.delete(f"/api/v1/geofences/{world.geofence_id}", headers=world.admin).status_code == 204
    node = client.get(f"/api/v1/nodes/{world.node_id}", headers=world.viewer).json()
    assert node["geofence_id"] is None


def test_node_management_and_key_rotation(client, world, collar):
    assert collar.send("SAFE").status_code == 202
    r = client.post("/api/v1/nodes", json={"node_uid": "NODE_1", "display_name": "dup"}, headers=world.admin)
    assert r.status_code == 409
    r = client.post("/api/v1/nodes", json={"node_uid": "TIGER_2", "display_name": "T", "geofence_id": 999},
                    headers=world.admin)  # fmt: skip
    assert r.status_code == 422
    r = client.patch(f"/api/v1/nodes/{world.node_id}", json={"color": "#00ff00", "species": "Elephant"},
                     headers=world.admin)  # fmt: skip
    assert r.json()["color"] == "#00ff00" and r.json()["species"] == "Elephant"
    assert client.patch(f"/api/v1/nodes/{world.node_id}", json={"color": "red"}, headers=world.admin).status_code == 422

    old_key = world.node_key
    r = client.post(f"/api/v1/nodes/{world.node_id}/rotate-key", headers=world.admin)
    new_key = bytes.fromhex(r.json()["hmac_key_hex"])
    assert new_key != old_key
    collar.seq = 0  # seq restarts after re-flash
    assert collar.post(collar.frame(27.6893, 85.3278, key=old_key)).status_code == 401
    collar.w.node_key = new_key
    assert collar.send("SAFE").status_code == 202
    nodes = client.get("/api/v1/nodes", headers=world.viewer).json()
    assert all("hmac" not in k for n in nodes for k in n)
    assert client.get("/api/v1/nodes/999", headers=world.viewer).status_code == 404


def test_firmware_config_header(client, world):
    r = client.get(f"/api/v1/nodes/{world.node_id}/firmware-config", headers=world.admin)
    assert r.status_code == 200
    text = r.text
    assert '#define LF_NODE_UID "NODE_1"' in text and "LF_INNER_RING" in text and "LF_OUTER_RING" in text
    assert world.node_key.hex() not in text  # never ships secrets
    client.patch(f"/api/v1/nodes/{world.node_id}", json={"geofence_id": None}, headers=world.admin)
    assert client.get(f"/api/v1/nodes/{world.node_id}/firmware-config", headers=world.admin).status_code == 409


def test_telemetry_filters_and_csv(client, world, collar):
    for _ in range(3):
        collar.send("SAFE")
    t = client.get(f"/api/v1/nodes/{world.node_id}/telemetry", params={"limit": 2}, headers=world.viewer).json()
    assert [x["seq"] for x in t] == [2, 3]
    since = t[0]["recv_time"]
    window = {"since": since, "until": "2100-01-01T00:00:00Z"}
    t2 = client.get(f"/api/v1/nodes/{world.node_id}/telemetry", params=window, headers=world.viewer).json()
    assert [x["seq"] for x in t2] == [2, 3]
    r = client.get(f"/api/v1/nodes/{world.node_id}/telemetry.csv", params={"since": "2000-01-01T00:00:00Z"},
                   headers=world.viewer)  # fmt: skip
    assert r.headers["content-type"].startswith("text/csv")
    assert 'filename="NODE_1_telemetry.csv"' in r.headers["content-disposition"]
    lines = r.text.strip().splitlines()
    assert lines[0].startswith("node_uid,seq") and len(lines) == 4


def test_gateways(client, world):
    r = client.post("/api/v1/gateways", json={"name": "gw-1"}, headers=world.admin)
    assert r.status_code == 409
    assert client.post("/api/v1/gateways", json={"name": "bad name!"}, headers=world.admin).status_code == 422
    gw = client.get("/api/v1/gateways", headers=world.admin).json()[0]
    assert "api_key" not in gw and gw["api_key_prefix"].startswith("lfg_")
    r = client.post(f"/api/v1/gateways/{gw['id']}/rotate-key", headers=world.admin)
    assert r.json()["api_key"] != world.gateway_key
    assert client.post("/api/v1/gateways/999/rotate-key", headers=world.admin).status_code == 404
    assert client.patch("/api/v1/gateways/999", json={"is_active": False}, headers=world.admin).status_code == 404


def test_health_and_headers(client):
    r = client.get("/api/v1/healthz")
    assert r.json()["status"] == "ok"
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["X-Frame-Options"] == "DENY"
    assert "default-src 'self'" in r.headers["Content-Security-Policy"]
    assert r.headers["Cache-Control"] == "no-store"
    assert r.headers["X-Request-ID"]
    assert client.get("/api/v1/readyz").json() == {"status": "ready"}


def test_validation_errors_do_not_echo_input(client, world):
    payload = "<script>alert(1)</script>"
    r = client.post("/api/v1/nodes", json={"node_uid": payload, "display_name": "x"}, headers=world.admin)
    assert r.status_code == 422 and payload not in r.text
    assert r.json()["error"]["code"] == "validation_error"


def test_unknown_routes_404_json(client):
    r = client.get("/api/v1/nope")
    assert r.status_code == 404 and r.json()["error"]["code"] == "not_found"
