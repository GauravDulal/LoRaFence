from datetime import UTC, datetime, timedelta

import pytest

from app.core.engine import UNKNOWN, EngineConfig, EngineState, Fix, Transition, fix_quality_ok, step
from app.core.geo import Fence
from tests.conftest import POINTS, VECTORS

CFG = EngineConfig(max_hdop=2.5, min_sats=5, max_fix_age_s=30, dwell=3, release_margin_m=5.0)
NOW = datetime(2026, 1, 1, tzinfo=UTC)
FENCE = Fence.from_rings(VECTORS["geofence"]["inner"], VECTORS["geofence"]["outer"])
# Just inside the inner ring's north edge (depth < release margin) — the jitter zone.
EDGE_INSIDE = (27.68962, 85.3280)


def fix(lat, lon, **kw) -> Fix:
    base = dict(hdop=0.9, sats=9, fix_time=NOW, recv_time=NOW, fix_ok=True)
    base.update(kw)
    return Fix(lat=lat, lon=lon, **base)


def run(state, points, cfg=CFG):
    transitions = []
    for p in points:
        res = step(state, FENCE, fix(*p), cfg)
        state = res.state
        if res.transition:
            transitions.append((res.transition.zone_from, res.transition.zone_to))
    return state, transitions


@pytest.mark.parametrize(
    "kw",
    [
        {"hdop": 3.0},
        {"sats": 3},
        {"fix_ok": False},
        {"fix_time": NOW - timedelta(seconds=31)},
        {"fix_time": NOW + timedelta(seconds=31)},
    ],
)
def test_bad_fixes_never_move_state(kw):
    state = EngineState(zone="SAFE")
    for _ in range(10):
        res = step(state, FENCE, fix(*POINTS["BREACH"], **kw), CFG)
        assert res.fix_used is False and res.transition is None
        assert res.evaluated_zone == "BREACH"
        state = res.state
    assert state.zone == "SAFE"


def test_fix_quality_ok_boundaries():
    assert fix_quality_ok(fix(0, 0, hdop=2.5, sats=5, fix_time=NOW - timedelta(seconds=30)), CFG)


def test_first_good_fix_sets_baseline():
    res = step(EngineState(), FENCE, fix(*POINTS["WARNING"]), CFG)
    assert res.state.zone == "WARNING" and res.transition == Transition(UNKNOWN, "WARNING")


def test_escalation_requires_dwell():
    state, tr = run(EngineState(zone="SAFE"), [POINTS["BREACH"]] * 2)
    assert state.zone == "SAFE" and tr == [] and state.pending_count == 2
    state, tr = run(state, [POINTS["BREACH"]])
    assert state.zone == "BREACH" and tr == [("SAFE", "BREACH")]


def test_mixed_worse_fixes_count_towards_escalation():
    state, tr = run(EngineState(zone="SAFE"), [POINTS["WARNING"], POINTS["BREACH"], POINTS["WARNING"]])
    assert tr == [("SAFE", "WARNING")]


def test_boundary_jitter_does_not_flap():
    """Alternating fixes either side of the inner boundary never confirm a change (AUDIT H6)."""
    pattern = [POINTS["WARNING"], EDGE_INSIDE] * 20
    state, tr = run(EngineState(zone="SAFE"), pattern)
    assert tr == [] and state.zone == "SAFE"


def test_release_requires_margin_inside_better_zone():
    assert 0 < FENCE.depth_inside(*EDGE_INSIDE, __import__("app.core.geo", fromlist=["ZoneName"]).ZoneName.SAFE) < 5
    state, tr = run(EngineState(zone="WARNING"), [EDGE_INSIDE] * 10)
    assert state.zone == "WARNING" and tr == []
    state, tr = run(state, [POINTS["SAFE"]] * 3)
    assert state.zone == "SAFE" and tr == [("WARNING", "SAFE")]


def test_direction_change_resets_pending():
    state, _ = run(EngineState(zone="WARNING"), [POINTS["BREACH"], POINTS["BREACH"]])
    assert state.pending_count == 2
    state, tr = run(state, [POINTS["SAFE"]])
    assert state.pending_zone == "SAFE" and state.pending_count == 1 and tr == []


def test_staying_in_zone_clears_pending():
    state, _ = run(EngineState(zone="SAFE"), [POINTS["BREACH"], POINTS["SAFE"]])
    assert state.pending_zone is None and state.pending_count == 0


@pytest.mark.parametrize(
    "frm, to, kind",
    [
        ("SAFE", "BREACH", "BREACH"),
        ("WARNING", "BREACH", "BREACH"),
        ("SAFE", "WARNING", "WARNING"),
        ("BREACH", "WARNING", "RETURNED"),
        ("WARNING", "SAFE", "RETURNED"),
        (UNKNOWN, "SAFE", None),
        (UNKNOWN, "WARNING", "WARNING"),
    ],
)
def test_transition_alert_kind(frm, to, kind):
    assert Transition(frm, to).alert_kind == kind
