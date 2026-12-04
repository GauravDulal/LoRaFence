"""Repository-level regression checks for AUDIT C1, H5, H7 and firmware/backend parity."""

import re
import subprocess

import pytest

from scripts.gen_test_vectors import render_c_header
from tests.conftest import REPO, VECTORS

FIRMWARE = REPO / "firmware"
SKIP_DIRS = {".git", "node_modules", ".venv", "dist", "__pycache__", ".pytest_cache", ".ruff_cache"}


def _tracked_files() -> list[str]:
    """Files git would ship: tracked + untracked-but-not-ignored."""
    try:
        out = subprocess.run(
            ["git", "ls-files", "--cached", "--others", "--exclude-standard"],
            cwd=REPO, capture_output=True, text=True, check=True,
        ).stdout  # fmt: skip
    except (OSError, subprocess.CalledProcessError):  # pragma: no cover - git missing
        pytest.skip("git not available")
    return [line for line in out.splitlines() if line and not (set(line.split("/")) & SKIP_DIRS)]


# --- C1: hard-coded secrets ----------------------------------------------------------------------

SECRET_PATTERNS = [
    # Arduino-style `const char* ssid = "..."` / `char password[] = "..."` (the shape of the original leak)
    re.compile(r'(?i)char\s*\*?\s*\w*(ssid|password|passwd|pass)\w*\s*(\[\d*\])?\s*=\s*"[^"]{4,}"'),
    re.compile(r"(?i)192\.168\.\d{1,3}\.\d{1,3}:5001"),  # legacy hard-coded LAN server
    re.compile(r"lfg_[A-Za-z0-9_-]{30,}"),  # a real gateway key
    re.compile(r"-----BEGIN (RSA |EC )?PRIVATE KEY-----"),
]
ALLOWED = {"backend/tests/regression/test_repo_hygiene.py"}


def test_legacy_prototype_retired():
    """The insecure v1 prototype (query-string ingest, hard-coded Wi-Fi) must not come back."""
    for legacy in ("src/app.py", "Receiver/receiver.ino", "Transmitter/transmitter.ino", "Transmitter/collar.ino"):
        assert not (REPO / legacy).exists(), legacy


def test_no_secrets_in_tree():
    hits = []
    for rel in _tracked_files():
        if rel in ALLOWED:
            continue
        path = REPO / rel
        if not path.is_file() or path.stat().st_size > 2_000_000:
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except (UnicodeDecodeError, OSError):
            continue
        hits += [f"{rel}: {p.pattern}" for p in SECRET_PATTERNS if p.search(text)]
    assert hits == []


def test_c1_secret_files_are_gitignored():
    ignore = (REPO / ".gitignore").read_text()
    for pattern in ("secrets.h", ".env", ".seed-credentials.json"):
        assert pattern in ignore, pattern
    shipped = _tracked_files()
    assert not [f for f in shipped if f.endswith("/secrets.h") or f.endswith(".env") or "seed-credentials" in f]


# --- H5: two sketches in one folder broke the build -----------------------------------------------


def test_h5_firmware_layout():
    sketches = sorted(p for p in FIRMWARE.rglob("*.ino"))
    assert sketches, "no sketches found"
    for ino in sketches:
        assert ino.stem == ino.parent.name, f"{ino} must live in a folder named {ino.stem}/"
        assert len(list(ino.parent.glob("*.ino"))) == 1, f"{ino.parent} must contain exactly one .ino"
    assert {p.parent.name for p in sketches} == {"collar", "gateway", "gps_test"}
    for sketch in ("collar", "gateway"):
        assert (FIRMWARE / sketch / "secrets.example.h").is_file()
        assert not (FIRMWARE / sketch / "secrets.h").exists() or "secrets.h" in (REPO / ".gitignore").read_text()


# --- H7: collar transmitted continuously -----------------------------------------------------------


def _define(header: str, name: str) -> str:
    m = re.search(rf"^#define\s+{name}\s+(\S+)", (FIRMWARE / header).read_text(), re.M)
    assert m, f"{name} missing from {header}"
    return m.group(1)


def test_h7_firmware_tx_interval_configured():
    assert int(_define("collar/config.h", "LF_TX_INTERVAL_S")) >= 10
    assert int(_define("collar/config.h", "LF_TX_MIN_GAP_S")) >= 1
    src = (FIRMWARE / "collar" / "collar.ino").read_text()
    assert "LF_TX_INTERVAL_S" in src and "LF_TX_MIN_GAP_S" in src and "LoRa.sleep()" in src
    # Radio hardening (H4): both ends agree on sync word and enable CRC.
    for side in ("collar", "gateway"):
        assert _define(f"{side}/config.h", "LF_LORA_SYNC_WORD") == "0x4C"
        assert "LoRa.enableCrc()" in (FIRMWARE / side / f"{side}.ino").read_text()


def test_firmware_engine_defaults_match_server(settings):
    assert float(_define("collar/config.h", "LF_ENGINE_MAX_HDOP").rstrip("f")) == settings.engine_max_hdop
    assert int(_define("collar/config.h", "LF_ENGINE_MIN_SATS")) == settings.engine_min_sats
    assert float(_define("collar/config.h", "LF_ENGINE_RELEASE_MARGIN_M")) == settings.engine_release_margin_m


def test_firmware_vectors_header_in_sync():
    """parity_test.cpp compiles against test_vectors.h; it must be generated from the same JSON."""
    assert (FIRMWARE / "common" / "test" / "test_vectors.h").read_text() == render_c_header(VECTORS)


def test_gateway_posts_json_not_query_string():
    src = (FIRMWARE / "gateway" / "gateway.ino").read_text()
    assert "/api/v1/ingest" in src and "http.POST(" in src and "X-Gateway-Key" in src
    assert "http.GET(" not in src and "receive-data" not in src
