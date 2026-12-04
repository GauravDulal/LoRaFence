# LoRaFence v2 — Implementation Plan

**Status:** awaiting approval · **Author:** Claude (acting Project Lead / Senior Engineer) · **Date:** 2026-12-04
**Baseline:** commit `5b1fc7e`, audited in [AUDIT.md](AUDIT.md) (3 Critical, 9 High, 15 Medium, 11 Low).
**Decisions (from alignment questions):**
- FastAPI + React/TypeScript
- PostgreSQL in docker-compose, with SQLite as the fallback for local dev and tests
- Full hardened engine (server + firmware)
- Integrations: **auth + roles**. The geofence map editor, outbound notifications and MQTT/LoRaWAN are out of scope. Geofences are still managed through an admin API and a simple form, because the engine needs them.

**Toolchain found:** Python 3.13.17, Node 24.22 / npm 11.19, Docker 29.9 + Compose v5.7 (the **daemon is not running**), git 2.56. There is **no C/C++ compiler, arduino-cli or PlatformIO**, which limits firmware verification (see §8).

---

## 1. Goals & exit criteria

| Goal | Exit criterion |
|---|---|
| Close every Critical/High finding | Each of C1–C3 and H1–H9 maps to a code change **and** a named regression test (table in §9) |
| Production-quality backend | Typed FastAPI service with validation, auth/RBAC, migrations, structured logs, health checks. `ruff` and `pytest` pass, with ≥ 85 % line coverage on `app/` |
| Production-quality frontend | React + TS dashboard: `tsc --noEmit` clean, `vite build` succeeds, vitest unit tests pass. No CDN scripts, basic WCAG 2.2 AA conformance |
| Correct domain engine | The geofence model guarantees inner ⊂ outer. Zone engine has fix gating, dwell and hysteresis. Signed, replay-protected packets |
| Deployable | `.env.example`, two Dockerfiles, and `docker-compose.yml` (db + api + web) |
| Verified live | A scripted collar simulator drives signed packets through the real API → DB → engine → alerts on a seeded DB, with assertions |

## 2. Target architecture

```
 Collar (ESP32)  ──LoRa 868, signed LF1 frame, CRC + private sync word──►  Gateway (ESP32)
   geofence.h: zone + hysteresis + fix gating (local stimulus)               validates frame shape,
   protocol.h: LF1 encode + HMAC-SHA256 (mbedTLS), seq in NVS                adds RSSI/SNR
                                                                              │ HTTPS POST /api/v1/ingest
                                                                              │ X-Gateway-Key
                                                                              ▼
 ┌──────────────────────── backend/ (FastAPI, Python 3.13) ──────────────────────────────┐
 │ api/v1: auth · users · nodes · gateways · geofences · telemetry · alerts · health · ws │
 │ services/ingest: parse LF1 → verify HMAC (per-node key) → replay check → validate      │
 │ core/geo (shapely, local metric projection) · core/engine (zone state machine)         │
 │ core/protocol (LF1 codec) · core/security (argon2, JWT, API keys, Fernet)              │
 │ SQLAlchemy 2 + Alembic  ─►  PostgreSQL 16 (compose) / SQLite (dev, tests)               │
 │ in-process event bus ─► WebSocket /api/v1/stream (authenticated)                       │
 └────────────────────────────────────────────────────────────────────────────────────────┘
                                                                              │ REST + WS
                                                                              ▼
 ┌──────────────── frontend/ (Vite + React 19 + TypeScript + Tailwind, react-leaflet) ────┐
 │ Login · Live Map · Node detail (track replay, CSV) · Alerts · Geofences · Admin        │
 └────────────────────────────────────────────────────────────────────────────────────────┘
```

**Key design decisions**
- **The edge still decides the stimulus.** The collar decides the buzzer locally (no network dependency). The server re-evaluates every fix with the same rules for alerts and audit, and records any disagreement with the collar's reported zone.
- **A geofence is one inner polygon plus an outer one**, either derived as `buffer(inner, margin_m)` or given explicitly. An explicit outer polygon is validated with `outer.contains(inner)`, the minimum margin (≥ 15 m by default) and polygon validity, and is rejected with 422 otherwise. This makes C2 impossible to express.
- **Ingest is `POST` + gateway API key + per-node HMAC.** The old `GET /receive-data` is removed. This is a breaking change on purpose: the firmware is upgraded in the same change.
- **One schema, two engines.** SQLAlchemy models stay portable (geometry stored as GeoJSON text plus a bbox). Spatial evaluation runs in Python/shapely, so SQLite and Postgres behave identically. PostGIS stays an optional later optimisation.

## 3. Repository layout (after)

```
backend/
  app/
    main.py              # app factory, middleware (security headers, CORS, request-id, logging)
    config.py            # pydantic-settings; reads .env; fails fast on missing secrets in prod
    db.py                # engine/session, SQLite pragmas (FK on, WAL)
    models.py            # SQLAlchemy 2 typed models
    schemas.py           # Pydantic v2 request/response models (strict validation)
    deps.py              # auth dependencies, role guards, pagination
    core/
      geo.py             # metric projection, buffer, contains, distance-to-boundary
      engine.py          # ZoneEngine: fix gating, dwell, hysteresis, transitions → alerts
      protocol.py        # LF1 frame codec + HMAC verify (constant-time)
      security.py        # argon2 hashing, JWT, API-key gen/hash, Fernet for node keys
      ratelimit.py       # small token-bucket limiter (login, ingest)
    services/            # ingest.py, alerts.py, events.py (pub/sub for WS)
    api/v1/              # auth, users, nodes, gateways, geofences, telemetry, alerts, health, stream
  alembic/ + alembic.ini # migrations (0001_initial)
  scripts/
    seed.py              # idempotent seed + legacy-data migration (see §6)
    simulate_collar.py   # signs LF1 frames, posts via gateway key (smoke tests & demos)
    export_firmware_config.py  # DB geofence → firmware/collar/geofence_config.h
  tests/{unit,integration,regression}/ + conftest.py
  pyproject.toml         # deps pinned (ranges), ruff + pytest + coverage config
  Dockerfile
frontend/
  src/{api,components,pages,hooks,lib}/  # typed API client, auth context, WS hook
  index.html, vite.config.ts, tsconfig.json, tailwind config, vitest tests
  Dockerfile + nginx.conf   # static build, /api and /api/v1/stream proxied to backend
firmware/
  common/  lorafence_protocol.h · geofence.h · test_vectors.json (shared with backend tests)
  collar/  collar.ino · config.h · geofence_config.h (generated) · secrets.example.h
  gateway/ gateway.ino · config.h · secrets.example.h
  gps_test/ gps_test.ino   # one sketch per folder, names match
docs/
  media/  (README images, deduped problem-statement screenshots)
  research/ (papers; see §7 decision)
docker-compose.yml · .env.example · .gitignore · .dockerignore · .editorconfig
README.md · CLAUDE.md · AUDIT.md (+ "Remediation status" appendix) · implementation_plan.md
```

## 4. Security hardening (mapped to findings)

| Area | Change | Closes |
|---|---|---|
| Secrets | No secrets in source. Backend reads `.env` (`LORAFENCE_SECRET_KEY`, `LORAFENCE_FERNET_KEY`, DB URL, bootstrap admin). Firmware uses `secrets.h` (git-ignored) with a committed `secrets.example.h`. **You must rotate the leaked Wi-Fi password.** History rewrite (`git filter-repo`) is documented but **not** run without your explicit OK | C1 |
| AuthN | Argon2id password hashing. Short-lived JWT access token (15 min) plus refresh token (httpOnly, SameSite=Strict cookie). Login rate-limited, with lockout backoff | C3 |
| AuthZ | Roles `admin` / `operator` / `viewer`, enforced per route by dependency guards. Gateways use their own API keys (stored as SHA-256 hashes, shown once at creation) and can only call ingest | C3, M1 |
| Ingest integrity | `POST /api/v1/ingest` with `X-Gateway-Key`. LF1 frame HMAC-SHA256/64-bit tag with a per-node key (Fernet-encrypted at rest). Monotonic `seq` replay protection. Strict range/finite validation (no NaN/Inf), node-id regex | C3, H1, H4, H8, M2 |
| Output safety | React renders text only. No `dangerouslySetInnerHTML` (lint rule). Map popups are React components. CSV export is server-side, with formula-injection escaping | C3 |
| Transport | HTTPS expected at the reverse proxy. The gateway supports an HTTPS URL with a CA pin, plus an HTTP opt-in for LAN demo, clearly flagged | H8 |
| Headers | CSP (self only plus OSM tiles), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`. HSTS when behind TLS. Restricted CORS allow-list | M4, M5 |
| Errors | Uniform error envelope with correct HTTP codes. No stack traces to clients. Request-id in logs | M1 |
| Dependencies | Version-pinned Python and npm deps with lockfile. No runtime CDNs (Leaflet, Tailwind and fonts are bundled) | M5, M14 |

## 5. Data model (SQLAlchemy 2 / Alembic `0001_initial`)

| Table | Key columns | Notes |
|---|---|---|
| `users` | id, email (unique), password_hash, role, is_active, created_at, last_login_at | Bootstrap admin from env on seed |
| `gateways` | id, name, api_key_hash (unique), is_active, last_seen_at | |
| `nodes` | id, node_uid (`^[A-Z0-9_]{1,16}$`, unique), display_name, species, color, hmac_key_enc, last_seq, geofence_id FK, is_active, last_seen_at | Replaces hard-coded `NODE_1` and the 5-colour palette |
| `geofences` | id, name, inner_geojson, outer_geojson, margin_m, created_by, updated_at, version | Validated inner ⊂ outer |
| `telemetry` | id, node_id FK, gateway_id FK, seq, fix_time, recv_time, lat, lon, hdop, sats, battery_mv, rssi, snr, reported_zone, evaluated_zone, fix_ok | Index (node_id, recv_time). Full history (fixes H3/M12 server side) |
| `node_state` | node_id PK, zone, pending_zone, pending_count, since | Persisted engine state (survives restarts) |
| `alerts` | id, node_id FK, kind (`WARNING`/`BREACH`/`RETURNED`/`OFFLINE`/`ZONE_MISMATCH`), zone_from, zone_to, telemetry_id, created_at, acknowledged_by, acknowledged_at | |
| `audit_log` | id, actor, action, entity, entity_id, at, detail | Admin changes |

## 6. Core engine upgrades

**Geometry (`core/geo.py`)**
- Uses a local azimuthal-equidistant projection around the polygon centroid, so `buffer`, `contains` and `distance_to_boundary` work in metres.
- Validates polygon count (3–64 vertices), self-intersection and closure.

**Zone engine (`core/engine.py`)**, a pure, deterministic state machine:
- **Fix gating:** a fix is used only if `fix_ok`, HDOP ≤ 2.5, sats ≥ 5, and fix age ≤ 30 s. Bad fixes are stored but don't change state.
- **Zones:** `SAFE` (inside inner) → `WARNING` (inside outer only) → `BREACH` (outside outer).
- **Escalation dwell:** moving to a worse zone needs `N=3` consecutive qualifying fixes.
- **Release hysteresis:** moving back to a better zone needs the point to be inside that zone by ≥ `release_margin_m` (5 m) for `N` fixes.
- **Alerts:** an alert is emitted on every confirmed transition. `OFFLINE` fires when a node is silent for longer than the threshold (periodic task). `ZONE_MISMATCH` fires when the collar's reported zone differs from the server's evaluation for longer than N fixes.

**Protocol LF1 (`core/protocol.py` ↔ `firmware/common/lorafence_protocol.h`)**
```
LF1|<node_uid>|<seq>|<fix_unix>|<lat 6dp>|<lon 6dp>|<hdop x10>|<sats>|<batt_mv>|<zone S/W/B>|<tag 16 hex>
tag = first 8 bytes of HMAC-SHA256(node_key, everything before the last '|')
```
Under 80 bytes, ASCII, and easy to inspect. `firmware/common/test_vectors.json` holds known frames and tags, polygons and points, and expected zones. Backend tests assert against it, and the firmware headers implement the same algorithm.

**Firmware (rewritten, one folder per sketch)**
- `HardwareSerial(2)` for GPS, with pins in `config.h` (M8/M9).
- LoRa CRC on, private sync word, explicit SF/BW/TX power (H4).
- Transmit interval of 15 s, plus immediate send on a zone change; light-sleep between fixes (H7).
- Buzzers driven by the same dwell/hysteresis rules (H6), with `seq` persisted in NVS (Preferences).
- Node ID from build config, with a MAC-derived fallback (M10).
- Gateway: non-blocking Wi-Fi reconnect with backoff, a small ring-buffer upload queue, JSON POST with RSSI/SNR, HTTPS (M13, H8).
- Removes `while(!Serial)` (L1) and fixes the OLED overflow (L8).

**Legacy data migration (`scripts/seed.py`, idempotent)**
- Creates the bootstrap admin from env, a demo gateway (key printed once), and node `NODE_1` (species "Rhino", colour red).
- Creates geofence `UTC Campus Demo` using the **inner polygon from `transmitter.ino`** with the outer zone **regenerated as a 20 m buffer**. The original broken outer ring isn't kept as-is (it violates containment) and is recorded in the geofence's description.
- Imports `collar.ino`'s variant as a second geofence on the same terms.
- There's no legacy telemetry to migrate (the old server was in-memory only).

## 7. UI pages (React + TS, Tailwind, react-leaflet, bundled assets)

| Route | Access | Content |
|---|---|---|
| `/` | public | Product landing page (the old content ported: overview, species cards, Why LoRa, comparison table). Fixes M6/M7/M11/L3/L4: local images, valid HTML, labelled controls, focus styles |
| `/login` | public | Email and password form, accessible errors |
| `/app/map` | viewer+ | Live map that auto-fits to nodes (H2). Zone polygons drawn. Per-node marker coloured by zone, last-seen age, battery and RSSI. Side list of nodes is keyboard-accessible. WebSocket live updates, with no duplicate append (H3) |
| `/app/nodes/:id` | viewer+ | Track history with time-range filter and replay slider. Telemetry table. Server-side CSV export |
| `/app/alerts` | viewer+ | Alert feed with filters. Operators can acknowledge |
| `/app/geofences` | operator view / admin edit | Polygons on the map. Admin create/edit by vertex list or GeoJSON paste, with live validation of the 422 rules (no drawing editor, per scope) |
| `/app/admin` | admin | Users (invite, role, deactivate), gateways (create, rotate key), nodes (register, rotate HMAC key, assign geofence, download `config.h` snippet) |

Accessibility baseline (WCAG 2.2 AA): semantic landmarks, labelled buttons, visible focus, colour plus text for zones, responsive layout without the fixed sidebar margin, and a non-map list view of nodes.

**Asset and repo cleanup (§3 layout)**
- Images move to `docs/media/` (the duplicated screenshots are removed).
- Web images move to `frontend/public/`. The unused `lorafence.png` and `favicon-32x32.png` are dropped.
- Retired files: `src/`, `Transmitter/`, `Receiver/`, `Hardware Test/`, `src/templates/font.css`.
- **Decision for you:** `Research_Papers/` (15 MB of third-party PDFs). Default: move to `docs/research/` and keep. The alternative is replacing them with a `docs/research/README.md` of citations and links, which avoids redistribution, though history keeps the bytes.

`.gitignore` will cover Python, Node, env and secrets, DB files, build output, `firmware/**/secrets.h`, `.claude/` and `.mcp.json`.

## 8. Verification plan

| Layer | Command | Gate |
|---|---|---|
| Lint | `ruff check backend` · `ruff format --check backend` | 0 errors |
| Backend unit | `pytest backend/tests/unit`: geo (containment, buffer, distance), engine (gating, dwell, hysteresis, all transitions), protocol (vectors, tamper, replay), security (hash, JWT expiry, API keys) | pass |
| Backend integration | `pytest backend/tests/integration`: TestClient + SQLite, fresh `alembic upgrade head` per session. Auth flows, RBAC matrix (every route × role), ingest end-to-end, geofence 422 rules, CSV, WebSocket auth and push | pass |
| Regression | `pytest backend/tests/regression`: one named test per AUDIT finding (§9) | pass |
| Coverage | `pytest --cov=app` | ≥ 85 % |
| Frontend | `npm run typecheck` (`tsc --noEmit`), `npm run test` (vitest), `npm run build` | pass |
| Migrations | `alembic upgrade head` → `downgrade base` → `upgrade head` on SQLite | pass |
| Live E2E smoke | `scripts/smoke.py`: fresh SQLite DB → migrate → seed → start uvicorn → log in → `simulate_collar.py` walks a path SAFE → WARNING → BREACH → SAFE with signed frames (plus one tampered, one replayed, one NaN frame) → assert DB rows, alerts, rejected frames, WS events and the built frontend served | pass |
| Docker | `docker compose build` and `up`, health checks green, smoke against Postgres. **Needs Docker Desktop running.** I'll ask you to start it at that point; if it's unavailable, I'll report this step as not run | pass / reported |
| Firmware | **Can't be compiled here** (no toolchain). The parity check is the shared `test_vectors.json` plus careful review. I'll document `arduino-cli compile` commands and report firmware as **unverified by compilation** | reported honestly |

## 9. Finding → fix → test map (Critical & High)

| Finding | Fix | Regression test |
|---|---|---|
| C1 secrets | `.env`/`secrets.h`, `.gitignore`, rotation note | `test_no_secrets_in_tree` (scans the tree for known credential patterns and the old SSID/IP) |
| C2 inner ⊄ outer | Validated or derived outer zone, 422 otherwise | `test_c2_rejects_outer_not_containing_inner`, `test_c2_legacy_polygons_fixed_on_seed` |
| C3 unauthenticated ingest + XSS | Gateway key + HMAC + node regex. React text rendering | `test_c3_ingest_requires_gateway_key`, `test_c3_html_node_id_rejected`, frontend vitest `NodePopup renders text` |
| H1 NaN poisoning | Finite/range validation, strict JSON | `test_h1_nan_inf_rejected_and_feed_stays_valid` |
| H2 map not centred | `fitBounds` on data | vitest `computeBounds` + E2E check of map bounds util |
| H3 duplicate append/leaks | Server history + WS deltas, client de-dupe by seq | `test_h3_duplicate_seq_ignored`, vitest `mergeTelemetry dedupes` |
| H4 no CRC/auth on radio | LF1 HMAC + replay + CRC/sync word in firmware | `test_h4_tampered_frame_rejected`, `test_h4_replay_rejected` |
| H5 firmware won't build | One sketch per folder | `test_h5_firmware_layout` (folder name = sketch name, one `.ino` each) |
| H6 jitter / no gating | Engine gating, dwell, hysteresis (server + firmware) | `test_h6_*` (jitter at boundary doesn't flap, bad HDOP ignored) |
| H7 continuous TX | Interval + on-change TX, sleep (firmware) | `test_h7_firmware_tx_interval_configured` (static config check); otherwise unverified |
| H8 unencoded HTTP forward | JSON POST, HTTPS support | `test_h8_ingest_rejects_query_string_get` |
| H9 no tests/CI | This suite + `.github/workflows/ci.yml` | CI runs everything above (except Docker and firmware) |

Medium and Low findings are fixed when they fall in rewritten code, which covers most of them. AUDIT.md gets a **Remediation status** appendix that lists each finding as fixed, mitigated or open.

## 10. Execution order (after approval)

1. Scaffold `backend/` (config, db, models, Alembic) → core (geo, engine, protocol, security) with unit tests.
2. API routes + services + WebSocket → integration and regression tests.
3. Seed, legacy migration, simulator, smoke script.
4. `frontend/` (Vite React TS): pages, typed client, vitest → typecheck and build.
5. `firmware/` rewrite + shared vectors + config exporter.
6. Docker, compose, `.env.example`, CI workflow, `.gitignore`. Move or retire legacy files with `git mv` and `git rm`, keeping history.
7. Run the full verification (§8). Update README, CLAUDE.md and the AUDIT remediation appendix. Re-index codebase-memory.

I'll work on a feature branch (`feat/v2-platform`) and won't push or commit to `main` without asking.

## 11. Risks & open items

- **Firmware is unverified** without hardware or a compiler. Flash and test it on a bench before any field use.
- **Leaked Wi-Fi credentials** stay in git history until a history rewrite and force-push, which only you can approve.
- **Docker verification** depends on Docker Desktop being started.
- **Regulatory:** the 868 MHz duty cycle and power limits must be checked against Nepal's RF policy. Defaults are conservative (15 s interval).
- **Scope:** the map-drawing geofence editor, notifications and MQTT/LoRaWAN are deferred. The API is designed so they can be added without schema changes.
