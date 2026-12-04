# CLAUDE.md — LoRaFence developer & AI assistant guide

Read this before you edit anything. User-facing docs are in [README.md](README.md). The original audit,
and what v2 did about each finding, is in [AUDIT.md](AUDIT.md).

## 1. What this is

LoRaFence v2 does GPS animal tracking and two-zone virtual fencing over LoRa. It started as a hackathon
prototype (Semi;Colon Hackathon, Jan 2025). The v1 Flask app and sketches (`src/`, `Transmitter/`,
`Receiver/`, `Hardware Test/`) were **retired**. They exist only in git history, and that history
still contains leaked Wi-Fi credentials (see AUDIT C1). Never copy anything from them.

| Piece | Code | Runs on |
|---|---|---|
| API + zone engine | `backend/` (FastAPI, SQLAlchemy 2, Alembic) | Python 3.11+ (Docker: 3.13), PostgreSQL 16 or SQLite |
| Dashboard | `frontend/` (React 19, TypeScript, Vite, Tailwind 4, react-leaflet) | browser; nginx in Docker |
| Collar | `firmware/collar/` + `firmware/common/` | ESP32 + SX127x + SSD1306 + GPS + 2 buzzers |
| Gateway | `firmware/gateway/` + `firmware/common/` | ESP32 + SX127x + SSD1306 + Wi-Fi |

The pin map (SCK 5, MISO 19, MOSI 27, SS 18, RST 14, DIO0 26, OLED SDA 4/SCL 15/RST 16) is for TTGO
LoRa32 / Heltec V1/V2 style boards. Collar GPS is on RX 33 / TX 17; confirm this on real hardware.

## 2. Data flow and contracts

```
Collar: GPS → lf_fix_ok gate → lf_engine_step (dwell + hysteresis) → buzzers
        every 15 s or on zone change (≥3 s apart): LoRa frame
          LF1|<uid>|<seq>|<fix_unix>|<lat 6dp>|<lon 6dp>|<hdop×10>|<sats>|<batt_mv>|<S|W|B|U>|<tag 16 hex>
          tag = first 8 bytes of HMAC-SHA256(collar_key, everything before the last "|"), lowercase hex
Gateway: LoRa (CRC on, sync word 0x4C, SF9) → ring queue → POST /api/v1/ingest
          JSON {"frame": "...", "rssi": int, "snr": float}, header X-Gateway-Key: lfg_…
API:    gateway key (SHA-256 lookup) → rate limit → parse/HMAC verify → seq > last_seq → quality gate
        → engine.step (same rules as firmware) → Telemetry row + Alert rows → event bus → WebSocket
Browser: REST for initial state + WS /api/v1/stream for telemetry/alert/node events
```

- **Wire format changes are cross-cutting.** Change `backend/app/core/protocol.py`,
  `firmware/common/lorafence_protocol.h`, the tests, and then regenerate the vectors
  (`python -m scripts.gen_test_vectors` from `backend/`), all in one change. The vectors live in
  `firmware/common/test_vectors.json` and `firmware/common/test/test_vectors.h`. A regression test fails
  if the vectors are stale.
- **Engine parity.** `backend/app/core/{geo,engine}.py` and `firmware/common/geofence.h` must stay in
  step. Defaults (HDOP 2.5, sats 5, age 30 s, dwell 3, release 5 m) are asserted equal by
  `tests/regression/test_repo_hygiene.py`. The C++ side is checked by `firmware/common/test/parity_test.cpp` (CI).
- **Geofence invariant.** The outer ring must contain the inner ring with at least
  `geofence_min_margin_m` (15 m) everywhere. `app/core/geo.Fence.from_rings` enforces this on create and
  update. Never bypass it (AUDIT C2/H6).
- **Replay protection.** `Node.last_seq` is updated monotonically. Rotating a collar key resets it so
  the collar can start again from 0. The firmware persists `seq` in NVS in blocks of 100.

## 3. Repository map

| Path | What |
|---|---|
| `backend/app/config.py` | `Settings` (pydantic-settings, env prefix `LORAFENCE_`). Production refuses placeholder secrets. |
| `backend/app/models.py`, `db.py` | SQLAlchemy models: User, Gateway, Geofence, Node, NodeState, Telemetry, Alert, AuditLog. `UTCDateTime`; enums stored as strings. |
| `backend/alembic/versions/0001_initial_schema.py` | Schema. Add a new revision for any model change. Batch mode is on for SQLite. |
| `backend/app/core/` | Pure logic with no I/O: `geo.py`, `engine.py`, `protocol.py`, `security.py` (argon2, JWT, Fernet, API keys), `ratelimit.py`. |
| `backend/app/services/` | `ingest.py` (pipeline), `events.py` (in-process pub/sub), `audit.py`, `firmware.py` (C header export). |
| `backend/app/api/v1/` | Routers. Role guards are `deps.viewer`, `operator` and `admin` (ranked). |
| `backend/scripts/` | `seed` (idempotent; `--admin-only` for prod), `simulate_collar`, `smoke` (live E2E), `export_firmware_config`, `gen_test_vectors`. |
| `backend/tests/` | `unit/`, `integration/` (TestClient), `regression/` (one or more tests per AUDIT finding, plus repo hygiene). |
| `frontend/src/api.ts`, `auth.tsx` | Typed client. The access token is kept in memory only; refresh uses the httpOnly cookie, single-flight. |
| `frontend/src/stream.ts` | WebSocket hook (auth as first message, backoff, refresh on close 4401). |
| `frontend/src/lib/` | Pure helpers (`geo`, `telemetry` merge/dedupe, `format`), unit-tested. |
| `frontend/src/pages/`, `components/` | Landing, Login, Map, NodeDetail, Alerts, Geofences, Admin. `NodePopup` renders text only. |
| `frontend/nginx.conf` | Serves the SPA, proxies `/api` and the WS upgrade to `api:8000`, and sets the CSP and security headers. |
| `firmware/common/` | Arduino library `LoRaFenceCommon`: `lorafence_protocol.h`, `geofence.h`, `test/parity_test.cpp`. |
| `firmware/collar/` | `collar.ino`, `config.h` (pins, intervals, engine), `geofence_config.h` (generated), `secrets.example.h`. |
| `firmware/gateway/` | `gateway.ino`, `config.h`, `secrets.example.h`. |
| `firmware/gps_test/` | GPS wiring check. |
| `docs/` | `media/` (README images), `problem-statement/`, `research/` (third-party PDFs). Not code. |
| `docker-compose.yml`, `*/Dockerfile`, `.env.example` | db + api + web. The api isn't published; everything goes through `web`. |
| `.github/workflows/ci.yml` | backend, frontend, firmware-parity and docker jobs. |
| `implementation_plan.md` | The approved v2 plan. Historical. |

## 4. Setup, run, test

Backend (from `backend/`; SQLite by default):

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

Frontend (from `frontend/`): `npm ci`, then `npm run dev` (http://localhost:5173). Vite proxies `/api` to
`LORAFENCE_API_URL` (default `http://127.0.0.1:8000`).

Docker: copy `.env.example` to `.env` and fill it in, then run `docker compose up --build -d` and open http://localhost:8080.

Checks (all of these must pass before you commit):

```powershell
cd backend; ruff check .; ruff format --check .; pytest --cov=app --cov-fail-under=85
```
```powershell
cd frontend; npm run typecheck; npm test; npm run build
```
```powershell
cd backend; python -m scripts.smoke --url http://127.0.0.1:8000
```

The smoke test needs a running server seeded by `scripts.seed`.

**Traps**
- On Windows, use `127.0.0.1`, not `localhost`. IPv6-first resolution makes every request take seconds.
- Seeded secrets (admin password if generated, gateway key, collar key) are in the untracked
  `backend/.seed-credentials.json`. Never print, log or commit it.
- In Git Bash, prefix `docker compose exec … /app/...` with `MSYS_NO_PATHCONV=1`, or the path gets rewritten.
- `core.autocrlf` is on. `.gitattributes` forces LF for `*.sh`, `Dockerfile` and `*.conf`; keep it that
  way or the container entrypoint breaks.
- Tailwind 4: custom component classes live in `index.css` as `@utility` (not `@layer components`) so
  they can be `@apply`-ed. Don't name a utility after a built-in one (for example `table-cell`).
- Firmware: build with `--library firmware/common`. The sketches have **not** been compiled or flashed
  in v2; say so in any report.
- There's no C++ compiler on the Windows dev box. The parity test runs in CI (Ubuntu, g++ + libssl-dev).

## 5. Guardrails

- **Secrets.** Never in source. The server takes them from env / `.env`; firmware takes them from untracked `secrets.h`.
  `tests/regression/test_repo_hygiene.py` scans tracked and untracked-unignored files for secret patterns.
- **Untrusted text.** Render node names, IDs and anything from the API as React text. Never use
  `dangerouslySetInnerHTML`, `innerHTML` or Leaflet `bindPopup(string)`.
- **Validation.** Pydantic schemas bound every input (lengths, finite floats, lat/lon ranges, the
  `^[A-Z0-9_]{1,16}$` node UID). Errors are proper HTTP codes with a generic `detail`, and raw input
  isn't echoed back.
- **Auth.** Every route except login/refresh, health and ingest needs a role. Ingest needs a gateway
  key. Tokens never go in URLs (the WS authenticates with its first message).
- **Engine changes** need matching backend and firmware edits plus regenerated vectors (see §2).
- **Schema changes** need an Alembic revision that upgrades and downgrades on both SQLite and PostgreSQL.
- **Every fix gets a regression test.** Bugs from AUDIT.md are pinned in `tests/regression/test_audit_findings.py`.
- Keep the stack small. Don't add frameworks for what a few lines can do.
- No binaries over a few MB in git. `docs/research/` is legacy reference material; don't add to it.
- Commit messages: short imperative subjects.

## 6. Code graph (codebase-memory)

The project is `C-Users-nero-Desktop-LoRaFence`. Python, TS/TSX and CSS are indexed. `.ino`/`.h` firmware
may be only partly indexed, so read firmware files directly. Re-index after large edits with
`index_repository` (`mode="full"`).
