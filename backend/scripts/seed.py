"""Idempotent seed: bootstrap admin, demo gateway, demo collar and the migrated legacy geofences.

Run from backend/ after `alembic upgrade head`:

    python -m scripts.seed [--credentials .seed-credentials.json]

The legacy prototype kept no data (an in-memory dict), so the only data worth migrating is the two
hard-coded demo fences from Transmitter/transmitter.ino and Transmitter/collar.ino. Their original
outer rings did NOT contain the inner rings (AUDIT C2), so only the inner rings are kept and a valid
outer ring is derived with the configured margin.

Secrets (admin password if generated, gateway API key, collar HMAC key) are written once to an
untracked credentials file (gitignored) and never printed in full.
"""

from __future__ import annotations

import argparse
import contextlib
import json
import os
import secrets
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.core.geo import Fence, build_outer_ring
from app.core.security import (
    decrypt_node_key,
    encrypt_node_key,
    generate_api_key,
    generate_node_key,
    hash_api_key,
    hash_password,
)
from app.db import init_engine, session_factory
from app.models import Gateway, Geofence, Node, NodeState, Role, User

DEFAULT_CREDS = Path(__file__).resolve().parents[1] / ".seed-credentials.json"
MARGIN_M = 20.0

LEGACY_FENCES = {
    "UTC Campus Demo": (
        "Migrated from Transmitter/transmitter.ino (inner ring kept; outer ring re-derived, AUDIT C2).",
        [[27.688771, 85.328188], [27.688981, 85.327117], [27.689651, 85.327594], [27.689654, 85.328408]],
    ),
    "UTC Campus Demo (collar variant)": (
        "Migrated from Transmitter/collar.ino (inner ring kept; outer ring re-derived, AUDIT C2).",
        [[27.688871, 85.328288], [27.689081, 85.327017], [27.689751, 85.327694], [27.689754, 85.328508]],
    ),
}
DEMO_GATEWAY = "gateway-demo"
DEMO_NODE = {"node_uid": "NODE_1", "display_name": "Rhino 1", "species": "Rhino", "color": "#e11d48"}


def _load(path: Path) -> dict:
    return json.loads(path.read_text()) if path.exists() else {}


def _save(path: Path, data: dict) -> None:
    path.write_text(json.dumps(data, indent=2))
    with contextlib.suppress(OSError):  # Windows ACLs differ; best effort
        os.chmod(path, 0o600)


def ensure_admin(db: Session, settings: Settings) -> bool:
    """Production bootstrap: create the admin from LORAFENCE_ADMIN_EMAIL/PASSWORD if missing. No files written."""
    email = settings.admin_email.strip().lower()
    if db.scalar(select(User).where(User.email == email)) is not None:
        return False
    if len(settings.admin_password) < 12:
        raise SystemExit("Set LORAFENCE_ADMIN_PASSWORD (12+ characters) to bootstrap the first admin")
    db.add(User(email=email, password_hash=hash_password(settings.admin_password), role=Role.admin))
    db.commit()
    return True


def seed(db: Session, settings: Settings, creds_path: Path = DEFAULT_CREDS) -> dict:
    """Create missing demo entities. Safe to run repeatedly. Returns the credentials dict."""
    creds = _load(creds_path)
    changed = False

    # 1. Admin
    email = settings.admin_email.strip().lower()
    if db.scalar(select(User).where(User.email == email)) is None:
        password = settings.admin_password or creds.get("admin_password") or secrets.token_urlsafe(18)
        db.add(User(email=email, password_hash=hash_password(password), role=Role.admin))
        if not settings.admin_password:
            creds["admin_password"] = password
        creds["admin_email"] = email
        changed = True

    # 2. Geofences (legacy migration)
    fences: dict[str, Geofence] = {}
    for name, (description, inner) in LEGACY_FENCES.items():
        g = db.scalar(select(Geofence).where(Geofence.name == name))
        if g is None:
            outer = build_outer_ring(inner, MARGIN_M)
            Fence.from_rings(inner, outer, min_margin_m=MARGIN_M)  # assert the invariant before storing
            g = Geofence(name=name, description=description, inner_ring=inner, outer_ring=outer, margin_m=MARGIN_M)
            db.add(g)
            db.flush()
        fences[name] = g

    # 3. Gateway: keep its key if we still know it, otherwise rotate so the demo is usable.
    gw = db.scalar(select(Gateway).where(Gateway.name == DEMO_GATEWAY))
    known = creds.get("gateway_api_key")
    if gw is None or not known or hash_api_key(known) != gw.api_key_hash:
        key = generate_api_key()
        if gw is None:
            gw = Gateway(name=DEMO_GATEWAY, api_key_hash=hash_api_key(key), api_key_prefix=key[:10])
            db.add(gw)
        else:
            gw.api_key_hash, gw.api_key_prefix = hash_api_key(key), key[:10]
        creds["gateway_api_key"] = key
        changed = True

    # 4. Demo collar
    node = db.scalar(select(Node).where(Node.node_uid == DEMO_NODE["node_uid"]))
    if node is None:
        key = generate_node_key()
        node = Node(**DEMO_NODE, hmac_key_enc=encrypt_node_key(settings, key),
                    geofence_id=fences["UTC Campus Demo"].id)  # fmt: skip
        node.state = NodeState()
        db.add(node)
        creds["node_uid"], creds["node_hmac_key_hex"] = node.node_uid, key.hex()
        changed = True
    elif creds.get("node_hmac_key_hex") != decrypt_node_key(settings, node.hmac_key_enc).hex():
        creds["node_uid"] = node.node_uid
        creds["node_hmac_key_hex"] = decrypt_node_key(settings, node.hmac_key_enc).hex()
        changed = True

    db.commit()
    if changed:
        _save(creds_path, creds)
    return creds


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--credentials", type=Path, default=DEFAULT_CREDS)
    parser.add_argument("--admin-only", action="store_true", help="only bootstrap the admin (production)")
    args = parser.parse_args()
    settings = get_settings()
    init_engine(settings.database_url)
    if args.admin_only:
        with session_factory()() as db:
            created = ensure_admin(db, settings)
        print(f"Admin {settings.admin_email}: {'created' if created else 'already exists'}")
        return
    with session_factory()() as db:
        creds = seed(db, settings, args.credentials)
    print(f"Seed complete. Admin: {creds.get('admin_email', settings.admin_email)}")
    print(f"Demo credentials (gateway key, collar key{', admin password' if 'admin_password' in creds else ''})"
          f" are in {args.credentials} - keep it private.")  # fmt: skip


if __name__ == "__main__":
    main()
