from datetime import timedelta

from app.models import utcnow
from app.services.ingest import check_offline


def _alerts(client, world, **params):
    return client.get("/api/v1/alerts", params=params, headers=world.viewer).json()


def test_full_zone_lifecycle_creates_alerts(client, world, collar):
    assert collar.send("SAFE").json()["zone"] == "SAFE"  # baseline, no alert
    for _ in range(2):
        r = collar.send("BREACH")
        assert r.status_code == 202 and r.json()["zone"] == "SAFE"  # dwell
    r = collar.send("BREACH")
    assert r.json()["zone"] == "BREACH" and r.json()["alerts"] == ["BREACH"]
    for _ in range(3):
        r = collar.send("SAFE")
    assert r.json()["zone"] == "SAFE" and r.json()["alerts"] == ["RETURNED"]

    kinds = [a["kind"] for a in _alerts(client, world)]
    assert kinds == ["RETURNED", "BREACH"]
    node = client.get(f"/api/v1/nodes/{world.node_id}", headers=world.viewer).json()
    assert node["zone"] == "SAFE" and node["latest"]["seq"] == 7 and node["latest"]["rssi"] == -90.0
    tel = client.get(f"/api/v1/nodes/{world.node_id}/telemetry", headers=world.viewer).json()
    assert [t["seq"] for t in tel] == list(range(1, 8))
    assert [t["evaluated_zone"] for t in tel[:4]] == ["SAFE", "BREACH", "BREACH", "BREACH"]


def test_bad_quality_fixes_are_stored_but_do_not_alert(client, world, collar):
    collar.send("SAFE")
    for _ in range(5):
        r = collar.send("BREACH", hdop=9.9)
        assert r.json()["fix_used"] is False
    assert _alerts(client, world) == []
    tel = client.get(f"/api/v1/nodes/{world.node_id}/telemetry", headers=world.viewer).json()
    assert len(tel) == 6 and tel[-1]["fix_ok"] is False


def test_zone_mismatch_alert(client, world, collar):
    collar.send("SAFE")
    for _ in range(3):
        collar.send("SAFE", reported="BREACH")
    assert [a["kind"] for a in _alerts(client, world)] == ["ZONE_MISMATCH"]
    collar.send("SAFE")  # agreement resets the counter
    for _ in range(3):
        collar.send("SAFE", reported="WARNING")
    assert len(_alerts(client, world, kind="ZONE_MISMATCH")) == 2


def test_alert_acknowledge(client, world, collar):
    collar.send("WARNING")  # first fix from UNKNOWN -> WARNING alerts
    alert = _alerts(client, world)[0]
    assert alert["kind"] == "WARNING" and alert["node_uid"] == "NODE_1"
    r = client.post(f"/api/v1/alerts/{alert['id']}/ack", headers=world.operator)
    assert r.status_code == 200 and r.json()["acknowledged_at"]
    assert _alerts(client, world, unacknowledged=True) == []
    assert client.post("/api/v1/alerts/999/ack", headers=world.operator).status_code == 404


def test_offline_detection_alerts_once(client, world, collar, settings, db):
    collar.send("SAFE")
    later = utcnow() + timedelta(seconds=settings.offline_after_s + 5)
    assert len(check_offline(db, settings, now=later)) == 1
    assert check_offline(db, settings, now=later) == []
    collar.send("SAFE")  # node is back: re-arms the offline alert
    db.expire_all()
    assert len(check_offline(db, settings, now=utcnow() + timedelta(seconds=settings.offline_after_s + 5))) == 1


def test_node_without_geofence_still_records(client, world, collar):
    client.patch(f"/api/v1/nodes/{world.node_id}", json={"geofence_id": None}, headers=world.admin)
    r = collar.send("BREACH")
    assert r.status_code == 202 and r.json()["evaluated_zone"] == "UNKNOWN"


def test_ingest_rejections(client, world, collar):
    good = collar.frame(27.6893, 85.3278)
    assert collar.client.post("/api/v1/ingest", json={"frame": good}).status_code == 401
    assert (
        collar.client.post("/api/v1/ingest", json={"frame": good}, headers={"X-Gateway-Key": "lfg_wrong"}).status_code
        == 401
    )
    assert collar.post("LF1|bad").status_code == 422  # schema: too short
    assert collar.post("LF1|NODE_1|1|1|bad|bad|9|9|1|S|0000000000000000").status_code == 400
    other = collar.frame(27.6893, 85.3278, key=b"\x01" * 32)
    assert collar.post(other).status_code == 401
    unknown = good.replace("NODE_1", "NODE_9")
    assert collar.post(unknown).status_code == 422
    assert collar.post(good).status_code == 202
    assert collar.post(good).status_code == 409  # replay
    future = collar.frame(27.6893, 85.3278, fix_unix=4_000_000_000)
    assert collar.post(future).status_code == 400


def test_ingest_rate_limit(app, collar):
    from app.core.ratelimit import RateLimiter

    app.state.ingest_limiter = RateLimiter(2)
    codes = [collar.send("SAFE").status_code for _ in range(3)]
    assert codes == [202, 202, 429]


def test_inactive_gateway_and_node_rejected(client, world, collar):
    client.patch(f"/api/v1/nodes/{world.node_id}", json={"is_active": False}, headers=world.admin)
    assert collar.send("SAFE").status_code == 422
    client.patch(f"/api/v1/nodes/{world.node_id}", json={"is_active": True}, headers=world.admin)
    gw = client.get("/api/v1/gateways", headers=world.admin).json()[0]
    client.patch(f"/api/v1/gateways/{gw['id']}", json={"is_active": False}, headers=world.admin)
    assert collar.send("SAFE").status_code == 401
