// Collar build configuration (no secrets here; those live in secrets.h).
#pragma once

// ---- Board: TTGO LoRa32 / Heltec WiFi LoRa 32 (V1/V2) style pin map -------------------------
#define LF_PIN_LORA_SCK 5
#define LF_PIN_LORA_MISO 19
#define LF_PIN_LORA_MOSI 27
#define LF_PIN_LORA_SS 18
#define LF_PIN_LORA_RST 14
#define LF_PIN_LORA_DIO0 26
#define LF_PIN_OLED_SDA 4
#define LF_PIN_OLED_SCL 15
#define LF_PIN_OLED_RST 16
// The legacy sketches disagreed (gps_test.ino had RX/TX swapped). These match the working demo
// collar; verify on your hardware with firmware/gps_test first.
#define LF_PIN_GPS_RX 33
#define LF_PIN_GPS_TX 17
#define LF_PIN_BUZZER_WARN 23    // first buzzer: warning band
#define LF_PIN_BUZZER_BREACH 13  // second buzzer: outside the outer fence
#define LF_PIN_BATTERY -1        // ADC pin with a 1:2 divider, or -1 if not wired

// ---- Radio (must match firmware/gateway/config.h) -------------------------------------------
// 868 MHz is the EU/IN-style ISM band; check your country's rules (Nepal: NTA) before deploying.
#define LF_LORA_FREQUENCY_HZ 868E6
#define LF_LORA_SPREADING_FACTOR 9
#define LF_LORA_BANDWIDTH_HZ 125E3
#define LF_LORA_CODING_RATE_DENOM 5
#define LF_LORA_TX_POWER_DBM 14
#define LF_LORA_SYNC_WORD 0x4C   // private network: ignore other LoRa traffic
// CRC is always enabled in code (LoRa.enableCrc()) so corrupted packets are dropped (AUDIT H4).

// ---- Reporting (AUDIT H7: the legacy collar transmitted continuously) ------------------------
#define LF_TX_INTERVAL_S 15        // periodic report
#define LF_TX_MIN_GAP_S 3          // never transmit more often than this (duty cycle)
#define LF_TX_ON_ZONE_CHANGE 1     // send immediately when the committed zone changes

// ---- Zone engine (keep in sync with LORAFENCE_ENGINE_* on the server) -------------------------
#define LF_ENGINE_MAX_HDOP 2.5f
#define LF_ENGINE_MIN_SATS 5
#define LF_ENGINE_MAX_FIX_AGE_MS 30000
#define LF_ENGINE_DWELL_FIXES 3
#define LF_ENGINE_RELEASE_MARGIN_M 5.0

// ---- Buzzer pattern (ms on / ms off) ---------------------------------------------------------
#define LF_BUZZ_ON_MS 400
#define LF_BUZZ_OFF_MS 600
