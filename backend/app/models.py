"""SQLAlchemy ORM models. Portable across SQLite (dev/test) and PostgreSQL (prod)."""

from __future__ import annotations

import enum
from datetime import UTC, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Enum,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.types import TypeDecorator

from app.db import Base


class UTCDateTime(TypeDecorator):
    """Timezone-aware UTC datetimes on every backend (SQLite returns naive values)."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is not None and value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return value

    def process_result_value(self, value, dialect):
        if value is not None and value.tzinfo is None:
            value = value.replace(tzinfo=UTC)
        return value


def utcnow() -> datetime:
    return datetime.now(UTC)


class Role(str, enum.Enum):
    admin = "admin"
    operator = "operator"
    viewer = "viewer"


class Zone(str, enum.Enum):
    SAFE = "SAFE"
    WARNING = "WARNING"
    BREACH = "BREACH"
    UNKNOWN = "UNKNOWN"


class AlertKind(str, enum.Enum):
    WARNING = "WARNING"
    BREACH = "BREACH"
    RETURNED = "RETURNED"
    OFFLINE = "OFFLINE"
    ZONE_MISMATCH = "ZONE_MISMATCH"


_tz = UTCDateTime()


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[Role] = mapped_column(Enum(Role, name="role", native_enum=False, length=16), default=Role.viewer)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    token_version: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(_tz, default=utcnow)
    last_login_at: Mapped[datetime | None] = mapped_column(_tz, nullable=True)


class Gateway(Base):
    __tablename__ = "gateways"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(64), unique=True)
    api_key_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    api_key_prefix: Mapped[str] = mapped_column(String(12))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(_tz, default=utcnow)
    last_seen_at: Mapped[datetime | None] = mapped_column(_tz, nullable=True)


class Geofence(Base):
    __tablename__ = "geofences"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    name: Mapped[str] = mapped_column(String(80), unique=True)
    description: Mapped[str] = mapped_column(Text, default="")
    # Rings stored as [[lat, lon], ...] (not closed). JSON is portable across SQLite/Postgres.
    inner_ring: Mapped[list] = mapped_column(JSON)
    outer_ring: Mapped[list] = mapped_column(JSON)
    margin_m: Mapped[float] = mapped_column(Float)
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_at: Mapped[datetime] = mapped_column(_tz, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(_tz, default=utcnow, onupdate=utcnow)


class Node(Base):
    __tablename__ = "nodes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    node_uid: Mapped[str] = mapped_column(String(16), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(80))
    species: Mapped[str] = mapped_column(String(40), default="")
    color: Mapped[str] = mapped_column(String(7), default="#e11d48")
    hmac_key_enc: Mapped[str] = mapped_column(Text)
    last_seq: Mapped[int] = mapped_column(Integer, default=-1)
    geofence_id: Mapped[int | None] = mapped_column(ForeignKey("geofences.id", ondelete="SET NULL"), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(_tz, default=utcnow)
    last_seen_at: Mapped[datetime | None] = mapped_column(_tz, nullable=True)

    geofence: Mapped[Geofence | None] = relationship(lazy="joined")
    state: Mapped[NodeState | None] = relationship(
        back_populates="node", uselist=False, cascade="all, delete-orphan", lazy="joined"
    )


class NodeState(Base):
    __tablename__ = "node_state"

    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"), primary_key=True)
    zone: Mapped[Zone] = mapped_column(Enum(Zone, name="zone", native_enum=False, length=16), default=Zone.UNKNOWN)
    pending_zone: Mapped[Zone | None] = mapped_column(
        Enum(Zone, name="zone", native_enum=False, length=16), nullable=True
    )
    pending_count: Mapped[int] = mapped_column(Integer, default=0)
    mismatch_count: Mapped[int] = mapped_column(Integer, default=0)
    offline_alerted: Mapped[bool] = mapped_column(Boolean, default=False)
    since: Mapped[datetime] = mapped_column(_tz, default=utcnow)

    node: Mapped[Node] = relationship(back_populates="state")


class Telemetry(Base):
    __tablename__ = "telemetry"
    __table_args__ = (
        UniqueConstraint("node_id", "seq", name="uq_telemetry_node_seq"),
        Index("ix_telemetry_node_recv", "node_id", "recv_time"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"))
    gateway_id: Mapped[int | None] = mapped_column(ForeignKey("gateways.id", ondelete="SET NULL"), nullable=True)
    seq: Mapped[int] = mapped_column(Integer)
    fix_time: Mapped[datetime] = mapped_column(_tz)
    recv_time: Mapped[datetime] = mapped_column(_tz, default=utcnow)
    lat: Mapped[float] = mapped_column(Float)
    lon: Mapped[float] = mapped_column(Float)
    hdop: Mapped[float] = mapped_column(Float)
    sats: Mapped[int] = mapped_column(Integer)
    battery_mv: Mapped[int] = mapped_column(Integer)
    rssi: Mapped[float | None] = mapped_column(Float, nullable=True)
    snr: Mapped[float | None] = mapped_column(Float, nullable=True)
    reported_zone: Mapped[Zone] = mapped_column(Enum(Zone, name="zone", native_enum=False, length=16))
    evaluated_zone: Mapped[Zone] = mapped_column(Enum(Zone, name="zone", native_enum=False, length=16))
    fix_ok: Mapped[bool] = mapped_column(Boolean)


class Alert(Base):
    __tablename__ = "alerts"
    __table_args__ = (Index("ix_alerts_created", "created_at"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    node_id: Mapped[int] = mapped_column(ForeignKey("nodes.id", ondelete="CASCADE"), index=True)
    kind: Mapped[AlertKind] = mapped_column(Enum(AlertKind, name="alert_kind", native_enum=False, length=16))
    zone_from: Mapped[Zone | None] = mapped_column(Enum(Zone, name="zone", native_enum=False, length=16), nullable=True)
    zone_to: Mapped[Zone | None] = mapped_column(Enum(Zone, name="zone", native_enum=False, length=16), nullable=True)
    telemetry_id: Mapped[int | None] = mapped_column(ForeignKey("telemetry.id", ondelete="SET NULL"), nullable=True)
    message: Mapped[str] = mapped_column(String(255), default="")
    created_at: Mapped[datetime] = mapped_column(_tz, default=utcnow)
    acknowledged_by: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    acknowledged_at: Mapped[datetime | None] = mapped_column(_tz, nullable=True)


class AuditLog(Base):
    __tablename__ = "audit_log"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    action: Mapped[str] = mapped_column(String(64))
    entity: Mapped[str] = mapped_column(String(32))
    entity_id: Mapped[str] = mapped_column(String(64), default="")
    detail: Mapped[str] = mapped_column(Text, default="")
    at: Mapped[datetime] = mapped_column(_tz, default=utcnow)
