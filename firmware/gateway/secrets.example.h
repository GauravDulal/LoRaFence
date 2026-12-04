// Copy to secrets.h (gitignored) and fill in. NEVER commit secrets.h.
#pragma once

#define LF_WIFI_SSID "your-wifi-name"
#define LF_WIFI_PASSWORD "your-wifi-password"

// Base URL of the LoRaFence server, no trailing slash. Use https:// in production.
#define LF_SERVER_URL "https://lorafence.example.org"

// Gateway API key, shown once when an admin creates the gateway (Admin page → Gateways).
#define LF_GATEWAY_API_KEY "lfg_replace_me"

// PEM root certificate of the server's CA, required for https:// URLs (certificate pinning to a CA).
// Leave empty only for a plain-http LAN test server.
#define LF_SERVER_ROOT_CA ""
