"""Geofence geometry in metres.

Rings are lists of ``[lat, lon]`` pairs (WGS84 degrees, not closed). They are projected to a
local east/north plane (equirectangular around the inner ring's centroid). For fences up to
~10 km across the distortion is well below 0.1 %, far below GPS error. The firmware uses the
same projection (``firmware/common/geofence.h``) so server and collar agree.

Invariant enforced here (fixes AUDIT C2): the outer ring strictly contains the inner ring with
at least ``min_margin_m`` of clearance everywhere.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from enum import Enum

from shapely.geometry import Point, Polygon

EARTH_RADIUS_M = 6_371_008.8
MAX_VERTICES = 64
_ROUNDING_TOLERANCE_M = 0.5  # 6-decimal-degree rounding moves a vertex by <= ~0.11 m


class GeofenceError(ValueError):
    """Raised when a ring or fence violates a geometric rule."""


class ZoneName(str, Enum):
    SAFE = "SAFE"
    WARNING = "WARNING"
    BREACH = "BREACH"


Ring = list[list[float]]


@dataclass(frozen=True)
class Projection:
    lat0: float
    lon0: float

    @property
    def _kx(self) -> float:
        return math.radians(1.0) * EARTH_RADIUS_M * math.cos(math.radians(self.lat0))

    @property
    def _ky(self) -> float:
        return math.radians(1.0) * EARTH_RADIUS_M

    def to_xy(self, lat: float, lon: float) -> tuple[float, float]:
        return ((lon - self.lon0) * self._kx, (lat - self.lat0) * self._ky)

    def to_latlon(self, x: float, y: float) -> tuple[float, float]:
        return (self.lat0 + y / self._ky, self.lon0 + x / self._kx)


def _validate_coords(ring: Ring, label: str) -> None:
    if not isinstance(ring, list) or not (3 <= len(ring) <= MAX_VERTICES):
        raise GeofenceError(f"{label}: needs 3..{MAX_VERTICES} vertices")
    for pt in ring:
        if not (isinstance(pt, (list, tuple)) and len(pt) == 2):
            raise GeofenceError(f"{label}: each vertex must be [lat, lon]")
        lat, lon = pt
        if not all(isinstance(v, (int, float)) and math.isfinite(v) for v in (lat, lon)):
            raise GeofenceError(f"{label}: coordinates must be finite numbers")
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            raise GeofenceError(f"{label}: coordinate out of range")


def centroid(ring: Ring) -> tuple[float, float]:
    return (sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring))


def _polygon(ring: Ring, proj: Projection, label: str) -> Polygon:
    poly = Polygon([proj.to_xy(lat, lon) for lat, lon in ring])
    if not poly.is_valid:
        raise GeofenceError(f"{label}: polygon is self-intersecting or degenerate")
    if poly.area < 1.0:
        raise GeofenceError(f"{label}: polygon area is too small")
    return poly


def build_outer_ring(inner: Ring, margin_m: float) -> Ring:
    """Derive an outer ring that contains ``inner`` with ``margin_m`` clearance (mitred buffer)."""
    _validate_coords(inner, "inner")
    if not (math.isfinite(margin_m) and margin_m > 0):
        raise GeofenceError("margin_m must be a positive number")
    proj = Projection(*centroid(inner))
    inner_poly = _polygon(inner, proj, "inner")
    # A small extra allowance keeps clearance >= margin after rounding to 6 decimals.
    outer_poly = inner_poly.buffer(margin_m + _ROUNDING_TOLERANCE_M, join_style="mitre", mitre_limit=3.0)
    coords = list(outer_poly.exterior.coords)[:-1]
    if len(coords) > MAX_VERTICES:
        outer_poly = outer_poly.simplify(0.5).buffer(0.5, join_style="mitre")
        coords = list(outer_poly.exterior.coords)[:-1]
    ring = [[round(lat, 6), round(lon, 6)] for lat, lon in (proj.to_latlon(x, y) for x, y in coords)]
    return ring


@dataclass(frozen=True)
class Fence:
    inner: Polygon
    outer: Polygon
    proj: Projection

    @classmethod
    def from_rings(cls, inner: Ring, outer: Ring, min_margin_m: float = 0.0) -> Fence:
        _validate_coords(inner, "inner")
        _validate_coords(outer, "outer")
        proj = Projection(*centroid(inner))
        inner_poly = _polygon(inner, proj, "inner")
        outer_poly = _polygon(outer, proj, "outer")
        if not outer_poly.contains(inner_poly):
            raise GeofenceError("outer ring must fully contain the inner ring")
        clearance = outer_poly.exterior.distance(inner_poly)
        if clearance + 1e-6 < min_margin_m - _ROUNDING_TOLERANCE_M:
            raise GeofenceError(f"zone margin {clearance:.1f} m is below the required minimum {min_margin_m:.1f} m")
        return cls(inner=inner_poly, outer=outer_poly, proj=proj)

    @property
    def clearance_m(self) -> float:
        return float(self.outer.exterior.distance(self.inner))

    def classify(self, lat: float, lon: float) -> ZoneName:
        p = Point(self.proj.to_xy(lat, lon))
        if self.inner.covers(p):
            return ZoneName.SAFE
        if self.outer.covers(p):
            return ZoneName.WARNING
        return ZoneName.BREACH

    def depth_inside(self, lat: float, lon: float, zone: ZoneName) -> float:
        """Signed distance (m) of the point inside the polygon bounding ``zone``.

        Positive = inside by that many metres, negative = outside. ``SAFE`` measures against the
        inner ring, ``WARNING`` against the outer ring. ``BREACH`` is unbounded (+inf).
        """
        if zone is ZoneName.BREACH:
            return math.inf
        poly = self.inner if zone is ZoneName.SAFE else self.outer
        p = Point(self.proj.to_xy(lat, lon))
        d = float(poly.exterior.distance(p))
        return d if poly.covers(p) else -d
