// LoRaFence LF1 radio frame: byte-for-byte mirror of backend/app/core/protocol.py.
//
//   LF1|<node_uid>|<seq>|<fix_unix>|<lat 6dp>|<lon 6dp>|<hdop_x10>|<sats>|<batt_mv>|<zone S/W/B/U>|<tag>
//
// tag = first 8 bytes (16 lowercase hex chars) of HMAC-SHA256(node_key, payload), where payload is
// everything before the final '|'. The server rejects bad tags (401) and seq <= last seen (409),
// which fixes AUDIT H4 (no integrity/authenticity on the radio link) together with LoRa CRC + sync word.
//
// Shared by firmware/collar and firmware/gateway. Install with
//   arduino-cli compile --library firmware/common ...   (or copy this folder into Arduino/libraries)
#pragma once

#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define LF_MAGIC "LF1"
#define LF_MAX_FRAME_LEN 120
#define LF_TAG_HEX_LEN 16
#define LF_KEY_LEN 32

#ifdef LF_HOST_TEST
#include <openssl/evp.h>
#include <openssl/hmac.h>
static inline bool lf_hmac_sha256(const uint8_t* key, size_t key_len, const uint8_t* msg, size_t msg_len,
                                  uint8_t out[32]) {
  unsigned int len = 32;
  return HMAC(EVP_sha256(), key, (int)key_len, msg, msg_len, out, &len) != nullptr && len == 32;
}
#else
#include "mbedtls/md.h"
static inline bool lf_hmac_sha256(const uint8_t* key, size_t key_len, const uint8_t* msg, size_t msg_len,
                                  uint8_t out[32]) {
  const mbedtls_md_info_t* info = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  return info != nullptr && mbedtls_md_hmac(info, key, key_len, msg, msg_len, out) == 0;
}
#endif

struct LfFrameFields {
  const char* node_uid;  // ^[A-Z0-9_]{1,16}$
  uint32_t seq;          // strictly increasing per collar, persisted across reboots
  uint32_t fix_unix;     // GPS fix time, seconds since 1970-01-01 UTC
  double lat;
  double lon;
  uint16_t hdop_x10;     // HDOP * 10, rounded
  uint8_t sats;
  uint16_t battery_mv;
  char zone;             // 'S', 'W', 'B' or 'U' (collar's own verdict)
};

static inline bool lf_valid_uid(const char* uid) {
  size_t n = uid ? strlen(uid) : 0;
  if (n < 1 || n > 16) return false;
  for (size_t i = 0; i < n; i++) {
    char c = uid[i];
    if (!((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_')) return false;
  }
  return true;
}

/** Writes a signed frame into buf (>= LF_MAX_FRAME_LEN + 1 bytes). Returns its length, or -1. */
static inline int lf_encode_frame(const LfFrameFields& f, const uint8_t* key, size_t key_len, char* buf,
                                  size_t buf_len) {
  if (!lf_valid_uid(f.node_uid) || buf_len < LF_MAX_FRAME_LEN + 1) return -1;
  if (!(f.lat >= -90.0 && f.lat <= 90.0 && f.lon >= -180.0 && f.lon <= 180.0)) return -1;  // also rejects NaN
  if (f.zone != 'S' && f.zone != 'W' && f.zone != 'B' && f.zone != 'U') return -1;
  int n = snprintf(buf, buf_len, "%s|%s|%lu|%lu|%.6f|%.6f|%u|%u|%u|%c", LF_MAGIC, f.node_uid,
                   (unsigned long)f.seq, (unsigned long)f.fix_unix, f.lat, f.lon, (unsigned)f.hdop_x10,
                   (unsigned)f.sats, (unsigned)f.battery_mv, f.zone);
  if (n < 0 || (size_t)n + 1 + LF_TAG_HEX_LEN >= buf_len || n + 1 + LF_TAG_HEX_LEN > LF_MAX_FRAME_LEN) return -1;
  uint8_t mac[32];
  if (!lf_hmac_sha256(key, key_len, (const uint8_t*)buf, (size_t)n, mac)) return -1;
  static const char HEX[] = "0123456789abcdef";
  buf[n++] = '|';
  for (int i = 0; i < LF_TAG_HEX_LEN / 2; i++) {
    buf[n++] = HEX[mac[i] >> 4];
    buf[n++] = HEX[mac[i] & 0x0f];
  }
  buf[n] = '\0';
  return n;
}

/**
 * Cheap shape check used by the gateway before forwarding: LF1 prefix, length, and only the characters
 * the protocol can contain (so the frame is safe to embed in JSON without escaping). The server does the
 * real validation and the HMAC check.
 */
static inline bool lf_frame_shape_ok(const char* s, size_t len) {
  if (len < 10 || len > LF_MAX_FRAME_LEN || strncmp(s, "LF1|", 4) != 0) return false;
  for (size_t i = 0; i < len; i++) {
    char c = s[i];
    bool ok = (c >= '0' && c <= '9') || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'f') || c == '|' ||
              c == '.' || c == '-' || c == '_';
    if (!ok) return false;
  }
  return true;
}

/** Days since 1970-01-01 for a civil date (Howard Hinnant's algorithm). */
static inline int32_t lf_days_from_civil(int32_t y, uint32_t m, uint32_t d) {
  y -= m <= 2;
  const int32_t era = (y >= 0 ? y : y - 399) / 400;
  const uint32_t yoe = (uint32_t)(y - era * 400);
  const uint32_t doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  const uint32_t doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + (int32_t)doe - 719468;
}

static inline uint32_t lf_unix_time(int year, int month, int day, int hour, int minute, int second) {
  return (uint32_t)lf_days_from_civil(year, (uint32_t)month, (uint32_t)day) * 86400u + (uint32_t)hour * 3600u +
         (uint32_t)minute * 60u + (uint32_t)second;
}

/** Parse 64 hex chars into a 32-byte key. Returns false on bad input. */
static inline bool lf_parse_key_hex(const char* hex, uint8_t out[LF_KEY_LEN]) {
  if (!hex || strlen(hex) != LF_KEY_LEN * 2) return false;
  for (int i = 0; i < LF_KEY_LEN; i++) {
    uint8_t v = 0;
    for (int j = 0; j < 2; j++) {
      char c = hex[i * 2 + j];
      v <<= 4;
      if (c >= '0' && c <= '9') v |= (uint8_t)(c - '0');
      else if (c >= 'a' && c <= 'f') v |= (uint8_t)(c - 'a' + 10);
      else if (c >= 'A' && c <= 'F') v |= (uint8_t)(c - 'A' + 10);
      else return false;
    }
    out[i] = v;
  }
  return true;
}
