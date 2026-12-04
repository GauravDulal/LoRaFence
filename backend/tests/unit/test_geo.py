import math

import pytest

from app.core.geo import Fence, GeofenceError, Projection, ZoneName, build_outer_ring
from tests.conftest import INNER, VECTORS

LEGACY_OUTER = [[27.688800, 85.328268], [27.689017, 85.327027], [27.689680, 85.327534], [27.689683, 85.328488]]


def test_projection_roundtrip():
    p = Projection(27.689, 85.328)
    x, y = p.to_xy(27.6895, 85.3285)
    lat, lon = p.to_latlon(x, y)
    assert lat == pytest.approx(27.6895, abs=1e-9) and lon == pytest.approx(85.3285, abs=1e-9)
    # 0.001 deg latitude ~ 111.2 m
    assert p.to_xy(27.690, 85.328)[1] == pytest.approx(111.2, rel=1e-2)


@pytest.mark.parametrize("margin", [5.0, 20.0, 75.0])
def test_build_outer_ring_contains_inner_with_margin(margin):
    outer = build_outer_ring(INNER, margin)
    fence = Fence.from_rings(INNER, outer, min_margin_m=margin)
    assert fence.outer.contains(fence.inner)
    assert fence.clearance_m >= margin - 0.5
    assert all(len(p) == 2 for p in outer) and len(outer) <= 64


def test_legacy_firmware_outer_ring_is_rejected():
    """The committed prototype fence (transmitter.ino) violates inner ⊂ outer — AUDIT C2."""
    with pytest.raises(GeofenceError, match="contain"):
        Fence.from_rings(INNER, LEGACY_OUTER)


def test_min_margin_enforced():
    outer = build_outer_ring(INNER, 6.0)
    with pytest.raises(GeofenceError, match="margin"):
        Fence.from_rings(INNER, outer, min_margin_m=15.0)


@pytest.mark.parametrize(
    "ring, msg",
    [
        ([[27.0, 85.0], [27.1, 85.1]], "vertices"),
        ([[27.0, 85.0], [27.001, 85.0], [27.0, 85.001], [27.001, 85.001]], "self-intersecting"),
        ([[27.0, 85.0], [float("nan"), 85.0], [27.001, 85.001]], "finite"),
        ([[95.0, 85.0], [27.0, 85.0], [27.001, 85.001]], "range"),
        ([[27.0, 85.0], [27.0, 85.0], [27.0, 85.0]], "self-intersecting|small"),
        ([[27.0, 85.0, 1.0], [27.0, 85.0], [27.0, 85.0]], r"\[lat, lon\]"),
        ([[27.0, 85.0 + i * 1e-4] for i in range(65)], "vertices"),
    ],
)
def test_invalid_rings_rejected(ring, msg):
    with pytest.raises(GeofenceError, match=msg):
        build_outer_ring(ring, 20.0)


def test_bad_margin_rejected():
    with pytest.raises(GeofenceError):
        build_outer_ring(INNER, -1)
    with pytest.raises(GeofenceError):
        build_outer_ring(INNER, math.inf)


def test_classify_matches_shared_vectors():
    g = VECTORS["geofence"]
    fence = Fence.from_rings(g["inner"], g["outer"])
    for p in g["points"]:
        assert fence.classify(p["lat"], p["lon"]).value == p["zone"], p


def test_depth_inside_sign():
    g = VECTORS["geofence"]
    fence = Fence.from_rings(g["inner"], g["outer"])
    centre = (27.6893, 85.3278)
    assert fence.depth_inside(*centre, ZoneName.SAFE) > 10
    assert fence.depth_inside(27.6884, 85.3265, ZoneName.SAFE) < 0
    assert fence.depth_inside(27.6884, 85.3265, ZoneName.WARNING) < 0
    assert fence.depth_inside(*centre, ZoneName.BREACH) == math.inf
