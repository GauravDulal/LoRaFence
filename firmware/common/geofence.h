// Geofence math + zone engine for the collar. Mirrors backend/app/core/geo.py and engine.py so the
// collar's buzzer and the server's alerts agree (AUDIT C2, H6).
//
// * Point-in-polygon by ray casting, distances in a local equirectangular projection (metres).
// * Fix gating: a fix only counts if it is valid, recent, HDOP <= max and enough satellites.
// * Dwell: a zone change needs N consecutive fixes in the same direction.
// * Release hysteresis: moving to a *better* zone needs the fix to be that many metres inside it.
#pragma once

#include <math.h>
#include <stdint.h>

struct GeoPoint {
  double lat;
  double lon;
};

static const double LF_EARTH_R = 6371008.8;
static const double LF_DEG = 3.14159265358979323846 / 180.0;

/** Ray casting; points exactly on an edge may go either way, which the hysteresis absorbs. */
static inline bool lf_point_in_ring(const GeoPoint* ring, int n, double lat, double lon) {
  bool inside = false;
  for (int i = 0, j = n - 1; i < n; j = i++) {
    const GeoPoint& a = ring[i];
    const GeoPoint& b = ring[j];
    if ((a.lat > lat) != (b.lat > lat)) {
      double x = (b.lon - a.lon) * (lat - a.lat) / (b.lat - a.lat) + a.lon;
      if (lon < x) inside = !inside;
    }
  }
  return inside;
}

/** Distance (m) from the point to the nearest edge of the ring. */
static inline double lf_distance_to_ring_m(const GeoPoint* ring, int n, double lat, double lon) {
  const double kx = cos(lat * LF_DEG) * LF_DEG * LF_EARTH_R;  // metres per degree of longitude here
  const double ky = LF_DEG * LF_EARTH_R;                       // metres per degree of latitude
  double best = INFINITY;
  for (int i = 0, j = n - 1; i < n; j = i++) {
    double ax = (ring[j].lon - lon) * kx, ay = (ring[j].lat - lat) * ky;
    double bx = (ring[i].lon - lon) * kx, by = (ring[i].lat - lat) * ky;
    double dx = bx - ax, dy = by - ay;
    double len2 = dx * dx + dy * dy;
    double t = len2 > 0 ? -(ax * dx + ay * dy) / len2 : 0;
    t = t < 0 ? 0 : (t > 1 ? 1 : t);
    double px = ax + t * dx, py = ay + t * dy;
    double d = sqrt(px * px + py * py);
    if (d < best) best = d;
  }
  return best;
}

/** Signed depth (m): positive inside the ring, negative outside. */
static inline double lf_depth_inside_m(const GeoPoint* ring, int n, double lat, double lon) {
  double d = lf_distance_to_ring_m(ring, n, lat, lon);
  return lf_point_in_ring(ring, n, lat, lon) ? d : -d;
}

struct LfFence {
  const GeoPoint* inner;
  int inner_len;
  const GeoPoint* outer;
  int outer_len;
};

/** 'S' inside the inner ring, 'W' between the rings, 'B' outside the outer ring. */
static inline char lf_classify(const LfFence& f, double lat, double lon) {
  if (lf_point_in_ring(f.inner, f.inner_len, lat, lon)) return 'S';
  if (lf_point_in_ring(f.outer, f.outer_len, lat, lon)) return 'W';
  return 'B';
}

struct LfEngineConfig {
  float max_hdop;            // 2.5
  uint8_t min_sats;          // 5
  uint32_t max_fix_age_ms;   // 30000
  uint8_t dwell;             // 3
  double release_margin_m;   // 5.0
};

struct LfEngineState {
  char zone = 'U';
  char pending = 'U';
  uint8_t pending_count = 0;
};

static inline int lf_severity(char z) { return z == 'S' ? 0 : (z == 'W' ? 1 : (z == 'B' ? 2 : -1)); }

static inline bool lf_fix_ok(const LfEngineConfig& cfg, bool valid, float hdop, uint8_t sats, uint32_t age_ms) {
  return valid && hdop <= cfg.max_hdop && sats >= cfg.min_sats && age_ms <= cfg.max_fix_age_ms;
}

/**
 * One engine step, same rules as backend/app/core/engine.py:step. Returns true when the committed
 * zone changed. `raw_out` receives the zone of this fix alone (may be null).
 */
static inline bool lf_engine_step(LfEngineState& st, const LfEngineConfig& cfg, const LfFence& fence, double lat,
                                  double lon, bool fix_ok, char* raw_out) {
  const char raw = lf_classify(fence, lat, lon);
  if (raw_out) *raw_out = raw;
  if (!fix_ok) return false;
  if (st.zone == 'U') {
    st = LfEngineState{raw, 'U', 0};
    return true;
  }
  char candidate = raw;
  if (lf_severity(candidate) < lf_severity(st.zone)) {
    const double depth = candidate == 'S' ? lf_depth_inside_m(fence.inner, fence.inner_len, lat, lon)
                                          : lf_depth_inside_m(fence.outer, fence.outer_len, lat, lon);
    if (depth < cfg.release_margin_m) candidate = st.zone;
  }
  if (candidate == st.zone) {
    st.pending = 'U';
    st.pending_count = 0;
    return false;
  }
  const bool worse = lf_severity(candidate) > lf_severity(st.zone);
  const bool same_direction = st.pending != 'U' && ((lf_severity(st.pending) > lf_severity(st.zone)) == worse);
  const uint8_t count = same_direction ? st.pending_count + 1 : 1;
  if (count >= cfg.dwell) {
    st = LfEngineState{candidate, 'U', 0};
    return true;
  }
  st.pending = candidate;
  st.pending_count = count;
  return false;
}
