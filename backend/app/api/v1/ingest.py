from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.config import Settings
from app.deps import current_gateway, get_db, get_settings_dep
from app.models import Gateway
from app.schemas import IngestIn, IngestOut
from app.services.ingest import IngestError, ingest_frame

router = APIRouter()


@router.post("/ingest", response_model=IngestOut, status_code=202)
def ingest(
    body: IngestIn,
    request: Request,
    gateway: Gateway = Depends(current_gateway),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings_dep),
) -> IngestOut:
    """Accept one signed LF1 frame from an authenticated gateway (replaces legacy GET /receive-data)."""
    if not request.app.state.ingest_limiter.allow(f"gw:{gateway.id}"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Ingest rate limit exceeded")
    try:
        res = ingest_frame(db, settings, gateway, body.frame, body.rssi, body.snr)
    except IngestError as exc:
        raise HTTPException(exc.status_code, exc.message) from exc
    return IngestOut(
        node_uid=res.node.node_uid,
        seq=res.telemetry.seq,
        evaluated_zone=res.telemetry.evaluated_zone,
        zone=res.zone,
        fix_used=res.fix_used,
        alerts=[a.kind for a in res.alerts],
    )
