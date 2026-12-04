// Gateway build configuration (no secrets here; those live in secrets.h).
#pragma once

#define LF_PIN_LORA_SCK 5
#define LF_PIN_LORA_MISO 19
#define LF_PIN_LORA_MOSI 27
#define LF_PIN_LORA_SS 18
#define LF_PIN_LORA_RST 14
#define LF_PIN_LORA_DIO0 26
#define LF_PIN_OLED_SDA 4
#define LF_PIN_OLED_SCL 15
#define LF_PIN_OLED_RST 16

// Must match firmware/collar/config.h
#define LF_LORA_FREQUENCY_HZ 868E6
#define LF_LORA_SPREADING_FACTOR 9
#define LF_LORA_BANDWIDTH_HZ 125E3
#define LF_LORA_CODING_RATE_DENOM 5
#define LF_LORA_SYNC_WORD 0x4C

#define LF_QUEUE_LEN 32              // frames buffered while Wi-Fi or the server is down
#define LF_HTTP_TIMEOUT_MS 5000
#define LF_RETRY_BACKOFF_MS 5000
