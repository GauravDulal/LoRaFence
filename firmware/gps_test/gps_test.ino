// GPS bench test: prints fix quality once a second so you can confirm wiring and pins before
// flashing the collar. Keep these pins identical to firmware/collar/config.h (the legacy test had
// RX/TX swapped compared with the transmitter). Arduino can't include files outside the sketch
// folder, so they are repeated here.
// Build:  arduino-cli compile --fqbn esp32:esp32:ttgo-lora32 firmware/gps_test

#include <SoftwareSerial.h>
#include <TinyGPS++.h>

#define LF_PIN_GPS_RX 33  // = firmware/collar/config.h
#define LF_PIN_GPS_TX 17  // = firmware/collar/config.h

static TinyGPSPlus gps;
static SoftwareSerial gpsSerial(LF_PIN_GPS_RX, LF_PIN_GPS_TX);

void setup() {
  Serial.begin(115200);
  gpsSerial.begin(9600);
  Serial.printf("GPS test: RX=%d TX=%d @9600\n", LF_PIN_GPS_RX, LF_PIN_GPS_TX);
}

void loop() {
  static uint32_t last = 0;
  while (gpsSerial.available() > 0) gps.encode(gpsSerial.read());
  if (millis() - last < 1000) return;
  last = millis();
  if (gps.charsProcessed() < 10) {
    Serial.println("No NMEA data: check wiring, baud rate and try swapping RX/TX");
    return;
  }
  Serial.printf("valid=%d lat=%.6f lon=%.6f sats=%lu hdop=%.1f age=%lums chars=%lu failed=%lu\n",
                gps.location.isValid(), gps.location.lat(), gps.location.lng(),
                (unsigned long)gps.satellites.value(), gps.hdop.hdop(), (unsigned long)gps.location.age(),
                (unsigned long)gps.charsProcessed(), (unsigned long)gps.failedChecksum());
}
