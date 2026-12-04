// LoRaFence gateway firmware (v2).
//
// LoRa (CRC + private sync word) -> shape check -> bounded queue -> HTTPS POST /api/v1/ingest
// with the gateway API key. The server verifies each collar's HMAC and rejects replays, so the
// gateway never needs collar keys (AUDIT H4/H8; legacy forwarded raw packets in a GET query string).
// Build:  arduino-cli compile --fqbn esp32:esp32:ttgo-lora32 --library ../common firmware/gateway

#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <HTTPClient.h>
#include <LoRa.h>
#include <SPI.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <Wire.h>

#include "config.h"
#include "lorafence_protocol.h"

#if __has_include("secrets.h")
#include "secrets.h"
#else
#error "Missing secrets.h: copy secrets.example.h to secrets.h and fill it in"
#endif

struct Packet {
  char frame[LF_MAX_FRAME_LEN + 1];
  int16_t rssi;
  float snr;
};

static Adafruit_SSD1306 display(128, 64, &Wire, LF_PIN_OLED_RST);
static Packet queue[LF_QUEUE_LEN];
static int qHead = 0, qCount = 0;
static uint32_t forwarded = 0, dropped = 0, rejected = 0;
static uint32_t retryAt = 0;
static int lastStatus = 0;

static void enqueue(const Packet& p) {
  if (qCount == LF_QUEUE_LEN) {  // drop the oldest: fresh positions matter more
    qHead = (qHead + 1) % LF_QUEUE_LEN;
    qCount--;
    dropped++;
  }
  queue[(qHead + qCount) % LF_QUEUE_LEN] = p;
  qCount++;
}

static void showStatus() {
  display.clearDisplay();
  display.setTextSize(1);
  display.setCursor(0, 0);
  display.println("LoRaFence gateway");
  display.printf("WiFi %s\n", WiFi.status() == WL_CONNECTED ? "ok" : "down");
  display.printf("fwd %lu  q %d\n", (unsigned long)forwarded, qCount);
  display.printf("drop %lu rej %lu\n", (unsigned long)dropped, (unsigned long)rejected);
  display.printf("last HTTP %d\n", lastStatus);
  display.display();
}

static void ensureWifi() {
  static uint32_t lastAttempt = 0;
  if (WiFi.status() == WL_CONNECTED || millis() - lastAttempt < 10000) return;
  lastAttempt = millis();
  WiFi.disconnect();
  WiFi.begin(LF_WIFI_SSID, LF_WIFI_PASSWORD);
}

/** Returns true when the packet is done (accepted or permanently rejected), false to retry later. */
static bool postFrame(const Packet& p) {
  HTTPClient http;
  WiFiClientSecure tls;
  WiFiClient plain;
  const String url = String(LF_SERVER_URL) + "/api/v1/ingest";
  bool ok;
  if (url.startsWith("https://")) {
    if (strlen(LF_SERVER_ROOT_CA) == 0) {
      Serial.println("https URL needs LF_SERVER_ROOT_CA");
      return false;
    }
    tls.setCACert(LF_SERVER_ROOT_CA);
    ok = http.begin(tls, url);
  } else {
    ok = http.begin(plain, url);
  }
  if (!ok) return false;
  http.setTimeout(LF_HTTP_TIMEOUT_MS);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-Gateway-Key", LF_GATEWAY_API_KEY);
  // The frame passed lf_frame_shape_ok(), so it contains no characters that need JSON escaping.
  char body[LF_MAX_FRAME_LEN + 64];
  snprintf(body, sizeof(body), "{\"frame\":\"%s\",\"rssi\":%d,\"snr\":%.1f}", p.frame, p.rssi, p.snr);
  lastStatus = http.POST((uint8_t*)body, strlen(body));
  http.end();
  if (lastStatus == 202) {
    forwarded++;
    return true;
  }
  if (lastStatus >= 400 && lastStatus < 500 && lastStatus != 429 && lastStatus != 401) {
    rejected++;  // bad frame, unknown collar, replay: retrying won't help
    return true;
  }
  return false;  // network error, 401 (check key), 429 or 5xx: keep it and back off
}

void setup() {
  Serial.begin(115200);
  Wire.begin(LF_PIN_OLED_SDA, LF_PIN_OLED_SCL);
  if (display.begin(SSD1306_SWITCHCAPVCC, 0x3C)) display.setTextColor(SSD1306_WHITE);

  SPI.begin(LF_PIN_LORA_SCK, LF_PIN_LORA_MISO, LF_PIN_LORA_MOSI, LF_PIN_LORA_SS);
  LoRa.setPins(LF_PIN_LORA_SS, LF_PIN_LORA_RST, LF_PIN_LORA_DIO0);
  while (!LoRa.begin(LF_LORA_FREQUENCY_HZ)) {
    Serial.println("LoRa init failed, retrying");
    delay(2000);
  }
  LoRa.setSpreadingFactor(LF_LORA_SPREADING_FACTOR);
  LoRa.setSignalBandwidth(LF_LORA_BANDWIDTH_HZ);
  LoRa.setCodingRate4(LF_LORA_CODING_RATE_DENOM);
  LoRa.setSyncWord(LF_LORA_SYNC_WORD);
  LoRa.enableCrc();

  WiFi.mode(WIFI_STA);
  WiFi.begin(LF_WIFI_SSID, LF_WIFI_PASSWORD);
  showStatus();
}

void loop() {
  const int size = LoRa.parsePacket();
  if (size > 0) {
    Packet p{};
    int n = 0;
    while (LoRa.available()) {
      const int c = LoRa.read();
      if (n < LF_MAX_FRAME_LEN) p.frame[n] = (char)c;
      n++;
    }
    if (n <= LF_MAX_FRAME_LEN && lf_frame_shape_ok(p.frame, (size_t)n)) {
      p.frame[n] = '\0';
      p.rssi = (int16_t)LoRa.packetRssi();
      p.snr = LoRa.packetSnr();
      enqueue(p);
    } else {
      rejected++;  // not ours, truncated or garbage: never forwarded
    }
    showStatus();
  }

  ensureWifi();
  if (qCount > 0 && WiFi.status() == WL_CONNECTED && (int32_t)(millis() - retryAt) >= 0) {
    if (postFrame(queue[qHead])) {
      qHead = (qHead + 1) % LF_QUEUE_LEN;
      qCount--;
    } else {
      retryAt = millis() + LF_RETRY_BACKOFF_MS;
    }
    showStatus();
  }
}
