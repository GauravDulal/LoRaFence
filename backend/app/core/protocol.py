"""LF1 radio frame codec (fixes AUDIT H4/H8 at the protocol level).

Frame (ASCII, '|' separated, < 100 bytes)::

    LF1|<node_uid>|<seq>|<fix_unix>|<lat>|<lon>|<hdop_x10>|<sats>|<batt_mv>|<zone>|<tag>

* ``tag`` = first 8 bytes (16 lowercase hex chars) of HMAC-SHA256(node_key, payload) where
  ``payload`` is everything before the final ``|``.
* ``zone`` is the collar's own verdict: S(afe), W(arning), B(reach) or U(nknown).

Mirrored byte-for-byte by ``firmware/common/lorafence_protocol.h``.
"""

from __future__ import annotations

import hashlib
import hmac
import math
import re
from dataclasses import dataclass

MAGIC = "LF1"
TAG_HEX_LEN = 16
MAX_FRAME_LEN = 120
NODE_UID_RE = re.compile(r"^[A-Z0-9_]{1,16}$")

_FIELD_RES = {
    "seq": re.compile(r"^\d{1,10}$"),
    "fix_unix": re.compile(r"^\d{1,10}$"),
    "coord": re.compile(r"^-?\d{1,3}\.\d{1,7}$"),
    "small_int": re.compile(r"^\d{1,5}$"),
    "zone": re.compile(r"^[SWBU]$"),
    "tag": re.compile(r"^[0-9a-f]{16}$"),
}

ZONE_CODES = {"S": "SAFE", "W": "WARNING", "B": "BREACH", "U": "UNKNOWN"}
ZONE_TO_CODE = {v: k for k, v in ZONE_CODES.items()}


class FrameError(ValueError):
    """Frame is malformed, out of range or fails authentication."""


@dataclass(frozen=True)
class Frame:
    node_uid: str
    seq: int
    fix_unix: int
    lat: float
    lon: float
    hdop: float
    sats: int
    battery_mv: int
    zone: str  # SAFE | WARNING | BREACH | UNKNOWN
    payload: str
    tag: str


def compute_tag(key: bytes, payload: str) -> str:
    return hmac.new(key, payload.encode("ascii"), hashlib.sha256).hexdigest()[:TAG_HEX_LEN]


def encode(
    key: bytes,
    *,
    node_uid: str,
    seq: int,
    fix_unix: int,
    lat: float,
    lon: float,
    hdop: float,
    sats: int,
    battery_mv: int,
    zone: str,
) -> str:
    payload = "|".join(
        [
            MAGIC,
            node_uid,
            str(seq),
            str(fix_unix),
            f"{lat:.6f}",
            f"{lon:.6f}",
            str(round(hdop * 10)),
            str(sats),
            str(battery_mv),
            ZONE_TO_CODE[zone],
        ]
    )
    return f"{payload}|{compute_tag(key, payload)}"


def _check(name: str, value: str) -> str:
    if not _FIELD_RES[name].match(value):
        raise FrameError(f"invalid {name} field")
    return value


def parse(frame: str) -> Frame:
    """Parse and range-check a frame. Does NOT verify the tag (needs the node key)."""
    if not isinstance(frame, str) or len(frame) > MAX_FRAME_LEN or not frame.isascii():
        raise FrameError("frame must be ASCII and at most 120 bytes")
    parts = frame.split("|")
    if len(parts) != 11 or parts[0] != MAGIC:
        raise FrameError("not an LF1 frame")
    _, uid, seq, fix_unix, lat, lon, hdop10, sats, batt, zone, tag = parts
    if not NODE_UID_RE.match(uid):
        raise FrameError("invalid node_uid")
    _check("seq", seq)
    _check("fix_unix", fix_unix)
    _check("coord", lat)
    _check("coord", lon)
    for v in (hdop10, sats, batt):
        _check("small_int", v)
    _check("zone", zone)
    _check("tag", tag)

    lat_f, lon_f = float(lat), float(lon)
    if not (math.isfinite(lat_f) and math.isfinite(lon_f)) or not (-90 <= lat_f <= 90 and -180 <= lon_f <= 180):
        raise FrameError("coordinates out of range")
    seq_i = int(seq)
    if seq_i > 2**31 - 1:
        raise FrameError("seq out of range")
    sats_i = int(sats)
    if sats_i > 64:
        raise FrameError("sats out of range")
    return Frame(
        node_uid=uid,
        seq=seq_i,
        fix_unix=int(fix_unix),
        lat=lat_f,
        lon=lon_f,
        hdop=int(hdop10) / 10.0,
        sats=sats_i,
        battery_mv=int(batt),
        zone=ZONE_CODES[zone],
        payload=frame.rsplit("|", 1)[0],
        tag=tag,
    )


def verify(frame: Frame, key: bytes) -> bool:
    return hmac.compare_digest(compute_tag(key, frame.payload), frame.tag)
