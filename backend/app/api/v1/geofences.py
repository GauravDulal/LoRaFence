from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.geo import Fence, GeofenceError, build_outer_ring
from app.deps import admin, get_db, operator, viewer
from app.models import Geofence, User
from app.schemas import GeofenceIn, GeofenceOut, GeofenceValidation
from app.services.audit import record

router = APIRouter()


def resolve_rings(body: GeofenceIn, min_margin_m: float) -> tuple[list, list, Fence]:
    """Return (inner, outer, fence) or raise GeofenceError. Enforces inner ⊂ outer (AUDIT C2)."""
    inner = [list(p) for p in body.inner_ring]
    outer = [list(p) for p in body.outer_ring] if body.outer_ring else build_outer_ring(inner, body.margin_m)
    fence = Fence.from_rings(inner, outer, min_margin_m=min(min_margin_m, body.margin_m))
    return inner, outer, fence


def _out(g: Geofence) -> GeofenceOut:
    out = GeofenceOut.model_validate(g)
    out.clearance_m = round(Fence.from_rings(g.inner_ring, g.outer_ring).clearance_m, 2)
    return out


def _min_margin(request: Request) -> float:
    return request.app.state.settings.geofence_min_margin_m


@router.get("", response_model=list[GeofenceOut])
def list_geofences(_: User = Depends(viewer), db: Session = Depends(get_db)) -> list[GeofenceOut]:
    return [_out(g) for g in db.scalars(select(Geofence).order_by(Geofence.id))]


@router.get("/{geofence_id}", response_model=GeofenceOut)
def get_geofence(geofence_id: int, _: User = Depends(viewer), db: Session = Depends(get_db)) -> GeofenceOut:
    g = db.get(Geofence, geofence_id)
    if g is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Geofence not found")
    return _out(g)


@router.post("/validate", response_model=GeofenceValidation)
def validate_geofence(body: GeofenceIn, request: Request, _: User = Depends(operator)) -> GeofenceValidation:
    try:
        _, outer, fence = resolve_rings(body, _min_margin(request))
    except GeofenceError as exc:
        return GeofenceValidation(valid=False, errors=[str(exc)])
    return GeofenceValidation(valid=True, outer_ring=outer, clearance_m=round(fence.clearance_m, 2))


@router.post("", response_model=GeofenceOut, status_code=201)
def create_geofence(
    body: GeofenceIn, request: Request, actor: User = Depends(admin), db: Session = Depends(get_db)
) -> GeofenceOut:
    try:
        inner, outer, _ = resolve_rings(body, _min_margin(request))
    except GeofenceError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    if db.scalar(select(Geofence).where(Geofence.name == body.name)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Geofence name already exists")
    g = Geofence(
        name=body.name, description=body.description, inner_ring=inner, outer_ring=outer, margin_m=body.margin_m
    )
    db.add(g)
    db.flush()
    record(db, actor, "create", "geofence", g.id, g.name)
    db.commit()
    return _out(g)


@router.put("/{geofence_id}", response_model=GeofenceOut)
def update_geofence(
    geofence_id: int,
    body: GeofenceIn,
    request: Request,
    actor: User = Depends(admin),
    db: Session = Depends(get_db),
) -> GeofenceOut:
    g = db.get(Geofence, geofence_id)
    if g is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Geofence not found")
    try:
        inner, outer, _ = resolve_rings(body, _min_margin(request))
    except GeofenceError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    clash = db.scalar(select(Geofence).where(Geofence.name == body.name, Geofence.id != g.id))
    if clash:
        raise HTTPException(status.HTTP_409_CONFLICT, "Geofence name already exists")
    g.name, g.description, g.margin_m = body.name, body.description, body.margin_m
    g.inner_ring, g.outer_ring = inner, outer
    g.version += 1
    record(db, actor, "update", "geofence", g.id, f"version={g.version}")
    db.commit()
    return _out(g)


@router.delete("/{geofence_id}", status_code=204)
def delete_geofence(geofence_id: int, actor: User = Depends(admin), db: Session = Depends(get_db)) -> None:
    g = db.get(Geofence, geofence_id)
    if g is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Geofence not found")
    record(db, actor, "delete", "geofence", g.id, g.name)
    db.delete(g)
    db.commit()
