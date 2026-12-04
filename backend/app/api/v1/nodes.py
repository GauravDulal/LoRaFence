import csv
import io
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import PlainTextResponse, StreamingResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import encrypt_node_key, generate_node_key
from app.deps import admin, get_db, viewer
from app.models import Geofence, Node, NodeState, Telemetry, User, Zone
from app.schemas import NodeCreate, NodeKeyOut, NodeOut, NodeUpdate, TelemetryOut
from app.services.audit import record

router = APIRouter()
_CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _latest(db: Session, node_id: int) -> Telemetry | None:
    return db.scalar(select(Telemetry).where(Telemetry.node_id == node_id).order_by(Telemetry.seq.desc()).limit(1))


def node_out(db: Session, node: Node) -> NodeOut:
    out = NodeOut.model_validate(node)
    out.zone = node.state.zone if node.state else Zone.UNKNOWN
    latest = _latest(db, node.id)
    out.latest = TelemetryOut.model_validate(latest) if latest else None
    return out


def _get(db: Session, node_id: int) -> Node:
    node = db.get(Node, node_id)
    if node is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Node not found")
    return node


def _check_geofence(db: Session, geofence_id: int | None) -> None:
    if geofence_id is not None and db.get(Geofence, geofence_id) is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Geofence does not exist")


@router.get("", response_model=list[NodeOut])
def list_nodes(_: User = Depends(viewer), db: Session = Depends(get_db)) -> list[NodeOut]:
    return [node_out(db, n) for n in db.scalars(select(Node).order_by(Node.id)).unique()]


@router.get("/{node_id}", response_model=NodeOut)
def get_node(node_id: int, _: User = Depends(viewer), db: Session = Depends(get_db)) -> NodeOut:
    return node_out(db, _get(db, node_id))


@router.post("", response_model=NodeKeyOut, status_code=201)
def create_node(
    body: NodeCreate, request: Request, actor: User = Depends(admin), db: Session = Depends(get_db)
) -> NodeKeyOut:
    if db.scalar(select(Node).where(Node.node_uid == body.node_uid)):
        raise HTTPException(status.HTTP_409_CONFLICT, "node_uid already registered")
    _check_geofence(db, body.geofence_id)
    key = generate_node_key()
    node = Node(**body.model_dump(), hmac_key_enc=encrypt_node_key(request.app.state.settings, key))
    node.state = NodeState()
    db.add(node)
    db.flush()
    record(db, actor, "create", "node", node.id, node.node_uid)
    db.commit()
    return NodeKeyOut(node=node_out(db, node), hmac_key_hex=key.hex())


@router.patch("/{node_id}", response_model=NodeOut)
def update_node(node_id: int, body: NodeUpdate, actor: User = Depends(admin), db: Session = Depends(get_db)) -> NodeOut:
    node = _get(db, node_id)
    data = body.model_dump(exclude_unset=True)
    if "geofence_id" in data:
        _check_geofence(db, data["geofence_id"])
        if data["geofence_id"] != node.geofence_id and node.state:
            node.state.zone, node.state.pending_zone, node.state.pending_count = Zone.UNKNOWN, None, 0
    for k, v in data.items():
        setattr(node, k, v)
    record(db, actor, "update", "node", node.id, ",".join(sorted(data)))
    db.commit()
    db.refresh(node)
    return node_out(db, node)


@router.post("/{node_id}/rotate-key", response_model=NodeKeyOut)
def rotate_node_key(
    node_id: int, request: Request, actor: User = Depends(admin), db: Session = Depends(get_db)
) -> NodeKeyOut:
    """New HMAC key; sequence numbering restarts (the collar is re-flashed with the new key)."""
    node = _get(db, node_id)
    key = generate_node_key()
    node.hmac_key_enc = encrypt_node_key(request.app.state.settings, key)
    node.last_seq = -1
    record(db, actor, "rotate_key", "node", node.id)
    db.commit()
    return NodeKeyOut(node=node_out(db, node), hmac_key_hex=key.hex())


@router.get("/{node_id}/telemetry", response_model=list[TelemetryOut])
def node_telemetry(
    node_id: int,
    since: datetime | None = None,
    until: datetime | None = None,
    limit: int = Query(default=500, ge=1, le=5000),
    _: User = Depends(viewer),
    db: Session = Depends(get_db),
) -> list[Telemetry]:
    _get(db, node_id)
    q = select(Telemetry).where(Telemetry.node_id == node_id)
    if since:
        q = q.where(Telemetry.recv_time >= since)
    if until:
        q = q.where(Telemetry.recv_time <= until)
    rows = list(db.scalars(q.order_by(Telemetry.seq.desc()).limit(limit)))
    rows.reverse()
    return rows


def _csv_safe(value: object) -> str:
    s = "" if value is None else str(value)
    return "'" + s if s.startswith(_CSV_FORMULA_PREFIXES) else s


@router.get("/{node_id}/telemetry.csv")
def node_telemetry_csv(
    node_id: int,
    since: datetime | None = None,
    until: datetime | None = None,
    _: User = Depends(viewer),
    db: Session = Depends(get_db),
) -> StreamingResponse:
    node = _get(db, node_id)
    q = select(Telemetry).where(Telemetry.node_id == node_id)
    if since:
        q = q.where(Telemetry.recv_time >= since)
    if until:
        q = q.where(Telemetry.recv_time <= until)
    rows = db.scalars(q.order_by(Telemetry.seq).limit(100_000))
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["node_uid", "seq", "fix_time", "recv_time", "lat", "lon", "hdop", "sats", "battery_mv",
                "rssi", "snr", "reported_zone", "evaluated_zone", "fix_ok"])  # fmt: skip
    for t in rows:
        w.writerow([_csv_safe(v) for v in (
            node.node_uid, t.seq, t.fix_time.isoformat(), t.recv_time.isoformat(), f"{t.lat:.6f}",
            f"{t.lon:.6f}", t.hdop, t.sats, t.battery_mv, t.rssi, t.snr, t.reported_zone.value,
            t.evaluated_zone.value, t.fix_ok)])  # fmt: skip
    buf.seek(0)
    filename = f"{node.node_uid}_telemetry.csv"
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/{node_id}/firmware-config", response_class=PlainTextResponse)
def firmware_config(node_id: int, _: User = Depends(admin), db: Session = Depends(get_db)) -> str:
    """config header for the collar: node id + geofence rings (the HMAC key is NOT included)."""
    from app.services.firmware import render_geofence_header

    node = _get(db, node_id)
    if node.geofence is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "Assign a geofence to the node first")
    return render_geofence_header(node.node_uid, node.geofence)
