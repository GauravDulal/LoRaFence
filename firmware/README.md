# LoRaFence firmware

Three sketches, one per folder (folder name = sketch name, as the Arduino IDE requires):

| Folder | Runs on | Does |
|---|---|---|
| `collar/` | ESP32 + SX127x + SSD1306 + GPS + 2 buzzers | GPS → gated zone engine → buzzers → signed LF1 frame every 15 s or on a zone change |
| `gateway/` | ESP32 + SX127x + SSD1306 + Wi-Fi | LoRa (CRC + private sync word) → queue → HTTPS `POST /api/v1/ingest` with the gateway API key |
| `gps_test/` | collar hardware | Prints fix quality to check GPS wiring before flashing the collar |

`common/` is a small Arduino library (`LoRaFenceCommon`) shared by both: the LF1 frame codec
(`lorafence_protocol.h`) and the geofence math + zone engine (`geofence.h`). Both mirror the backend
(`backend/app/core/protocol.py`, `geo.py`, `engine.py`), and `common/test/parity_test.cpp` checks that
they produce the same frames and zones for `common/test_vectors.json`.

## Libraries

ESP32 Arduino core, plus: `LoRa` (Sandeep Mistry), `Adafruit GFX`, `Adafruit SSD1306`, `TinyGPSPlus`,
`EspSoftwareSerial`.

## Build

```sh
arduino-cli core install esp32:esp32
arduino-cli lib install LoRa "Adafruit GFX Library" "Adafruit SSD1306" TinyGPSPlus EspSoftwareSerial
arduino-cli compile --fqbn esp32:esp32:ttgo-lora32 --library firmware/common firmware/collar
arduino-cli compile --fqbn esp32:esp32:ttgo-lora32 --library firmware/common firmware/gateway
arduino-cli compile --fqbn esp32:esp32:ttgo-lora32 firmware/gps_test
```

With the Arduino IDE, copy `firmware/common` into your sketchbook's `libraries/LoRaFenceCommon` folder.

## Provisioning a collar

1. In the web app, an admin registers the collar (Admin → Register collar) and copies the one-time key.
2. `cp firmware/collar/secrets.example.h firmware/collar/secrets.h` and paste the key into `LF_NODE_KEY_HEX`.
3. Download the collar's geofence header (collar page → Firmware config, or
   `python -m scripts.export_firmware_config NODE_1` from `backend/`) into `firmware/collar/geofence_config.h`.
   The committed file is the seeded "UTC Campus Demo" fence.
4. Flash. The collar keeps its frame counter in NVS, so reboots never reuse a sequence number. After a
   key rotation the server accepts the counter from zero again.

## Provisioning a gateway

1. Admin → Gateways → Add. Copy the one-time API key.
2. `cp firmware/gateway/secrets.example.h firmware/gateway/secrets.h` and fill in Wi-Fi, the server URL,
   the API key and the server's root CA (for `https://`).

`secrets.h` files are gitignored. Never commit them.

## Parity test (host)

```sh
g++ -std=c++17 -Wall -Wextra -Werror -DLF_HOST_TEST firmware/common/test/parity_test.cpp -lcrypto -o parity && ./parity
```

CI runs this on every push.

## Status

The sketches have **not been compiled or flashed** as part of the v2 work (no ESP32 toolchain or hardware
was available). The shared headers are checked by the host parity test in CI. Bench-test on real hardware
before any field use, and check the 868 MHz duty-cycle and power rules for your country.
