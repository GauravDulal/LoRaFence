"""FastAPI dependencies: settings, DB session, authentication and role guards."""

from __future__ import annotations

from collections.abc import Callable, Iterator

from fastapi import Depends, Header, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings
from app.core.security import TokenError, decode_token, hash_api_key
from app.db import session_factory
from app.models import Gateway, Role, User

_ROLE_RANK = {Role.viewer: 0, Role.operator: 1, Role.admin: 2}
_bearer = HTTPBearer(auto_error=False)


def get_settings_dep(request: Request) -> Settings:
    return request.app.state.settings


def get_db() -> Iterator[Session]:
    db = session_factory()()
    try:
        yield db
    finally:
        db.close()


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def user_from_access_token(db: Session, settings: Settings, token: str) -> User:
    try:
        payload = decode_token(settings, token, kind="access")
        user_id = int(payload["sub"])
    except (TokenError, ValueError, KeyError) as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token") from exc
    user = db.get(User, user_id)
    if user is None or not user.is_active or user.token_version != payload.get("tv"):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token")
    return user


def current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings_dep),
) -> User:
    if creds is None or creds.scheme.lower() != "bearer":
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated", headers={"WWW-Authenticate": "Bearer"})
    return user_from_access_token(db, settings, creds.credentials)


def require_role(minimum: Role) -> Callable[..., User]:
    def guard(user: User = Depends(current_user)) -> User:
        if _ROLE_RANK[user.role] < _ROLE_RANK[minimum]:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Insufficient role")
        return user

    return guard


def current_gateway(
    x_gateway_key: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> Gateway:
    if not x_gateway_key:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Missing X-Gateway-Key")
    gw = db.scalar(select(Gateway).where(Gateway.api_key_hash == hash_api_key(x_gateway_key)))
    if gw is None or not gw.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid gateway key")
    return gw


viewer = require_role(Role.viewer)
operator = require_role(Role.operator)
admin = require_role(Role.admin)
