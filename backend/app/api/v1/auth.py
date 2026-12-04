from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.core.security import TokenError, create_token, decode_token, hash_password, verify_password
from app.deps import client_ip, current_user, get_db, get_settings_dep
from app.models import User, utcnow
from app.schemas import LoginIn, TokenOut, UserOut

router = APIRouter()
REFRESH_COOKIE = "lf_refresh"
_COOKIE_PATH = "/api/v1/auth"
# Verify against a real dummy hash for unknown users so response timing doesn't reveal accounts.
_DUMMY_HASH = hash_password("lorafence-timing-equaliser")


def _issue(response: Response, settings: Settings, user: User) -> TokenOut:
    access = create_token(
        settings, user_id=user.id, role=user.role.value, token_version=user.token_version, kind="access"
    )
    refresh = create_token(
        settings, user_id=user.id, role=user.role.value, token_version=user.token_version, kind="refresh"
    )
    response.set_cookie(
        REFRESH_COOKIE,
        refresh,
        max_age=settings.refresh_token_days * 86400,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
        path=_COOKIE_PATH,
    )
    return TokenOut(
        access_token=access, expires_in=settings.access_token_minutes * 60, user=UserOut.model_validate(user)
    )


@router.post("/login", response_model=TokenOut)
def login(
    body: LoginIn,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings_dep),
) -> TokenOut:
    limiter = request.app.state.login_limiter
    if not limiter.allow(f"login:{client_ip(request)}") or not limiter.allow(f"login:{body.email.lower()}"):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many login attempts; try again later")
    user = db.scalar(select(User).where(func.lower(User.email) == body.email.lower()))
    ok = verify_password(user.password_hash if user else _DUMMY_HASH, body.password)
    if not user or not ok or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    user.last_login_at = utcnow()
    db.commit()
    return _issue(response, settings, user)


@router.post("/refresh", response_model=TokenOut)
def refresh(
    response: Response,
    lf_refresh: str | None = Cookie(default=None),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings_dep),
) -> TokenOut:
    if not lf_refresh:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "No session")
    try:
        payload = decode_token(settings, lf_refresh, kind="refresh")
        user = db.get(User, int(payload["sub"]))
    except (TokenError, ValueError, KeyError) as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired") from exc
    if user is None or not user.is_active or user.token_version != payload.get("tv"):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session expired")
    return _issue(response, settings, user)


@router.post("/logout", status_code=204)
def logout(response: Response, user: User = Depends(current_user), db: Session = Depends(get_db)) -> Response:
    """Revokes every session of this user (bumps the token version)."""
    user.token_version += 1
    db.commit()
    response.delete_cookie(REFRESH_COOKIE, path=_COOKIE_PATH)
    response.status_code = 204
    return response


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(current_user)) -> User:
    return user
