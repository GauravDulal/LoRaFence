"""Audit trail for administrative actions."""

from __future__ import annotations

from sqlalchemy.orm import Session

from app.models import AuditLog, User


def record(db: Session, actor: User | None, action: str, entity: str, entity_id: object, detail: str = "") -> None:
    db.add(
        AuditLog(
            actor_id=actor.id if actor else None,
            action=action,
            entity=entity,
            entity_id=str(entity_id),
            detail=detail[:2000],
        )
    )
