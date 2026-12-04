"""Pydantic v2 request/response models. Strict validation at the API boundary."""

from __future__ import annotations

from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.models import AlertKind, Role, Zone

NodeUid = Annotated[str, StringConstraints(pattern=r"^[A-Z0-9_]{1,16}$")]
Name = Annotated[str, StringConstraints(min_length=1, max_length=80, strip_whitespace=True)]
HexColor = Annotated[str, StringConstraints(pattern=r"^#[0-9a-fA-F]{6}$")]
Password = Annotated[str, StringConstraints(min_length=12, max_length=128)]
# Deliberately permissive: internal deployments use reserved TLDs such as .local, which EmailStr rejects.
Email = Annotated[
    str, StringConstraints(strip_whitespace=True, to_lower=True, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
]
LatLon = Annotated[list[float], Field(min_length=2, max_length=2)]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---- auth / users ----------------------------------------------------------------------------
class LoginIn(BaseModel):
    email: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=254)]
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]


class UserOut(ORM):
    id: int
    email: str
    role: Role
    is_active: bool
    created_at: datetime
    last_login_at: datetime | None


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"  # noqa: S105 - OAuth token type, not a secret
    expires_in: int
    user: UserOut


class UserCreate(BaseModel):
    email: Email
    password: Password
    role: Role = Role.viewer


class UserUpdate(BaseModel):
    role: Role | None = None
    is_active: bool | None = None
    password: Password | None = None


# ---- gateways --------------------------------------------------------------------------------
class GatewayCreate(BaseModel):
    name: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,64}$")]


class GatewayOut(ORM):
    id: int
    name: str
    api_key_prefix: str
    is_active: bool
    created_at: datetime
    last_seen_at: datetime | None


class GatewayUpdate(BaseModel):
    is_active: bool


class GatewayWithKey(GatewayOut):
    api_key: str = Field(description="Shown once. Store it in the gateway's secrets.h")


# ---- geofences -------------------------------------------------------------------------------
class GeofenceIn(BaseModel):
    name: Name
    description: Annotated[str, StringConstraints(max_length=1000)] = ""
    inner_ring: Annotated[list[LatLon], Field(min_length=3, max_length=64)]
    outer_ring: Annotated[list[LatLon], Field(min_length=3, max_length=64)] | None = Field(
        default=None, description="Omit to derive the outer ring as a buffer of margin_m metres"
    )
    margin_m: Annotated[float, Field(ge=5, le=2000)] = 20.0


class GeofenceOut(ORM):
    id: int
    name: str
    description: str
    inner_ring: list[list[float]]
    outer_ring: list[list[float]]
    margin_m: float
    version: int
    updated_at: datetime
    clearance_m: float = 0.0


class GeofenceValidation(BaseModel):
    valid: bool
    errors: list[str] = []
    outer_ring: list[list[float]] | None = None
    clearance_m: float | None = None


# ---- nodes & telemetry -----------------------------------------------------------------------
class TelemetryOut(ORM):
    id: int
    seq: int
    fix_time: datetime
    recv_time: datetime
    lat: float
    lon: float
    hdop: float
    sats: int
    battery_mv: int
    rssi: float | None
    snr: float | None
    reported_zone: Zone
    evaluated_zone: Zone
    fix_ok: bool


class NodeCreate(BaseModel):
    node_uid: NodeUid
    display_name: Name
    species: Annotated[str, StringConstraints(max_length=40, strip_whitespace=True)] = ""
    color: HexColor = "#e11d48"
    geofence_id: int | None = None


class NodeUpdate(BaseModel):
    display_name: Name | None = None
    species: Annotated[str, StringConstraints(max_length=40, strip_whitespace=True)] | None = None
    color: HexColor | None = None
    geofence_id: int | None = None
    is_active: bool | None = None


class NodeOut(ORM):
    id: int
    node_uid: str
    display_name: str
    species: str
    color: str
    geofence_id: int | None
    is_active: bool
    last_seen_at: datetime | None
    zone: Zone = Zone.UNKNOWN
    latest: TelemetryOut | None = None


class NodeKeyOut(BaseModel):
    node: NodeOut
    hmac_key_hex: str = Field(description="Shown once. Flash into the collar's secrets.h")


# ---- ingest ----------------------------------------------------------------------------------
class IngestIn(BaseModel):
    frame: Annotated[str, StringConstraints(min_length=10, max_length=120)]
    rssi: Annotated[float, Field(ge=-200, le=50)] | None = None
    snr: Annotated[float, Field(ge=-50, le=50)] | None = None


class IngestOut(BaseModel):
    status: str = "accepted"
    node_uid: str
    seq: int
    evaluated_zone: Zone
    zone: Zone
    fix_used: bool
    alerts: list[AlertKind] = []


# ---- alerts ----------------------------------------------------------------------------------
class AlertOut(ORM):
    id: int
    node_id: int
    node_uid: str = ""
    kind: AlertKind
    zone_from: Zone | None
    zone_to: Zone | None
    message: str
    created_at: datetime
    acknowledged_at: datetime | None
    acknowledged_by: int | None
