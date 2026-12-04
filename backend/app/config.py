"""Application settings, loaded from environment variables / `.env`.

All secrets come from the environment. In `production` the app refuses to start
with missing or placeholder secrets.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_PLACEHOLDER = "change-me"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="LORAFENCE_", env_file=".env", env_file_encoding="utf-8", extra="ignore"
    )

    env: Literal["development", "test", "production"] = "development"
    database_url: str = "sqlite:///./lorafence.db"

    # Secrets (must be overridden outside development/test)
    secret_key: str = Field(default=_PLACEHOLDER, min_length=8)
    fernet_key: str = Field(default="", description="urlsafe-base64 32-byte key; generated in dev if empty")

    access_token_minutes: int = 15
    refresh_token_days: int = 7
    cookie_secure: bool = False

    cors_origins: list[str] = ["http://localhost:5173", "http://localhost:8080"]
    # Optional: serve the built frontend (frontend/dist) from the API process (single-binary demo).
    static_dir: str = ""

    # Bootstrap admin used by scripts/seed.py
    admin_email: str = "admin@lorafence.local"
    admin_password: str = ""

    # Geofence engine defaults
    engine_max_hdop: float = 2.5
    engine_min_sats: int = 5
    engine_max_fix_age_s: int = 30
    engine_dwell_fixes: int = 3
    engine_release_margin_m: float = 5.0
    geofence_min_margin_m: float = 15.0
    offline_after_s: int = 120

    # Rate limits
    login_rate_per_min: int = 10
    ingest_rate_per_min: int = 600

    @model_validator(mode="after")
    def _require_real_secrets_in_prod(self) -> Settings:
        if self.env == "production":
            if self.secret_key == _PLACEHOLDER or len(self.secret_key) < 32:
                raise ValueError("LORAFENCE_SECRET_KEY must be set to >=32 random chars in production")
            if not self.fernet_key:
                raise ValueError("LORAFENCE_FERNET_KEY must be set in production")
            if self.database_url.startswith("sqlite"):
                raise ValueError("Use PostgreSQL (LORAFENCE_DATABASE_URL) in production")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
