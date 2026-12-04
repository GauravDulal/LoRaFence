"""Telemetry ingest: authenticate the LF1 frame, run the zone engine, persist, raise alerts.

Pipeline (fixes AUDIT C3, H1, H3, H4, H8):
    parse/range-check → known active node → HMAC verify → replay check (seq) →
    zone engine step → persist telemetry + state + alerts (one transaction) → publish events
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.config import Settings
from app.core import protocol
from app.core.engine import EngineConfig, EngineState, Fix, step
from app.core.geo import Fence, GeofenceError
from app.core.security import decrypt_node_key
from app.models import Alert, AlertKind, Gateway, Node, NodeState, Telemetry, Zone, utcnow
from app.services.events import broadcaster


class IngestError(Exception):
    def __init__(self, status_code: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


@dataclass
class IngestResult:
    node: Node
    telemetry: Telemetry
    zone: Zone
    fix_used: bool
    alerts: list[Alert] = field(default_factory=list)


def engine_config(settings: Settings) -> EngineConfig:
    return EngineConfig(
        max_hdop=settings.engine_max_hdop,
        min_sats=settings.engine_min_sats,
        max_fix_age_s=settings.engine_max_fix_age_s,
        dwell=settings.engine_dwell_fixes,
        release_margin_m=settings.engine_release_margin_m,
    )


def _alert_message(node: Node, kind: str, zone_from: str | None, zone_to: str | None) -> str:
    if kind == "ZONE_MISMATCH":
        return f"{node.node_uid}: collar-reported zone disagrees with server evaluation"
    return f"{node.node_uid}: {zone_from or 'UNKNOWN'} -> {zone_to}"


def ingest_frame(
    db: Session,
    settings: Settings,
    gateway: Gateway,
    raw_frame: str,
    rssi: float | None,
    snr: float | None,
    now: datetime | None = None,
) -> IngestResult:
    now = now or utcnow()
    try:
        frame = protocol.parse(raw_frame)
    except protocol.FrameError as exc:
        raise IngestError(400, "invalid_frame", str(exc)) from exc

    node = db.scalar(select(Node).where(Node.node_uid == frame.node_uid))
    if node is None or not node.is_active:
        raise IngestError(422, "unknown_node", "Unknown or inactive node")
    if not protocol.verify(frame, decrypt_node_key(settings, node.hmac_key_enc)):
        raise IngestError(401, "bad_signature", "Frame authentication failed")
    if frame.seq <= node.last_seq:
        raise IngestError(409, "replay", "Sequence number already seen (replay or duplicate)")

    fix_time = datetime.fromtimestamp(frame.fix_unix, UTC)
    if fix_time > now + timedelta(days=1):
        raise IngestError(400, "invalid_frame", "fix time is in the future")

    state_row = node.state or NodeState(node_id=node.id)
    if node.state is None:
        db.add(state_row)
        node.state = state_row

    fix = Fix(
        lat=frame.lat,
        lon=frame.lon,
        hdop=frame.hdop,
        sats=frame.sats,
        fix_time=fix_time,
        recv_time=now,
        fix_ok=frame.sats > 0,
    )
    cfg = engine_config(settings)
    evaluated = Zone.UNKNOWN
    fix_used = False
    transition = None
    fence = None
    if node.geofence is not None:
        try:
            fence = Fence.from_rings(node.geofence.inner_ring, node.geofence.outer_ring)
        except GeofenceError:  # pragma: no cover - stored fences are validated on write
            fence = None
    if fence is not None:
        prev = EngineState(
            zone=state_row.zone.value if state_row.zone else "UNKNOWN",
            pending_zone=state_row.pending_zone.value if state_row.pending_zone else None,
            pending_count=state_row.pending_count or 0,
        )
        res = step(prev, fence, fix, cfg)
        evaluated = Zone(res.evaluated_zone)
        fix_used = res.fix_used
        transition = res.transition
        if res.state != prev:
            state_row.zone = Zone(res.state.zone)
            state_row.pending_zone = Zone(res.state.pending_zone) if res.state.pending_zone else None
            state_row.pending_count = res.state.pending_count
            if transition is not None:
                state_row.since = now

    telemetry = Telemetry(
        node_id=node.id,
        gateway_id=gateway.id,
        seq=frame.seq,
        fix_time=fix_time,
        recv_time=now,
        lat=frame.lat,
        lon=frame.lon,
        hdop=frame.hdop,
        sats=frame.sats,
        battery_mv=frame.battery_mv,
        rssi=rssi,
        snr=snr,
        reported_zone=Zone(frame.zone),
        evaluated_zone=evaluated,
        fix_ok=fix_used,
    )
    db.add(telemetry)
    db.flush()

    alerts: list[Alert] = []
    if transition is not None and transition.alert_kind:
        kind = transition.alert_kind
        alerts.append(
            Alert(
                node_id=node.id,
                kind=AlertKind(kind),
                zone_from=None if transition.zone_from == "UNKNOWN" else Zone(transition.zone_from),
                zone_to=Zone(transition.zone_to),
                telemetry_id=telemetry.id,
                message=_alert_message(node, kind, transition.zone_from, transition.zone_to),
            )
        )

    # Collar vs server disagreement (only counts trustworthy fixes with a collar verdict).
    if fix_used and frame.zone != "UNKNOWN" and evaluated != Zone.UNKNOWN:
        if frame.zone != evaluated.value:
            state_row.mismatch_count = (state_row.mismatch_count or 0) + 1
            if state_row.mismatch_count == cfg.dwell:
                alerts.append(
                    Alert(
                        node_id=node.id,
                        kind=AlertKind.ZONE_MISMATCH,
                        zone_from=Zone(frame.zone),
                        zone_to=evaluated,
                        telemetry_id=telemetry.id,
                        message=_alert_message(node, "ZONE_MISMATCH", None, None),
                    )
                )
        else:
            state_row.mismatch_count = 0

    for a in alerts:
        db.add(a)
    node.last_seq = frame.seq
    node.last_seen_at = now
    state_row.offline_alerted = False
    gateway.last_seen_at = now
    try:
        db.commit()
    except IntegrityError as exc:  # concurrent duplicate (node_id, seq)
        db.rollback()
        raise IngestError(409, "replay", "Sequence number already seen (replay or duplicate)") from exc

    zone = state_row.zone or Zone.UNKNOWN
    broadcaster.publish(
        {
            "type": "telemetry",
            "node_id": node.id,
            "node_uid": node.node_uid,
            "zone": zone.value,
            "telemetry": telemetry_payload(telemetry),
        }
    )
    for a in alerts:
        broadcaster.publish({"type": "alert", "alert": alert_payload(a, node.node_uid)})
    return IngestResult(node=node, telemetry=telemetry, zone=zone, fix_used=fix_used, alerts=alerts)


def telemetry_payload(t: Telemetry) -> dict:
    return {
        "id": t.id,
        "seq": t.seq,
        "fix_time": t.fix_time.isoformat(),
        "recv_time": t.recv_time.isoformat(),
        "lat": t.lat,
        "lon": t.lon,
        "hdop": t.hdop,
        "sats": t.sats,
        "battery_mv": t.battery_mv,
        "rssi": t.rssi,
        "snr": t.snr,
        "reported_zone": t.reported_zone.value,
        "evaluated_zone": t.evaluated_zone.value,
        "fix_ok": t.fix_ok,
    }


def alert_payload(a: Alert, node_uid: str) -> dict:
    return {
        "id": a.id,
        "node_id": a.node_id,
        "node_uid": node_uid,
        "kind": a.kind.value,
        "zone_from": a.zone_from.value if a.zone_from else None,
        "zone_to": a.zone_to.value if a.zone_to else None,
        "message": a.message,
        "created_at": a.created_at.isoformat() if a.created_at else None,
        "acknowledged_at": None,
        "acknowledged_by": None,
    }


def check_offline(db: Session, settings: Settings, now: datetime | None = None) -> list[Alert]:
    """Raise one OFFLINE alert per node that has been silent longer than the threshold."""
    now = now or utcnow()
    cutoff = now - timedelta(seconds=settings.offline_after_s)
    created: list[Alert] = []
    nodes = db.scalars(select(Node).where(Node.is_active.is_(True), Node.last_seen_at.is_not(None))).unique()
    for node in nodes:
        last = node.last_seen_at
        if last is not None and last.tzinfo is None:  # SQLite returns naive datetimes
            last = last.replace(tzinfo=UTC)
        if last is None or last >= cutoff:
            continue
        state = node.state or NodeState(node_id=node.id)
        if node.state is None:
            db.add(state)
        if state.offline_alerted:
            continue
        state.offline_alerted = True
        alert = Alert(
            node_id=node.id,
            kind=AlertKind.OFFLINE,
            message=f"{node.node_uid}: no telemetry for over {settings.offline_after_s} s",
        )
        db.add(alert)
        created.append(alert)
    if created:
        db.commit()
        for a in created:
            node_uid = db.get(Node, a.node_id).node_uid  # type: ignore[union-attr]
            broadcaster.publish({"type": "alert", "alert": alert_payload(a, node_uid)})
    return created
