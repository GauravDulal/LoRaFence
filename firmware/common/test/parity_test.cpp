// Host-side parity test: the firmware's C headers must produce exactly what the Python backend
// produces for the shared vectors (frames byte-for-byte, zone classification, engine behaviour).
//
//   g++ -std=c++17 -Wall -Wextra -Werror -DLF_HOST_TEST firmware/common/test/parity_test.cpp -lcrypto -o parity
//   ./parity
//
// Runs in CI (.github/workflows/ci.yml). Regenerate test_vectors.h with backend/scripts/gen_test_vectors.py.
#include <cmath>
#include <cstdio>
#include <cstring>

#include "../geofence.h"
#include "../lorafence_protocol.h"
#include "test_vectors.h"

static int failures = 0;
#define CHECK(cond, ...)                                \
  do {                                                  \
    if (!(cond)) {                                      \
      failures++;                                       \
      std::printf("FAIL %s:%d: ", __FILE__, __LINE__);  \
      std::printf(__VA_ARGS__);                         \
      std::printf("\n");                                \
    }                                                   \
  } while (0)

static const LfFence FENCE = {VEC_INNER, VEC_INNER_LEN, VEC_OUTER, VEC_OUTER_LEN};
static const LfEngineConfig CFG = {2.5f, 5, 30000, 3, 5.0};

static void test_frames() {
  uint8_t key[LF_KEY_LEN];
  CHECK(lf_parse_key_hex(VEC_KEY_HEX, key), "key hex");
  for (const VecFrame& v : VEC_FRAMES) {
    LfFrameFields f{v.uid, v.seq, v.fix_unix, v.lat, v.lon, v.hdop_x10, v.sats, v.batt, v.zone};
    char buf[LF_MAX_FRAME_LEN + 1];
    int n = lf_encode_frame(f, key, sizeof(key), buf, sizeof(buf));
    CHECK(n == (int)std::strlen(v.frame), "length %d", n);
    CHECK(std::strcmp(buf, v.frame) == 0, "frame\n  got  %s\n  want %s", buf, v.frame);
    CHECK(lf_frame_shape_ok(buf, (size_t)n), "shape ok");
  }
}

static void test_encode_rejects_bad_input() {
  uint8_t key[LF_KEY_LEN] = {0};
  char buf[LF_MAX_FRAME_LEN + 1];
  LfFrameFields f{"NODE_1", 1, 1, std::nan(""), 85.0, 9, 9, 3900, 'S'};
  CHECK(lf_encode_frame(f, key, sizeof(key), buf, sizeof(buf)) == -1, "NaN lat rejected");
  f.lat = 91.0;
  CHECK(lf_encode_frame(f, key, sizeof(key), buf, sizeof(buf)) == -1, "lat range");
  f.lat = 27.0;
  f.node_uid = "<script>";
  CHECK(lf_encode_frame(f, key, sizeof(key), buf, sizeof(buf)) == -1, "uid pattern");
  f.node_uid = "NODE_1";
  f.zone = 'X';
  CHECK(lf_encode_frame(f, key, sizeof(key), buf, sizeof(buf)) == -1, "zone code");
  CHECK(!lf_frame_shape_ok("LF1|NODE_1|\"evil\"", 17), "quote rejected");
  CHECK(!lf_frame_shape_ok("XX1|NODE_1|1|1|1.0|1.0|9|9|1|S|0000", 34), "magic");
}

static void test_classification() {
  for (const VecPoint& p : VEC_POINTS) {
    char z = lf_classify(FENCE, p.lat, p.lon);
    CHECK(z == p.zone, "point %.6f,%.6f got %c want %c", p.lat, p.lon, z, p.zone);
  }
  // Outer ring is a 20 m buffer: every inner vertex is ~20.5 m inside the outer ring (Python: 20.46-20.49).
  for (int i = 0; i < VEC_INNER_LEN; i++) {
    double d = lf_depth_inside_m(VEC_OUTER, VEC_OUTER_LEN, VEC_INNER[i].lat, VEC_INNER[i].lon);
    CHECK(d > 19.5 && d < 21.5, "inner vertex %d depth in outer = %.2f m", i, d);
  }
}

static void test_engine() {
  const VecPoint& safe = VEC_POINTS[0];
  const VecPoint& breach = VEC_POINTS[2];
  LfEngineState st;
  CHECK(lf_engine_step(st, CFG, FENCE, safe.lat, safe.lon, true, nullptr) && st.zone == 'S', "baseline");
  CHECK(!lf_engine_step(st, CFG, FENCE, breach.lat, breach.lon, false, nullptr) && st.zone == 'S', "bad fix ignored");
  CHECK(!lf_engine_step(st, CFG, FENCE, breach.lat, breach.lon, true, nullptr), "dwell 1");
  CHECK(!lf_engine_step(st, CFG, FENCE, breach.lat, breach.lon, true, nullptr), "dwell 2");
  CHECK(lf_engine_step(st, CFG, FENCE, breach.lat, breach.lon, true, nullptr) && st.zone == 'B', "breach after 3");
  // Jitter across the inner edge must not flip the state (AUDIT H6). Same points as the backend test.
  LfEngineState j;
  lf_engine_step(j, CFG, FENCE, safe.lat, safe.lon, true, nullptr);
  const double in_lat = 27.68962, out_lat = 27.68975, lon = 85.3280;
  for (int i = 0; i < 12; i++) {
    bool changed = lf_engine_step(j, CFG, FENCE, i % 2 ? in_lat : out_lat, lon, true, nullptr);
    CHECK(!changed && j.zone == 'S', "jitter step %d flipped to %c", i, j.zone);
  }
  CHECK(lf_fix_ok(CFG, true, 1.0f, 9, 1000), "good fix");
  CHECK(!lf_fix_ok(CFG, true, 3.0f, 9, 1000), "hdop gate");
  CHECK(!lf_fix_ok(CFG, true, 1.0f, 4, 1000), "sats gate");
  CHECK(!lf_fix_ok(CFG, true, 1.0f, 9, 60000), "age gate");
  CHECK(!lf_fix_ok(CFG, false, 1.0f, 9, 1000), "invalid gate");
}

static void test_time() {
  CHECK(lf_unix_time(2026, 1, 1, 0, 0, 0) == 1767225600u, "2026-01-01");
  CHECK(lf_unix_time(2024, 2, 29, 12, 30, 15) == 1709209815u, "leap day");
  CHECK(lf_unix_time(1970, 1, 1, 0, 0, 0) == 0u, "epoch");
}

int main() {
  test_frames();
  test_encode_rejects_bad_input();
  test_classification();
  test_engine();
  test_time();
  if (failures) {
    std::printf("%d parity check(s) failed\n", failures);
    return 1;
  }
  std::printf("firmware parity: all checks passed\n");
  return 0;
}
