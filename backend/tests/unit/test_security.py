import time

import jwt
import pytest

from app.config import Settings
from app.core import security
from app.core.ratelimit import RateLimiter

S = Settings(env="test", secret_key="unit-test-secret-key-long-enough-xyz", access_token_minutes=15)


def test_password_hash_roundtrip():
    h = security.hash_password("s3cret-password!")
    assert h.startswith("$argon2id$")
    assert security.verify_password(h, "s3cret-password!")
    assert not security.verify_password(h, "wrong")
    assert not security.verify_password("not-a-hash", "x")


def test_jwt_roundtrip_and_type_check():
    t = security.create_token(S, user_id=7, role="admin", token_version=2, kind="access")
    p = security.decode_token(S, t, kind="access")
    assert p["sub"] == "7" and p["role"] == "admin" and p["tv"] == 2
    with pytest.raises(security.TokenError):
        security.decode_token(S, t, kind="refresh")


def test_jwt_rejects_tampering_expiry_and_alg_none():
    t = security.create_token(S, user_id=1, role="viewer", token_version=0, kind="access")
    other = Settings(env="test", secret_key="another-secret-key-long-enough-abc")
    with pytest.raises(security.TokenError):
        security.decode_token(other, t, kind="access")
    expired = jwt.encode({"sub": "1", "typ": "access", "exp": int(time.time()) - 5}, S.secret_key, "HS256")
    with pytest.raises(security.TokenError):
        security.decode_token(S, expired, kind="access")
    none_alg = jwt.encode({"sub": "1", "typ": "access", "exp": int(time.time()) + 60}, None, "none")
    with pytest.raises(security.TokenError):
        security.decode_token(S, none_alg, kind="access")


def test_api_keys_and_node_key_encryption():
    k = security.generate_api_key()
    assert k.startswith("lfg_") and len(k) > 40
    assert security.hash_api_key(k) == security.hash_api_key(k) != k
    nk = security.generate_node_key()
    enc = security.encrypt_node_key(S, nk)
    assert nk.hex() not in enc and security.decrypt_node_key(S, enc) == nk


def test_production_config_refuses_placeholder_secrets():
    with pytest.raises(ValueError, match="SECRET_KEY"):
        Settings(env="production", database_url="postgresql+psycopg://x/y")
    with pytest.raises(ValueError, match="FERNET"):
        Settings(env="production", secret_key="x" * 40, database_url="postgresql+psycopg://x/y")
    with pytest.raises(ValueError, match="PostgreSQL"):
        Settings(env="production", secret_key="x" * 40, fernet_key="k", database_url="sqlite:///x.db")


def test_rate_limiter():
    rl = RateLimiter(3)
    assert [rl.allow("a") for _ in range(4)] == [True, True, True, False]
    assert rl.allow("b")
    rl.reset()
    assert rl.allow("a")
