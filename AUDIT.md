# LoRaFence — Technical Audit Report

**Audit date:** 2026-12-04 · **Commit audited:** `5b1fc7e` (main, 87 commits, 2025-01-03 → 2025-01-05)
**Scope:** every tracked source, template, style, config and firmware file, plus git history. Binary assets and PDFs were inventoried, not reviewed for content.
**Method:**
- Read every line of every text file.
- Cross-checked with the `codebase-memory` graph (`get_architecture`, `search_graph`, `check_index_coverage`).
- Ran the Flask app with `test_client` (Flask 3.1.3) to confirm the server-side findings.
- Ran a Python port of the firmware's `isInsidePolygon` against the committed geofence coordinates.

Firmware findings come from static reading. No hardware was available.

> **Update (v2, branch `feat/v2-platform`):** every finding below now has a status in
> [Appendix A — Remediation status](#appendix-a--remediation-status). The findings themselves describe commit `5b1fc7e` and are kept unchanged as the baseline.

Labels: **[Confirmed]** = reproduced by running code · **[Static]** = from reading the source · **[Inferred]** = depends on the library or hardware behaviour noted.

---

## 1. Executive summary

LoRaFence is a three-day hackathon prototype. The end-to-end idea is sound: collar → LoRa → gateway → Flask → Leaflet. The code is small: about 40 lines of Python, about 115 lines of dashboard JavaScript and three Arduino sketches. That makes everything below cheap to fix.

The prototype has **no security boundary at any hop** (radio, HTTP, browser). It **commits Wi-Fi credentials**. Its **core virtual-fence logic is geometrically wrong**: the inner zone is not inside the outer zone, and the zone margin is below GPS accuracy. The **dashboard degrades over time**: it re-plots duplicate points every second, leaks event handlers and never centres on the animals. Nothing is persisted and there are no tests.

### Readiness verdict

| Use | Verdict |
|---|---|
| Hackathon / classroom demo on a private LAN | ✅ Ready, with the workarounds in CLAUDE.md §4 |
| Pilot on real animals | ❌ **Not ready.** Fix the geofence (C2, H6) first: animals inside the safe zone can receive the strongest stimulus |
| Internet-exposed or production deployment | ❌ **Not ready.** Fix the unauthenticated ingest + stored XSS (C3), the secrets (C1) and the lack of persistence first |

### Domain scorecard

| Domain | Score /10 | Headline |
|---|---|---|
| Security | 2 | Committed credentials, unauthenticated ingest, stored XSS, no radio auth or CRC |
| Correctness & runtime | 3 | NaN poisoning, duplicate-append loop, map never centres, firmware won't build as checked in |
| Architecture & design | 4 | Clear pipeline, but state-changing GET, no persistence layer, copy-pasted firmware |
| Database & data integrity | 2 | No storage, no timestamps, no validation, no history |
| Core domain (geofence / GPS / LoRa) | 3 | Inner ⊄ outer polygon, sub-GPS-accuracy margins, no fix validation, no duty-cycle control |
| Frontend, UX & accessibility | 4 | Attractive, but dead links, invalid HTML, 404 fonts, missing labels and focus styles |
| Performance & scalability | 4 | Fine for 1–5 nodes. Unbounded client growth. Single-process in-memory state |
| DevOps, dependencies & git hygiene | 2 | No requirements file, unpinned CDNs, 23 MiB of binaries in git, secrets in history |
| Testing & observability | 1 | Zero tests, no CI, no structured logging |
| **Overall** | **2.8** | Demo-grade prototype |

### Severity breakdown

| Severity | Count | IDs |
|---|---|---|
| Critical | 3 | C1 secrets · C2 geofence containment · C3 unauthenticated ingest + stored XSS |
| High | 9 | H1 NaN poisoning · H2 map never centres · H3 append-every-poll leak · H4 LoRa no CRC/auth · H5 firmware won't build · H6 zone margin < GPS error · H7 continuous TX / no power mgmt · H8 unencoded plain-HTTP forwarding · H9 no tests/CI |
| Medium | 15 | M1–M15 |
| Low | 11 | L1–L11 |
| **Total** | **38** | |

---

## 2. File-by-file inventory & health map

Health: 🟢 OK · 🟡 issues · 🔴 serious issues · ⚫ dead/duplicate

| File | Lines | Role | Health | Key findings |
|---|---|---|---|---|
| `src/app.py` | 40 | Flask backend | 🔴 | C3, H1, M1, M2, M3, M4, L10 |
| `src/templates/dashboard.html` | 201 | Dashboard + inline JS | 🔴 | C3, H1, H2, H3, M5, M11, M12, L2, L6 |
| `src/templates/index.html` | 704 | Landing page | 🟡 | M5, M6, M7, M11, L3, L4, L11 |
| `src/static/app.js` | 58 | Landing JS | 🟡 | M7, L5 |
| `src/static/style.css` | 261 | Dashboard CSS | 🟡 | L4 (dead commented blocks) |
| `src/templates/font.css` | 1 | Font imports | ⚫ | M6 (never served → 404) |
| `src/static/assets/favicon/site.webmanifest` | 20 | PWA manifest | 🟡 | L7 |
| `src/static/assets/favicon/*.png/.ico/.svg` | — | Favicons | 🟢 | — |
| `src/static/assets/image/*` | — | Images | 🟡 | `lorafence.png` (3 MB) and `favicon-32x32.png` unused by the app |
| `Transmitter/transmitter.ino` | 172 | Collar firmware | 🔴 | C2, H4, H5, H6, H7, M8, M9, M10, L1, L8 |
| `Transmitter/collar.ino` | 172 | Collar variant | ⚫🔴 | Same as above, plus duplicates transmitter.ino (H5) |
| `Receiver/receiver.ino` | 115 | Gateway firmware | 🔴 | C1, H4, H8, M13, L1 |
| `Hardware Test/gps_test.ino` | 103 | GPS smoke test | 🟡 | M8 (swapped pins), L1 |
| `README.md` | — | Docs | 🟢 | Rewritten during this audit. The old version over-claimed features (M15) |
| `.gitignore` | 1 | Git config | 🔴 | M14 |
| `Problem Statement/problemsattement.txt` | 8 | Links | 🟡 | L9 (misspelt name) |
| `Assets/*` (9), `Problem Statement/*.png` (12) | — | Images | 🟡 | M14 (2 duplicated screenshots, ~9 MB) |
| `Research_Papers/*` (9 PDFs, 1 PNG) | — | References | 🟡 | M14, L11 (15 MB third-party PDFs in git) |

**Code-graph cross-check:** the `codebase-memory` index has 319 nodes and 357 edges. It found 4 routes (`/`, `/dashboard`, `/receive-data`, `/get-latest-data`) and 10 functions (Python: `index`, `dashboard`, `receive_data`, `get_latest_data`; JS: `getMarkerColor`, `updateMap`, `fetchData`, `exportToCSV`). Those match the source exactly.
- `check_index_coverage` reports `index.html` lines 259 and 295 as partially parsed (raw `&`, L3).
- It reports all `.ino` files as `not_tracked`. The graph doesn't cover firmware, so firmware was audited by reading the source only.
- There are no orphan symbols: every JS function is called from the inline script, and every route is reachable.

---

## 3. Findings

### 3.1 Security

**C1 — Wi-Fi credentials committed to source and history** · Critical · [Static]
`Receiver/receiver.ino:25-26` hard-codes an SSID and password. They were introduced in commit `6531589` and are still in HEAD. Anyone who clones the repo (it has a GitHub remote) gets them. `receiver.ino:27` also leaks an internal LAN IP.
*Fix:* rotate the password. Move the values to an untracked `secrets.h` (add it to `.gitignore`) and commit a `secrets.example.h`. Consider purging history with `git filter-repo`.

**C3 — Unauthenticated ingest + stored XSS on the dashboard** · Critical · [Confirmed]
- `src/app.py:16-29`: any client that can reach port 5001 (bound to `0.0.0.0`, `app.py:40`) can create or overwrite any node's position. There's no token, no source allow-list and no rate limit.
- `node_id` isn't validated (`app.py:24`). A request with `data=<img src=x onerror=alert(1)>,27.7,85.3` was accepted and stored verbatim (confirmed with `test_client`).
- `src/templates/dashboard.html:142` builds `'Node ID: ' + nodeId + ...` and passes it to `bindPopup`, which Leaflet renders as HTML. The script runs in every operator's browser when they click the marker.

`textContent` at `dashboard.html:131-133` is safe. The popup is the sink.
*Fix:* validate `node_id` against `^[A-Z0-9_]{1,16}$` on the server. Build popup content with DOM nodes or `textContent`. Add a shared-secret header or token for the gateway.

**H4 — No integrity or authenticity on the LoRa link** · High · [Inferred: arduino-LoRa defaults]
Neither sketch calls `LoRa.enableCrc()` or `LoRa.setSyncWord()` (`transmitter.ino:85-93`, `receiver.ino:42-45`). The arduino-LoRa library leaves CRC off by default. The receiver therefore accepts corrupted frames and frames from any other 868 MHz LoRa device using default settings, and forwards them (`receiver.ino:56-72`). There's no message authentication or encryption, so a node can be spoofed with a $10 board.
*Fix:* turn on CRC, set a private sync word, add a sequence number and a truncated HMAC (or AES-CMAC) using a pre-shared key, and reject failures at the gateway.

**H8 — Gateway forwards raw radio bytes into a URL over plain HTTP** · High · [Static]
`receiver.ino:97` concatenates `?data=` + `data` without URL encoding. Any `&`, `#`, space or non-ASCII byte from the radio corrupts the request or injects extra parameters. Transport is plain HTTP to a hard-coded IP (`receiver.ino:27`), with no TLS.
*Fix:* validate the packet format on the gateway, URL-encode it (or POST JSON), and use HTTPS or a VPN when leaving the LAN.

**M1 — State-changing GET, always HTTP 200, no CSRF protection** · Medium · [Confirmed]
`/receive-data` mutates state on `GET` (`app.py:16`). Browsers, prefetchers or an `<img src>` on any web page an operator visits can trigger it (CSRF-style injection). Errors return HTTP 200 (`app.py:31,33`), so clients can't tell success from failure by status code.
*Fix:* use `POST` with a token, and return 400 or 422 on errors.

**M2 — No input validation or bounds; unbounded memory** · Medium · [Confirmed]
- `app.py:24-28` accepts `nan`, `inf`, and out-of-range latitudes and longitudes. See H1 for the consequence.
- Every distinct `node_id` adds a permanent dict entry (`app.py:25`), so a scripted client can grow memory without limit.
- There's no rate limiting on any route.

**M3 — Flask development server exposed on all interfaces** · Medium · [Static]
`app.run(host='0.0.0.0', port=5001)` (`app.py:40`) runs Werkzeug's dev server, which isn't meant for production. Debug mode is off, which is correct.
*Fix:* use waitress or gunicorn behind a reverse proxy, and bind to localhost unless the gateway needs LAN access.

**M4 — No security headers** · Medium · [Confirmed]
There's no CSP, `X-Content-Type-Options`, `X-Frame-Options` or `Referrer-Policy`. A CSP would have contained C3.

**M5 — Third-party scripts without pinning or SRI** · Medium · [Static]
- `dashboard.html:8,81` load `https://unpkg.com/leaflet/dist/...` with no version and no `integrity`, so a new major Leaflet release or a CDN compromise changes production code.
- `index.html:8` uses the Tailwind Play CDN (`cdn.tailwindcss.com`), which compiles CSS in the browser at runtime and is documented as not for production use.

### 3.2 Correctness, logic & runtime bugs

**H1 — One request can freeze the dashboard for everyone (NaN/Infinity poisoning)** · High · [Confirmed]
`float("nan")` and `float("inf")` parse successfully (`app.py:26-27`). `jsonify` then emits `{"N":{"lat":NaN,"lon":Infinity}}` (reproduced). That isn't valid JSON. `response.json()` at `dashboard.html:148` throws, the `.catch` at `dashboard.html:156` only logs, and **every later poll fails**. No node updates until the server restarts.
*Fix:* reject non-finite and out-of-range values (`math.isfinite`, plus range checks).

**H2 — The map never shows the tracked animals** · High · [Static]
The map is created at `center: [0, 0], zoom: 13` (`dashboard.html:84-88`), which is the open ocean, and nothing ever calls `setView`, `panTo` or `fitBounds`. Operators see a blank sea until they navigate to Nepal by hand.
*Fix:* call `fitBounds` over all markers when the first marker is created, and offer a "follow" toggle.

**H3 — The dashboard appends duplicates every second and leaks handlers** · High · [Static]
`fetchData` runs every second (`dashboard.html:197`) and calls `updateMap` for **every node, even when its position hasn't changed** (`:150-153`). Each call:
- pushes another point onto the polyline (`:127-129`). The first call also adds the creation point twice (`:122` then `:128`).
- pushes a row onto `nodeDataList` (`:135-139`), so an exported CSV holds one duplicate row per node per second.
- registers **another** `click` handler on the marker (`:141-143`). After an hour a click runs about 3,600 handlers, each re-binding and opening the popup.

Memory and CPU use grow linearly until the tab slows down.
*Fix:* keep the last-seen `lat`/`lon` (or a server timestamp) per node and skip updates that haven't changed. Bind the popup once, when the marker is created, and call `setPopupContent` afterwards.

**H5 — The collar firmware doesn't compile as checked in** · High · [Inferred: Arduino sketch rules]
`Transmitter/` contains both `transmitter.ino` and `collar.ino`. The Arduino build concatenates every `.ino` file in a sketch folder, so it sees two definitions each of `display`, `gps`, `NODE_ID`, `innerGeofence`, `isInsidePolygon`, `setup` and `loop`, and fails with redefinition errors. Folder and file names also don't match (`Transmitter` vs `transmitter`, `Hardware Test` vs `gps_test`), which makes the IDE offer to move the files.
*Fix:* use one folder per sketch (`firmware/collar/collar.ino`, ...), with the geofence coordinates in a config header.

**M15 — Documentation claimed features that don't exist** · Medium · [Static]
The previous README described a Raspberry Pi display, haptic feedback, a mesh network, cloud sync, 433 MHz operation and 50 km range. None of these exist in the code. This audit rewrote the README to separate implemented from planned features.

**L2 — Zero coordinates dropped** · Low · [Static]
`if (details.lat && details.lon)` (`dashboard.html:151`) treats `0` as missing.

**L5 — `app.js` assumes landing-page elements exist** · Low · [Static]
`app.js:2-5` and `:43` dereference `#hamburger` and `#learnMoreButton` without null checks. Including the script on any other page throws.

**L6 — "Clear Path" is cosmetic; Home and Settings do nothing** · Low · [Static]
- `dashboard.html:179-187` clears only client state. The next poll (1 s later) redraws every node from the server.
- `menuHome` (`:34`) and `menuSettings` (`:47`) are `href="#"` with no handler.

**L10 — Response echoes raw strings** · Low · [Confirmed]
`app.py:29` returns the unparsed `lat`/`lon` strings (for example `"nan"`), not the stored floats.

### 3.3 Architecture & system design

- **No persistence layer** (`app.py:6`). A process restart erases all positions. Multiple Gunicorn workers would each hold different state. This blocks any history, replay or analytics feature.
- **Polling instead of push.** A 1 s HTTP poll per open dashboard. Acceptable at this scale; Server-Sent Events would remove the duplicate-detection problem behind H3.
- **Copy-paste firmware.** `collar.ino` equals `transmitter.ino` except for lines 42-45 and 50-53 (the polygon coordinates). The geofence math, pin map and radio setup are copied across three sketches (M8 shows them already drifting).
- **Undocumented wire contract.** `"ID,lat,lon"` ASCII is implied by `transmitter.ino:137` and `app.py:23-24`. It has no version, timestamp, sequence number, battery level, RSSI or zone state. The server can't show whether a collar is alarming, even though the collar knows.
- **Edge-first design (good).** The geofence decision runs on the collar, so the stimulus works without the gateway. Keep that property.

### 3.4 Database, schema & data integrity

There is no database, schema or migration in the repository (none was found in the tree or by the graph).

| Issue | Evidence | Severity |
|---|---|---|
| Only the latest point per node is kept, so there's no track history server-side | `app.py:25-28` | Medium (part of M2) |
| No timestamps anywhere: no fix time from GPS, no receive time on the server. You can't tell a stale or offline collar from a stationary one | `transmitter.ino:137`, `app.py:25` | Medium (M12) |
| CSV export comes from in-browser memory, so it's lost on reload and duplicated by H3 | `dashboard.html:159-177` | Covered by H3 |
| CSV formula injection: a `node_id` starting with `=`, `+`, `-` or `@` is written unescaped and runs as a formula in Excel | `dashboard.html:167` | Low (requires C3; fixed by the same validation) |
| Lat and lon are echoed back as raw strings | `app.py:29` | Low (L10) |

*Recommendation:* SQLite with a `positions(node_id, lat, lon, fix_time, recv_time, rssi, zone)` table, an index on `(node_id, recv_time)`, and validation before insert.

### 3.5 Core domain: geofence, GPS & LoRa pipeline

**C2 — The inner geofence isn't contained in the outer geofence** · Critical · [Confirmed by simulation]
The alarm logic (`transmitter.ino:145-169`) assumes inner ⊂ outer. A Python port of `isInsidePolygon` run on the committed coordinates shows:

| Sketch | Inner vertices inside outer | Inner-zone sample points outside outer |
|---|---|---|
| `transmitter.ino:41-54` | 2 of 4 (vertices 1 and 2 fall outside) | 394 / 8,891 (≈4.4 %) |
| `collar.ino:41-54` | 2 of 4 | 881 / 9,926 (≈8.9 %) |

In those regions the animal is in the "safe" inner zone, yet `!insideOuter` is true, so **both buzzers fire**: the maximum stimulus in the place it should be zero. For an animal-welfare device this is the most serious defect.
*Fix:* generate the outer polygon as a buffered offset of the inner one, and add a unit test asserting inner ⊂ outer. Decide zone state with explicit priority: inside inner → OK; inside outer only → warn; outside outer → alarm.

**H6 — Zone margin below GPS accuracy; no fix-quality gating or hysteresis** · High · [Static + computed]
- The distance between corresponding inner and outer vertices is about 6.7–9.7 m in `transmitter.ino` and 12.5–31.7 m in `collar.ino`. Consumer GPS modules typically show several metres of jitter, so an animal standing still near a boundary flips between zones.
- The buzzers toggle on every NMEA update (`transmitter.ino:142-169`). There's no debounce, dwell time or hysteresis.
- `gps.location.isUpdated()` (`:117`) is the only check. There's no `isValid()`, `location.age()`, `hdop` or `satellites` check, so a poor fix still drives the stimulus.

*Fix:* require valid fixes with HDOP below a threshold and at least N satellites. Use a dwell time, such as 3 consecutive fixes, before raising an alarm, and a release margin before clearing it. Use zone widths of at least 20–30 m.

**H7 — Continuous transmit and no power management** · High · [Static]
Every GPS update (about 1 Hz) sends a LoRa packet (`transmitter.ino:137-140`). There's no transmit interval, sleep mode or GPS power control, so the README's "battery life" claim doesn't hold for this firmware. In EU-style 868 MHz sub-bands, a 1 % duty-cycle limit applies. A roughly 20-byte packet at the library default SF7/125 kHz takes about 50 ms on air, so 1 Hz is around 5 % duty. Check the applicable Nepal limits in `Research_Papers/Radio-Frequency-Policy-2080-English.pdf`.
*Fix:* transmit every N seconds, or on a zone change or significant movement. Use deep sleep between fixes, and set SF, bandwidth and TX power explicitly.

**M8 — GPS UART pins disagree between sketches** · Medium · [Static]
`gps_test.ino:25-26` uses RX 17 / TX 33. `transmitter.ino:25-26` and `collar.ino` use RX 33 / TX 17. At most one is right for the wiring.

**M9 — SoftwareSerial on ESP32; blocking LoRa TX inside the NMEA read loop** · Medium · [Inferred]
- The ESP32 has spare hardware UARTs (`HardwareSerial(2)`). SoftwareSerial (`transmitter.ino:7,34`) needs the EspSoftwareSerial library and is less reliable.
- `LoRa.endPacket()` blocks for the whole transmission (`:140`) while it sits *inside* the `while (gpsSerial.available())` loop (`:114`). Incoming NMEA bytes can overflow the software buffer, causing dropped or garbled sentences.

**M10 — Duplicate node IDs across firmware** · Medium · [Static]
`NODE_ID = "NODE_1"` is hard-coded in `transmitter.ino:31`, `collar.ino:31` and `gps_test.ino:28`. Flashing two collars from the repo produces an ID collision, so the dashboard shows one marker jumping between two animals. The dashboard palette covers only `NODE_1`–`NODE_5` (`dashboard.html:100-106`); every other node is black.
*Fix:* derive the ID from the ESP32 eFuse MAC, or set it at build time.

**M13 — Gateway resilience** · Medium · [Static]
- `connectToWiFi()` loops forever with no timeout (`receiver.ino:84-86`). Wi-Fi is never reconnected after a drop: `sendDataToServer` only prints an error (`:108-113`).
- The HTTP GET blocks (default timeout about 5 s) while `LoRa.parsePacket()` isn't being polled, so packets that arrive during an upload are lost.
- There's no queue or retry, and RSSI and SNR are never recorded.

**L8 — OLED text overflow** · Low · [Static]
"Outside Outer Geofence!" (`transmitter.ino:151`) is 23 characters. At text size 1 (6 px per character) the 128 px display holds 21, so the text wraps or clips.

### 3.6 Frontend, UI/UX & accessibility (WCAG 2.2)

**M6 — Broken links and resources** · Medium · [Confirmed]
- `index.html:9` links `./font.css`, which resolves to `/font.css` and returns **404** (confirmed). `templates/` isn't a static folder, so the Nunito and Merriweather fonts the page asks for (`index.html:22,102`) never load.
- Clicking the logo goes to `./index.html` (`index.html:28`), which returns **404** (confirmed). The route is `/`.
- In the mobile menu, "Explore LoRa" and "DashBoard" (`index.html:49-53`) are `href="#"` with no `data-scroll-to` or URL, so they do nothing on phones.
- Eight "external link" anchors are `href="#" target="_blank"` (`index.html:323,389,419,484,512,579,608,672`). Clicking one opens the same page in a new tab.

**M7 — Smooth-scroll fights the default `#` navigation** · Medium · [Static]
`app.js:29-40` calls `scrollIntoView` but never `event.preventDefault()`. The triggers are `<a href="#">` elements (`index.html:45,59,61`), whose default action jumps to the top of the page, which can cancel or flicker the smooth scroll.

**M11 — Accessibility defects** · Medium · [Static]

| WCAG criterion | Evidence |
|---|---|
| 4.1.2 Name, Role, Value | The hamburger button has no accessible name (`index.html:32`). The sidebar toggle `☰` has no `aria-label` (`dashboard.html:56-58`). The comparison toggle has no `aria-expanded` or `aria-controls` (`index.html:216`, `app.js:43-51`). |
| 2.4.7 Focus Visible | `focus:outline-none` with no replacement focus style (`index.html:32`). |
| 1.1.1 Non-text Content | The dashboard logos have `alt=""` (`dashboard.html:28,59`). The Explore images have empty or blank alt text (`index.html:395,424,490,517,585,613,678`). The map has no text alternative or list of nodes. |
| 1.3.1 Info & Relationships / valid markup | Nested `<body>` (`index.html:20,22`). `<h1>` inside a `<button>` (`:87`) and a second `<h1>` (`:209`). `<button>` inside `<a>` (`:111-116`). Hover-styled table rows that do nothing (`:240-294`). |
| 2.1.1 Keyboard | Marker popups open only on mouse click. The animal cards have `cursor-pointer` but no action (`index.html:150-189`). |
| 1.4.10 Reflow | `#content` has a fixed `margin-left: 250px` (`style.css:89`), and the sidebar is always open on narrow screens, which squeezes the map on mobile. |

**M12 — No time, age or zone status in the UI** · Medium · [Static]
The panel shows only the *last updated* node (`dashboard.html:131-133`), with no time, no age and no zone or alarm state. When several nodes are tracked, the panel flickers between them every second.

**L3 — Unescaped `&` in text** · Low · [Confirmed by indexer]
`index.html:259` ("Range & Remote Coverage") and `:295` ("Privacy & Security"). Browsers tolerate it, but the code indexer flags those lines as partially parsed.

**L4 — Dead CSS and class typos** · Low · [Static]
`style.css:51-56,99-103,157-173` are commented-out blocks, and `#sidebarCollapse` sets `cursor` twice (`:75,82`). `bg-red-00` (`index.html:129`) isn't a valid Tailwind class, and `bg-[#16151d] bg-white` (`:152`) sets conflicting backgrounds.

**L11 — Third-party content and IP** · Low · [Static]
- The Explore images hot-link `lora-alliance.org/wp-content/...` (`index.html:326-677`), so they depend on a third-party site and use its bandwidth and artwork.
- `index.html:211-214` reproduces Semtech marketing copy word for word.
- `Research_Papers/` redistributes third-party PDFs.

Confirm licences, or link to sources instead.

### 3.7 Performance, scalability & concurrency

- **Client:** H3 causes linear growth in DOM listeners, polyline vertices and array size. That's the main performance risk.
- **Server:** each request does O(1) work. `latest_data` is shared across Werkzeug's threads. Single dict assignments are safe under the GIL, but read-modify-write extensions such as history appends will need a lock or a database. State isn't shared across processes or workers.
- **Polling:** N dashboards each poll once a second, which is fine for a demo. Add `Cache-Control: no-store` and consider SSE.
- **Firmware:** blocking radio and HTTP calls (M9, M13) are the throughput bottleneck. Expect packet loss above about 1 packet per second at the gateway.
- **Landing page:** the Tailwind Play CDN compiles CSS at runtime. Eight hot-linked images of about 400 px and `lora.png` load without `loading="lazy"`.

### 3.8 DevOps, dependencies, configuration & git hygiene

**M14 — Repository hygiene** · Medium · [Confirmed]
- `.gitignore` contains only `.DS_Store`. It doesn't cover `__pycache__/`, `.venv/`, `*.pyc`, a `secrets.h`, or the local `.claude/` and `.mcp.json` tooling.
- The packed history is **22.8 MiB**: `Research_Papers/` is 15 MB, `Problem Statement/` 6 MB and `Assets/` 3.4 MB. Two screenshots are duplicated in `Assets/` and `Problem Statement/`.
- There's no `requirements.txt` or `pyproject.toml`, and Flask is unpinned. Firmware library versions aren't recorded.
- There's no LICENSE, so reuse rights are undefined.
- History: 87 commits in three days with many merge commits. The remote branch `origin/prajjwal` is stale. Two `.DS_Store` files were committed and later deleted (`78bacc0`, `b2fe695`). The credentials in C1 remain in history.

**L7 — PWA manifest is a generator placeholder** · Low · [Confirmed]
`site.webmanifest` has `"name": "MyWebSite"` and points at `/web-app-manifest-192x192.png`, which returns **404**. The files are actually at `/static/assets/favicon/`. Its white theme also clashes with the dark UI.

**L9 — Naming** · Low · [Static]
`problemsattement.txt` is misspelt. Folder names contain spaces (`Hardware Test`, `Problem Statement`) and mismatch their sketches (H5). Image names mix cases (`Product1.webp` vs `product2.webp`).

**L1 — `while (!Serial);` in field firmware** · Low · [Static]
`transmitter.ino:70`, `receiver.ino:31`, `gps_test.ino:35`. On ESP32 this returns immediately, but on native-USB boards it would hang the collar when no PC is attached. Remove it.

### 3.9 Testing, dead code & observability

**H9 — No automated tests or CI** · High · [Confirmed]
There are no test files, no test runner config and no CI workflow. The bugs that matter most are all easy to test:
- C2: polygon containment
- H1: NaN input
- C3: `node_id` validation
- H3: duplicate suppression

*Starter suite:* `pytest` + `app.test_client()` for the routes, plus a host-side C or Python test of `isInsidePolygon` with fixed vectors.

**Dead-code inventory**

| Item | Location | Status |
|---|---|---|
| `font.css` | `src/templates/font.css` | Never served (404) |
| `collar.ino` | `Transmitter/collar.ino` | Duplicate of `transmitter.ino` that breaks the build |
| `gps_test.ino` | `Hardware Test/` | Superseded test sketch with conflicting pins |
| Commented CSS | `style.css:51-56, 99-103, 157-173` | Dead |
| Unused images | `image/lorafence.png`, `image/favicon-32x32.png` | Not referenced by the web app |
| Inert UI | Settings and Home menu items, animal cards, 8 `href="#"` external links, mobile Explore/Dashboard links | No behaviour |
| Hover and `cursor:pointer` on lat/lon spans | `style.css:221-237` | Affordance with no action |

**Observability:** the server has no logging beyond the Werkzeug access log. Errors are returned in the body only. The browser logs fetch failures to the console (`dashboard.html:156`). The firmware logs to Serial, which isn't available in the field. There are no health endpoint, metrics, RSSI/SNR or battery telemetry, and no last-seen time per node.

---

## 4. Prioritized remediation roadmap

### P0 — Before any use on animals or on a shared network (≈1 day)
1. **C1:** rotate the Wi-Fi password, move credentials to an untracked `secrets.h`, and add it to `.gitignore`.
2. **C2:** regenerate the geofence so that inner ⊂ outer with a buffer of at least 20 m, and add a containment unit test.
3. **C3 + M2 + H1:** validate `node_id` (regex) and lat/lon (finite, in range) in `app.py`. Return 400 on bad input. Remove the HTML sink at `dashboard.html:142`.
4. **H5:** split the firmware into one folder per sketch so the collar builds from a clean checkout.

### P1 — Make it correct and dependable (≈2–3 days)
5. **H3 + H2:** skip unchanged positions, bind popups once, and `fitBounds` on the first data.
6. **H6:** add fix-quality gating (valid, age, HDOP, satellites), a dwell-time debounce and hysteresis for the buzzers.
7. **H4 + H8:** enable LoRa CRC, set a private sync word and add sequence + HMAC. URL-encode or POST JSON from the gateway, with a shared-secret header.
8. **M13:** add Wi-Fi reconnect with backoff and non-blocking upload with a small queue on the gateway.
9. **H9:** add `requirements.txt`, a `pytest` suite (routes, validation, polygon) and a GitHub Actions workflow.
10. **M1 / M3:** switch ingest to `POST`, and run under waitress or gunicorn.

### P2 — Make it maintainable and deployable (≈1 week)
11. Add SQLite persistence with timestamps, a history endpoint and server-side CSV export (§3.4, M12).
12. Extend the wire format with version, sequence, fix time, battery, zone state and RSSI. Show last-seen time and alarm state on the dashboard.
13. **H7:** add a transmit interval and deep sleep. Verify duty cycle and frequency against Nepal's RF policy.
14. **M10:** derive node IDs from the MAC, and generate the colour palette for any number of nodes.
15. **M8 / M9:** settle the GPS pinout on hardware, and switch to `HardwareSerial(2)`.
16. **M4 / M5:** pin Leaflet with SRI, replace the Tailwind Play CDN with a built stylesheet, and add CSP and security headers.
17. **M14:** move PDFs and screenshots out of git (or into LFS), dedupe them, and add a LICENSE and a full `.gitignore`.

### P3 — Polish (as time allows)
18. **M6 / M7 / M11 / L3 / L4:** fix the 404 font and logo links, the mobile nav and `href="#"` anchors, `preventDefault`, ARIA labels, focus styles, valid HTML, alt text and the responsive sidebar.
19. **L6:** make "Clear Path" server-aware, and implement or remove Settings and Home.
20. **L7:** replace the manifest placeholder name and paths.
21. **L1 / L2 / L5 / L8 / L9 / L10 / L11:** small firmware tidy-ups, naming, response typing, and image and content licensing.

---

*Generated from a line-by-line read of the source at commit `5b1fc7e`. Line numbers refer to that commit. Server findings marked [Confirmed] were reproduced with Flask 3.1.3; the geofence results were reproduced with a Python port of `isInsidePolygon`.*

---

## Appendix A — Remediation status

**Status as of:** 2026-12-04, branch `feat/v2-platform` (v2 rebuild: FastAPI + React/TypeScript + shared firmware library).
**Legend:** ✅ Fixed (with a test where one is possible) · 🟡 Mitigated or partly fixed · ⬜ Open · 🔧 Needs hardware verification

### Critical and High

| ID | Status | What changed | Evidence |
|---|---|---|---|
| C1 | 🟡 | The legacy gateway sketch is gone from the tree. Wi-Fi, server and keys now live in an untracked `firmware/*/secrets.h`; server secrets live in `.env`. `.gitignore` covers both. **Still open:** the credentials remain in git history (commit `6531589`). The owner must **rotate that Wi-Fi password** and decide whether to rewrite history. | `tests/regression/test_repo_hygiene.py::test_no_secrets_in_tree`, `test_c1_secret_files_are_gitignored`, `test_legacy_prototype_retired` |
| C2 | ✅ | `Fence.from_rings` rejects an outer ring that doesn't contain the inner ring with at least 15 m (configurable) clearance. The legacy demo fences were migrated with re-derived outer rings. | `test_audit_findings.py` (C2 reject, legacy-broken, seed-fixed), `tests/unit/test_geo.py` |
| C3 | ✅ | Ingest requires a gateway API key **and** a per-collar HMAC tag. Node UIDs are pattern-validated. The dashboard renders all API text as React text (no `innerHTML`/`bindPopup(string)`), and nginx and the API set a strict CSP. | `test_audit_findings.py` (C3), `frontend/src/test/NodePopup.test.tsx` |
| H1 | ✅ | Every coordinate and metric is a bounded, finite number at the schema and frame-parser level, so NaN/Infinity can't reach storage or JSON. | `test_audit_findings.py` (H1) |
| H2 | ✅ | The map fits the bounds of the fleet and fences (`computeBounds`), with a sane default centre. | `frontend/src/test/geo.test.ts` |
| H3 | ✅ | Polling was replaced with a WebSocket push. The client dedupes by frame sequence number and caps tracks at 2,000 points; the server ignores duplicate sequence numbers; CSV export comes from the server's history. | `frontend/src/test/telemetry.test.ts`, `test_audit_findings.py` (H3) |
| H4 | ✅ 🔧 | Signed LF1 frames (HMAC-SHA256, 64-bit tag) with a monotonic sequence number for replay protection. LoRa CRC, a private sync word and SF9 on both radios. | `test_audit_findings.py` (H4 tamper/replay), `tests/unit/test_protocol.py`, `firmware/common/test/parity_test.cpp` (CI) |
| H5 | ✅ 🔧 | One sketch per folder (`firmware/collar`, `gateway`, `gps_test`), with shared code in the `firmware/common` library. The sketches have **not been compiled** with an ESP32 toolchain yet. | `test_repo_hygiene.py::test_h5_firmware_layout` |
| H6 | ✅ 🔧 | Minimum 15 m zone margin, a fix-quality gate (HDOP ≤ 2.5, ≥ 5 sats, age ≤ 30 s), a 3-fix dwell and 5 m release hysteresis. The rules are identical on the collar and the server, and the server flags disagreements as ZONE_MISMATCH. Thresholds still need field tuning. | `tests/unit/test_engine.py`, `test_audit_findings.py` (H6 jitter / bad HDOP), `test_firmware_engine_defaults_match_server` |
| H7 | 🟡 🔧 | The collar now transmits every 15 s, or immediately on a zone change, with a minimum 3 s gap (it used to transmit continuously). There's no deep-sleep or battery-optimized duty cycle yet. Battery voltage is reported. | `test_repo_hygiene.py::test_h7_firmware_tx_interval_configured` |
| H8 | ✅ 🔧 | The gateway sends a JSON `POST` over HTTPS (root CA configured in `secrets.h`) with an `X-Gateway-Key` header. Nothing goes into a URL. | `test_repo_hygiene.py::test_gateway_posts_json_not_query_string`, `test_audit_findings.py` (H8) |
| H9 | ✅ | 166 backend tests (unit, integration, regression) at 95% coverage, 17 frontend tests, a 25-check live smoke test, and CI covering lint, tests, Postgres migrations, smoke, frontend build, firmware parity and the Docker builds. | `.github/workflows/ci.yml` |

### Medium and Low

| ID | Status | Notes |
|---|---|---|
| M1 | ✅ | Ingest is `POST` with 202/4xx codes. The API authenticates with a bearer header, and the refresh cookie is httpOnly with a narrow path. |
| M2 | ✅ | Pydantic bounds on every input, persistent storage, and rate limits on login and ingest. |
| M3 | ✅ | uvicorn in a non-root container. The API isn't published; only nginx is. |
| M4 | ✅ | CSP, `X-Frame-Options`, `nosniff` and `Referrer-Policy` from both nginx and the API (`test_health_and_headers`). |
| M5 | ✅ | No CDN scripts. Dependencies are bundled from a lockfile (`npm ci`). |
| M6, M7, L3, L4, L5, L6 | ✅ | The v1 pages, `app.js`, `style.css` and `font.css` were replaced by the React app. |
| M8 | 🟡 🔧 | A single GPS pin definition in `firmware/collar/config.h` (RX 33 / TX 17). Confirm on hardware. |
| M9 | 🟡 | LoRa TX no longer runs inside the NMEA read loop. GPS still uses `SoftwareSerial`; moving to `HardwareSerial(2)` is open. |
| M10 | ✅ | Collars are registered on the server with unique UIDs and per-collar keys, and marker colours come from the zone. |
| M11 | 🟡 | Form labels, focus styles, alt text and semantic landmarks were added. No formal WCAG 2.2 tool audit yet. |
| M12 | ✅ | Zone, last-seen, HDOP, satellites and battery are shown per collar. The server raises OFFLINE alerts. |
| M13 | ✅ 🔧 | The gateway reconnects to Wi-Fi every 10 s, keeps a 32-frame ring queue (oldest dropped first) and retries uploads with backoff. |
| M14 | 🟡 | Full `.gitignore`, `.gitattributes` and `.editorconfig`. Media and PDFs moved to `docs/` and duplicate screenshots removed. **Open:** the PDFs are still in git (consider LFS or links), and there's no LICENSE. |
| M15 | ✅ | README rewritten. Unbuilt features are listed as out of scope. |
| L1 | ✅ | No `while (!Serial)` in the firmware. |
| L2 | ✅ | A latitude or longitude of 0 is a valid coordinate in the new parser and schemas. |
| L7 | ✅ | `site.webmanifest` has the real name and icon paths. |
| L8 | ⬜ 🔧 | OLED layout was rewritten but not checked on a real display. |
| L9 | ✅ | Consistent naming (`node_uid`, `LF_*` firmware config). |
| L10 | ✅ | Responses use typed models and validation errors don't echo input (`test_validation_errors_do_not_echo_input`). |
| L11 | ⬜ | Licensing of the third-party images and PDFs is unresolved. |

### Still needs the owner

1. **Rotate the Wi-Fi password** exposed in history (C1), and decide whether to rewrite history (`git filter-repo`) and force-push.
2. **Bench-test the firmware:** compile with `arduino-cli`, flash, confirm the GPS pins (M8), the OLED (L8), range and duty-cycle compliance, then tune the H6 thresholds in the field.
3. Add power management (H7), switch GPS to `HardwareSerial` (M9), and choose a LICENSE and an asset-licensing approach (M14, L11).
