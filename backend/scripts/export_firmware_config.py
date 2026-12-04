"""Write firmware/collar/geofence_config.h for one collar from the database.

    python -m scripts.export_firmware_config NODE_1 [--out ../firmware/collar/geofence_config.h]

The header holds only geometry and the node id. The collar HMAC key belongs in the untracked
firmware/collar/secrets.h (copy secrets.example.h) and is never written by this tool.
"""

from __future__ import annotations

import argparse
from pathlib import Path

from sqlalchemy import select

from app.config import get_settings
from app.db import init_engine, session_factory
from app.models import Node
from app.services.firmware import render_geofence_header

DEFAULT_OUT = Path(__file__).resolve().parents[2] / "firmware" / "collar" / "geofence_config.h"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("node_uid")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    args = parser.parse_args()
    init_engine(get_settings().database_url)
    with session_factory()() as db:
        node = db.scalar(select(Node).where(Node.node_uid == args.node_uid))
        if node is None or node.geofence is None:
            raise SystemExit(f"{args.node_uid}: unknown node or no geofence assigned")
        args.out.write_text(render_geofence_header(node.node_uid, node.geofence))
    print(f"Wrote {args.out}")


if __name__ == "__main__":
    main()
