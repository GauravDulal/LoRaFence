from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import generate_api_key, hash_api_key
from app.deps import admin, get_db
from app.models import Gateway, User
from app.schemas import GatewayCreate, GatewayOut, GatewayUpdate, GatewayWithKey
from app.services.audit import record

router = APIRouter()


def _with_key(gw: Gateway, key: str) -> GatewayWithKey:
    return GatewayWithKey(**GatewayOut.model_validate(gw).model_dump(), api_key=key)


@router.get("", response_model=list[GatewayOut])
def list_gateways(_: User = Depends(admin), db: Session = Depends(get_db)) -> list[Gateway]:
    return list(db.scalars(select(Gateway).order_by(Gateway.id)))


@router.post("", response_model=GatewayWithKey, status_code=201)
def create_gateway(body: GatewayCreate, actor: User = Depends(admin), db: Session = Depends(get_db)):
    if db.scalar(select(Gateway).where(Gateway.name == body.name)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Gateway name already exists")
    key = generate_api_key()
    gw = Gateway(name=body.name, api_key_hash=hash_api_key(key), api_key_prefix=key[:10])
    db.add(gw)
    db.flush()
    record(db, actor, "create", "gateway", gw.id, gw.name)
    db.commit()
    return _with_key(gw, key)


@router.post("/{gateway_id}/rotate-key", response_model=GatewayWithKey)
def rotate_key(gateway_id: int, actor: User = Depends(admin), db: Session = Depends(get_db)):
    gw = db.get(Gateway, gateway_id)
    if gw is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Gateway not found")
    key = generate_api_key()
    gw.api_key_hash, gw.api_key_prefix = hash_api_key(key), key[:10]
    record(db, actor, "rotate_key", "gateway", gw.id)
    db.commit()
    return _with_key(gw, key)


@router.patch("/{gateway_id}", response_model=GatewayOut)
def update_gateway(
    gateway_id: int, body: GatewayUpdate, actor: User = Depends(admin), db: Session = Depends(get_db)
) -> Gateway:
    gw = db.get(Gateway, gateway_id)
    if gw is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Gateway not found")
    gw.is_active = body.is_active
    record(db, actor, "update", "gateway", gw.id, f"is_active={body.is_active}")
    db.commit()
    return gw
