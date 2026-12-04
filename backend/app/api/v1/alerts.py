from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.deps import get_db, operator, viewer
from app.models import Alert, AlertKind, Node, User, utcnow
from app.schemas import AlertOut
from app.services.audit import record

router = APIRouter()


def _out(alert: Alert, node_uid: str) -> AlertOut:
    out = AlertOut.model_validate(alert)
    out.node_uid = node_uid
    return out


@router.get("", response_model=list[AlertOut])
def list_alerts(
    node_id: int | None = None,
    kind: AlertKind | None = None,
    unacknowledged: bool = False,
    limit: int = Query(default=200, ge=1, le=1000),
    _: User = Depends(viewer),
    db: Session = Depends(get_db),
) -> list[AlertOut]:
    q = select(Alert, Node.node_uid).join(Node, Node.id == Alert.node_id)
    if node_id is not None:
        q = q.where(Alert.node_id == node_id)
    if kind is not None:
        q = q.where(Alert.kind == kind)
    if unacknowledged:
        q = q.where(Alert.acknowledged_at.is_(None))
    rows = db.execute(q.order_by(Alert.id.desc()).limit(limit)).all()
    return [_out(a, uid) for a, uid in rows]


@router.post("/{alert_id}/ack", response_model=AlertOut)
def acknowledge(alert_id: int, actor: User = Depends(operator), db: Session = Depends(get_db)) -> AlertOut:
    alert = db.get(Alert, alert_id)
    if alert is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Alert not found")
    if alert.acknowledged_at is None:
        alert.acknowledged_at = utcnow()
        alert.acknowledged_by = actor.id
        record(db, actor, "ack", "alert", alert.id)
        db.commit()
    node = db.get(Node, alert.node_id)
    return _out(alert, node.node_uid if node else "")
