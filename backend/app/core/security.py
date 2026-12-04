"""Security primitives: password hashing, JWTs, API keys and at-rest encryption of node keys."""

from __future__ import annotations

import base64
import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from cryptography.fernet import Fernet, InvalidToken

from app.config import Settings

_hasher = PasswordHasher()  # argon2id with library defaults
JWT_ALG = "HS256"
GATEWAY_KEY_PREFIX = "lfg_"


class TokenError(Exception):
    pass


# ---- passwords -------------------------------------------------------------------------------
def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


# ---- JWT -------------------------------------------------------------------------------------
def create_token(settings: Settings, *, user_id: int, role: str, token_version: int, kind: str) -> str:
    now = datetime.now(UTC)
    ttl = (
        timedelta(minutes=settings.access_token_minutes)
        if kind == "access"
        else timedelta(days=settings.refresh_token_days)
    )
    payload = {
        "sub": str(user_id),
        "role": role,
        "tv": token_version,
        "typ": kind,
        "iat": int(now.timestamp()),
        "exp": int((now + ttl).timestamp()),
        "jti": secrets.token_hex(8),
    }
    return jwt.encode(payload, settings.secret_key, algorithm=JWT_ALG)


def decode_token(settings: Settings, token: str, *, kind: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(
            token, settings.secret_key, algorithms=[JWT_ALG], options={"require": ["exp", "sub", "typ"]}
        )
    except jwt.PyJWTError as exc:
        raise TokenError("invalid or expired token") from exc
    if payload.get("typ") != kind:
        raise TokenError("wrong token type")
    return payload


# ---- gateway API keys ------------------------------------------------------------------------
def generate_api_key() -> str:
    return GATEWAY_KEY_PREFIX + secrets.token_urlsafe(32)


def hash_api_key(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


# ---- node HMAC keys (encrypted at rest) ------------------------------------------------------
def generate_node_key() -> bytes:
    return secrets.token_bytes(32)


def _fernet(settings: Settings) -> Fernet:
    if settings.fernet_key:
        return Fernet(settings.fernet_key.encode())
    # Dev/test only (production requires an explicit key, see config.py): derive a stable key.
    derived = hashlib.sha256(b"lorafence-fernet:" + settings.secret_key.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(derived))


def encrypt_node_key(settings: Settings, key: bytes) -> str:
    return _fernet(settings).encrypt(key).decode()


def decrypt_node_key(settings: Settings, token: str) -> bytes:
    try:
        return _fernet(settings).decrypt(token.encode())
    except InvalidToken as exc:  # pragma: no cover - indicates key misconfiguration
        raise TokenError("cannot decrypt node key; check LORAFENCE_FERNET_KEY") from exc
