"""Zone engine: a pure, deterministic state machine over GPS fixes (fixes AUDIT H6).

* Fix gating  - fixes with bad quality (no fix, high HDOP, few satellites, stale) never move state.
* Dwell       - a zone change is confirmed only after ``dwell`` consecutive qualifying fixes
                pointing the same direction (worse or better).
* Hysteresis  - moving to a *better* zone additionally requires the point to be inside that zone
                by at least ``release_margin_m``, so jitter on a boundary cannot flap the alarm.

The collar firmware implements the same rules (``firmware/common/geofence.h``).
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from datetime import datetime

from app.core.geo import Fence, ZoneName

UNKNOWN = "UNKNOWN"
_SEVERITY = {UNKNOWN: -1, ZoneName.SAFE.value: 0, ZoneName.WARNING.value: 1, ZoneName.BREACH.value: 2}


@dataclass(frozen=True)
class EngineConfig:
    max_hdop: float = 2.5
    min_sats: int = 5
    max_fix_age_s: int = 30
    dwell: int = 3
    release_margin_m: float = 5.0


@dataclass(frozen=True)
class Fix:
    lat: float
    lon: float
    hdop: float
    sats: int
    fix_time: datetime
    recv_time: datetime
    fix_ok: bool = True


@dataclass(frozen=True)
class EngineState:
    zone: str = UNKNOWN
    pending_zone: str | None = None
    pending_count: int = 0


@dataclass(frozen=True)
class Transition:
    zone_from: str
    zone_to: str

    @property
    def alert_kind(self) -> str | None:
        """Alert kind for this transition, or None if it should not alert."""
        if self.zone_to == ZoneName.BREACH.value:
            return "BREACH"
        if self.zone_to == ZoneName.WARNING.value:
            return "RETURNED" if self.zone_from == ZoneName.BREACH.value else "WARNING"
        if self.zone_to == ZoneName.SAFE.value and self.zone_from != UNKNOWN:
            return "RETURNED"
        return None


@dataclass(frozen=True)
class StepResult:
    state: EngineState
    evaluated_zone: str
    fix_used: bool
    transition: Transition | None


def fix_quality_ok(fix: Fix, cfg: EngineConfig) -> bool:
    if not fix.fix_ok or fix.hdop > cfg.max_hdop or fix.sats < cfg.min_sats:
        return False
    age = (fix.recv_time - fix.fix_time).total_seconds()
    return -cfg.max_fix_age_s <= age <= cfg.max_fix_age_s


def step(state: EngineState, fence: Fence, fix: Fix, cfg: EngineConfig) -> StepResult:
    raw = fence.classify(fix.lat, fix.lon).value
    if not fix_quality_ok(fix, cfg):
        return StepResult(state=state, evaluated_zone=raw, fix_used=False, transition=None)

    current = state.zone
    if current == UNKNOWN:
        # First trustworthy fix establishes the baseline immediately.
        new_state = EngineState(zone=raw)
        return StepResult(new_state, raw, True, Transition(UNKNOWN, raw))

    candidate = raw
    # Improving: must be inside the better zone by the release margin.
    improving = _SEVERITY[candidate] < _SEVERITY[current]
    if improving and fence.depth_inside(fix.lat, fix.lon, ZoneName(candidate)) < cfg.release_margin_m:
        candidate = current

    if candidate == current:
        return StepResult(replace(state, pending_zone=None, pending_count=0), raw, True, None)

    direction = _SEVERITY[candidate] > _SEVERITY[current]
    same_direction = state.pending_zone is not None and (
        (_SEVERITY[state.pending_zone] > _SEVERITY[current]) == direction
    )
    count = state.pending_count + 1 if same_direction else 1
    if count >= cfg.dwell:
        return StepResult(EngineState(zone=candidate), raw, True, Transition(current, candidate))
    return StepResult(EngineState(zone=current, pending_zone=candidate, pending_count=count), raw, True, None)
