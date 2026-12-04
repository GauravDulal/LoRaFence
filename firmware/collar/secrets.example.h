// Copy to secrets.h (gitignored) and fill in. NEVER commit secrets.h.
//
// LF_NODE_KEY_HEX is the collar's 32-byte HMAC key, shown once when an admin registers the collar
// (Admin page → Register collar) or rotates its key. The value below is the PUBLIC test key from
// firmware/common/test_vectors.json and will be rejected by any real server.
#pragma once

#define LF_NODE_KEY_HEX "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"
