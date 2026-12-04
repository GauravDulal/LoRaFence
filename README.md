# LoRaFence — LoRa Wildlife Tracking & Virtual Fencing

![LoRaFence Logo](./docs/media/logo_readme.png)

LoRaFence tracks animals with GPS collars over LoRa radio and keeps them inside a two-zone virtual
fence. Each collar checks its own position against the fence and sounds a warning (one buzzer) or a
breach alarm (both buzzers). It also sends a signed position report over LoRa to a gateway. The
gateway forwards the report over HTTPS to the LoRaFence server, which re-checks the zone, stores the
track, raises alerts and streams everything live to a web dashboard.

It began as a hackathon prototype at **United Technical College** (Semi;Colon Hackathon, January 2025).
Version 2 rebuilds it as a hardened platform: authenticated and signed data path, persistent storage,
role-based access, a corrected geofence engine, automated tests, Docker images and CI.

> **Status:** the server, dashboard and test suite are verified (see [Verification](#verification)).
> The v2 firmware has **not yet been compiled or flashed on hardware**. Bench-test it before using it on
> animals. [AUDIT.md](AUDIT.md) lists every original finding and its remediation status.

---

## Motivation

Human–wildlife conflict is a recurring problem in Nepal: rhinos, tigers, elephants and leopards cause
casualties and are killed in turn. See the news links in
[`docs/problem-statement/problemsattement.txt`](docs/problem-statement/problemsattement.txt) and the papers in
[`docs/research/`](docs/research/). Cellular coverage is poor in forests and grazing land, and LoRa gives
long-range, low-power links without a carrier.

## Features

| Area | What you get |
|---|---|
| **Geofencing** | Inner (safe) and outer (warning) rings. The outer ring must contain the inner one with a minimum margin (default 15 m), which the server enforces. Zones are SAFE, WARNING, BREACH or UNKNOWN. |
| **Robust zone engine** | Fixes are ignored unless HDOP ≤ 2.5, satellites ≥ 5 and fix age ≤ 30 s. A zone change needs 3 consecutive fixes (dwell). Moving back toward safety needs an extra 5 m (hysteresis). The same rules run on the collar and on the server. |
| **Secure radio link** | `LF1` frames with a per-collar HMAC-SHA256 tag and a monotonic sequence number (replay protection), LoRa CRC and a private sync word. |
| **Authenticated ingest** | Gateways `POST` JSON to `/api/v1/ingest` with an API key, with rate limits. Bad, tampered or replayed frames are rejected and audited. |
| **Live dashboard** | React map that fits the fleet, coloured zone markers, fence overlays, per-collar track history, battery, HDOP and last-seen, all pushed over an authenticated WebSocket. |
| **Alerts** | BREACH, WARNING, RETURNED, OFFLINE and ZONE_MISMATCH (when the collar and server disagree). Operators acknowledge them. |
| **Users & roles** | `viewer` (read), `operator` (+ acknowledge alerts, validate fences), `admin` (+ fences, collars, gateways, users). Passwords use argon2id. Short-lived access tokens plus an httpOnly refresh cookie, with server-side revocation. |
| **Provisioning** | Register a collar or gateway and its key is shown once. Key rotation. One-click firmware geofence header per collar. |
| **Data** | PostgreSQL (Docker) or SQLite (local), Alembic migrations, telemetry history and CSV export (formula-injection safe). |

Out of scope for now: drawing fences on the map (fences are entered as coordinate lists), notifications
(SMS/email/push), MQTT/LoRaWAN, a Raspberry Pi display, mesh networking and 433 MHz builds.

## Architecture

```
 GPS ─► Collar ESP32 (firmware/collar)
          │ gated zone engine → buzzers + OLED
          │ LF1|uid|seq|time|lat|lon|hdop|sats|batt|zone|HMAC tag     (LoRa 868 MHz, CRC, sync 0x4C)
          ▼
        Gateway ESP32 (firmware/gateway) ── queue ── HTTPS POST /api/v1/ingest  (X-Gateway-Key)
          ▼
        FastAPI (backend/) ── verify HMAC + seq ─► zone engine ─► telemetry + alerts ─► PostgreSQL/SQLite
          │                                                                │
          └──────────── WebSocket /api/v1/stream ◄────── event bus ◄───────┘
          ▼
        React dashboard (frontend/)  served by nginx, which also proxies /api
```

![System Architecture Diagram](./docs/media/System_Flow_Diagram.png)

*The diagram shows the original hackathon concept. The block diagram above is the current data path.*

## Repository layout

```
LoRaFence/
├── backend/                 FastAPI app, Alembic migrations, scripts, pytest suite, Dockerfile
│   ├── app/core/            geo.py · engine.py · protocol.py · security.py · ratelimit.py
│   ├── app/api/v1/          auth · users · gateways · geofences · nodes · alerts · ingest · stream · health
│   ├── app/services/        ingest pipeline, event bus, audit log, firmware header export
│   ├── scripts/             seed · simulate_collar · smoke · export_firmware_config · gen_test_vectors
│   └── tests/               unit/ · integration/ · regression/
├── frontend/                React + TypeScript + Vite + Tailwind + Leaflet, vitest, nginx Dockerfile
├── firmware/
│   ├── common/              shared Arduino library: LF1 codec + geofence/zone engine (+ host parity test)
│   ├── collar/              collar sketch
│   ├── gateway/             gateway sketch
│   └── gps_test/            GPS wiring check
├── docs/                    media/ · problem-statement/ · research/ (reference PDFs)
├── docker-compose.yml       PostgreSQL + API + web
├── .env.example             every setting the stack needs (placeholders only)
├── AUDIT.md                 original audit + remediation status
└── CLAUDE.md                developer and AI-assistant guide
```

## Quick start (Docker)

You need Docker with Compose v2.

1. Copy `.env.example` to `.env` and replace every placeholder. The file has commands to generate
   strong values. Set `LORAFENCE_SEED_DEMO=1` if you want the demo fence, gateway and collar.
2. Start the stack:

```powershell
docker compose up --build -d
```

3. Open http://localhost:8080 and sign in with `LORAFENCE_ADMIN_EMAIL` and `LORAFENCE_ADMIN_PASSWORD`.

With demo seeding on, the demo gateway and collar keys are written once to `/app/data/.seed-credentials.json`
inside the `api` volume. Treat that file as a secret.

## Local development

Backend (Python 3.11+; CI uses 3.13). It uses SQLite by default:

```powershell
cd backend
```
```powershell
python -m venv .venv
```
```powershell
.venv\Scripts\Activate.ps1
```
```powershell
pip install -e ".[dev]"
```
```powershell
alembic upgrade head
```
```powershell
python -m scripts.seed
```
```powershell
uvicorn app.main:app --port 8000 --reload
```

The seed is idempotent. It creates the admin, the two migrated demo fences, a demo gateway and collar
`NODE_1`, and writes their secrets to the untracked `backend/.seed-credentials.json`. Nothing secret is
printed. In development, if `LORAFENCE_ADMIN_PASSWORD` isn't set, a random admin password is generated
and stored in that file.

Frontend (Node 24). In a second terminal:

```powershell
cd frontend
```
```powershell
npm ci
```
```powershell
npm run dev
```

Open http://localhost:5173. Vite proxies `/api` and the WebSocket to `http://127.0.0.1:8000`; set
`LORAFENCE_API_URL` to point it elsewhere.

Drive the system without hardware. This simulator signs real LF1 frames and walks SAFE → WARNING → BREACH → SAFE:

```powershell
python -m scripts.simulate_collar --loop --interval 2
```

Use `127.0.0.1` rather than `localhost` on Windows. `localhost` resolves to IPv6 first, which makes
local requests very slow.

## Firmware

See [firmware/README.md](firmware/README.md) for libraries, build commands and provisioning. In short:

1. Admin → register the collar and copy the one-time key into `firmware/collar/secrets.h`, which is
   untracked; start from `secrets.example.h`.
2. Download the collar's firmware config into `firmware/collar/geofence_config.h`.
3. Admin → add a gateway and put its key, Wi-Fi details and server URL into `firmware/gateway/secrets.h`.
4. Build with `arduino-cli compile --library firmware/common …` and flash.

Check that your LoRa frequency, duty cycle and transmit power are allowed where you operate. Nepal's
policy is in [`docs/research/Radio-Frequency-Policy-2080-English.pdf`](docs/research/Radio-Frequency-Policy-2080-English.pdf).

## API

Interactive docs are at `/api/docs` when `LORAFENCE_ENV` isn't `production`. The main endpoints:

| Method | Path | Who |
|---|---|---|
| POST | `/api/v1/auth/login` · `/refresh` · `/logout`, GET `/auth/me` | anyone / signed in |
| POST | `/api/v1/ingest` | gateway (`X-Gateway-Key`) |
| WS | `/api/v1/stream` (first message `{"type":"auth","token":…}`) | viewer+ |
| GET | `/api/v1/nodes`, `/nodes/{id}`, `/nodes/{id}/telemetry`, `/nodes/{id}/telemetry.csv` | viewer+ |
| GET | `/api/v1/geofences`, `/geofences/{id}`; GET `/alerts` | viewer+ |
| POST | `/api/v1/alerts/{id}/ack`, `/geofences/validate` | operator+ |
| POST/PUT/PATCH/DELETE | geofences, nodes (+ `rotate-key`, `firmware-config`), gateways, users | admin |
| GET | `/api/v1/healthz`, `/api/v1/readyz` | public |

Errors use HTTP status codes (400/401/403/404/409/422/429) and a JSON `detail`.

## Testing

```powershell
cd backend; ruff check .; ruff format --check .; pytest --cov=app
```
```powershell
cd frontend; npm run typecheck; npm test; npm run build
```

Run the live end-to-end smoke test against a running, seeded server:

```powershell
cd backend; python -m scripts.smoke --url http://127.0.0.1:8000
```

The firmware parity test runs on Linux/macOS with `g++` and OpenSSL. CI runs it on every push:

```sh
g++ -std=c++17 -Wall -Wextra -Werror -DLF_HOST_TEST firmware/common/test/parity_test.cpp -lcrypto -o parity && ./parity
```

CI (`.github/workflows/ci.yml`) runs lint, tests with ≥ 85% coverage, PostgreSQL migrations up/down/up,
the live smoke test, frontend checks, the firmware parity test and the Docker builds.

## Verification

Verified locally for v2:
- 166 backend tests (unit, integration, regression) pass with 95% coverage, and ruff is clean.
- Frontend typecheck, 17 vitest tests and the production build all pass.
- The live smoke test (25 checks: auth, seeded data, WebSocket, dwell, tamper/replay rejection, telemetry,
  CSV, alerts) passes against a seeded SQLite server. It also passes through nginx in the full Docker
  stack, on PostgreSQL in production mode.
- Alembic downgrade and upgrade both succeed on PostgreSQL.

Not yet verified:
- Firmware compile and on-device behaviour (no ESP32 toolchain or hardware was available).
- The C++ parity test, which runs in CI only.
- Screenshots of the authenticated dashboard pages. They're covered by component and API tests, but
  nobody has reviewed them by eye.

## Gallery

<table>
  <tr>
    <td><img src="./docs/media/LoRaFence Equipments.png" alt="Labelled LoRaFence equipment" width="200"></td>
    <td><img src="./docs/media/LoRaFence_Figure.png" alt="LoRaFence grazing concept figure" width="200"></td>
    <td><img src="./docs/media/photo_2025-01-03_19-14-39.jpg" alt="Prototype hardware photo 1" width="200"></td>
  </tr>
  <tr>
    <td><img src="./docs/media/photo_2025-01-03_19-14-54.jpg" alt="Prototype hardware photo 2" width="200"></td>
    <td><img src="./docs/media/Product1.webp" alt="Collar product render 1" width="200"></td>
    <td><img src="./docs/media/product2.webp" alt="Collar product render 2" width="200"></td>
  </tr>
</table>

## Documentation

- [CLAUDE.md](CLAUDE.md): architecture, conventions, traps and guardrails for contributors
- [AUDIT.md](AUDIT.md): the original technical audit and its remediation status
- [firmware/README.md](firmware/README.md): firmware build and provisioning
