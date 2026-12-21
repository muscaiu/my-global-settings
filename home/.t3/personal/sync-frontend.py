#!/usr/bin/env python3
"""Sync T3 Code (Nightly)'s bundled web frontend into ~/.t3/personal/frontend
and inject ~/.t3/personal/mods.js without modifying the .app bundle.

Safe to run repeatedly (idempotent) and triggered automatically via launchd
whenever T3 Code (Nightly).app updates or ~/.t3/personal/mods.js is edited.
"""

from __future__ import annotations

import fcntl
import hashlib
import json
import os
import pathlib
import shutil
import struct
import sys
import time
from typing import Any

APP_PATH = pathlib.Path("/Applications/T3 Code (Nightly).app")
ASAR_PATH = APP_PATH / "Contents/Resources/app.asar"
UNPACKED_PATH = APP_PATH / "Contents/Resources/app.asar.unpacked"
CLIENT_PREFIX = "/apps/server/dist/client/"

BASE_DIR = pathlib.Path.home() / ".t3/personal"
FRONTEND_DIR = BASE_DIR / "frontend"
MODS_SOURCE = BASE_DIR / "mods.js"
STATE_FILE = BASE_DIR / ".sync-state.json"
LOCK_FILE = BASE_DIR / ".sync.lock"
ORIG_INDEX_CACHE = BASE_DIR / ".orig-index.html"

INJECT_MARKER = "<!-- t3-personal-mods -->"


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def read_asar_header(asar_path: pathlib.Path) -> tuple[dict[str, Any], int]:
    with asar_path.open("rb") as f:
        preamble = f.read(16)
        if len(preamble) < 16:
            raise RuntimeError("app.asar header truncated")
        _, header_block_size, _, json_size = struct.unpack("<4I", preamble)
        header = json.loads(f.read(json_size).decode("utf-8"))
        data_offset = 8 + header_block_size
        return header, data_offset


def walk_asar(node: dict[str, Any], prefix: str = ""):
    for name, entry in node.get("files", {}).items():
        full = f"{prefix}/{name}"
        if "files" in entry:
            yield from walk_asar(entry, full)
        else:
            yield full, entry


def read_asar_file(asar_file, data_offset: int, entry: dict[str, Any], rel_in_asar: str) -> bytes:
    if entry.get("unpacked"):
        src = UNPACKED_PATH / rel_in_asar.lstrip("/")
        return src.read_bytes()
    asar_file.seek(data_offset + int(entry["offset"]))
    return asar_file.read(int(entry["size"]))


def inject_mods_into_html(html: str, mods_hash: str) -> str:
    tag = f'{INJECT_MARKER}\n    <script type="module" src="/mods.js?v={mods_hash[:12]}"></script>'
    # Inject before T3's main module so mods.js wraps window.fetch before T3 initializes
    marker = '<script type="module" crossorigin src="/assets/'
    if marker in html:
        return html.replace(marker, f"{tag}\n    {marker}", 1)
    if "</head>" in html:
        return html.replace("</head>", f"    {tag}\n  </head>", 1)
    if "</body>" in html:
        return html.replace("</body>", f"    {tag}\n  </body>", 1)
    return f"{html}\n{tag}\n"


def atomic_write_bytes(dest: pathlib.Path, data: bytes) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(f".{dest.name}.tmp.{os.getpid()}")
    tmp.write_bytes(data)
    os.replace(tmp, dest)


def wait_for_stable_asar() -> os.stat_result | None:
    """Wait briefly if Squirrel.Mac is mid-replacement of the .app bundle."""
    for _ in range(15):
        try:
            st1 = ASAR_PATH.stat()
            if st1.st_size > 1024:
                return st1
        except FileNotFoundError:
            pass
        time.sleep(0.3)
    return None


def sync(force: bool = False) -> int:
    BASE_DIR.mkdir(parents=True, exist_ok=True)
    FRONTEND_DIR.mkdir(parents=True, exist_ok=True)

    with LOCK_FILE.open("w") as lock:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)

        st = wait_for_stable_asar()
        if st is None:
            print(f"[t3-sync] {ASAR_PATH} not found; skipping.", file=sys.stderr)
            return 1

        mods_bytes = MODS_SOURCE.read_bytes() if MODS_SOURCE.exists() else b"// Add personal T3 mods here\n"
        mods_hash = sha256_bytes(mods_bytes)

        prev: dict[str, Any] = {}
        if STATE_FILE.exists():
            try:
                prev = json.loads(STATE_FILE.read_text("utf-8"))
            except Exception:
                prev = {}

        asar_same = (
            not force
            and prev.get("asar_mtime_ns") == st.st_mtime_ns
            and prev.get("asar_size") == st.st_size
            and (FRONTEND_DIR / "index.html").exists()
            and ORIG_INDEX_CACHE.exists()
        )
        mods_same = not force and prev.get("mods_hash") == mods_hash

        if asar_same and mods_same:
            return 0

        # Fast path: only mods.js changed — skip extracting app.asar
        if asar_same and not mods_same:
            atomic_write_bytes(FRONTEND_DIR / "mods.js", mods_bytes)
            orig_html = ORIG_INDEX_CACHE.read_text("utf-8")
            patched_html = inject_mods_into_html(orig_html, mods_hash)
            atomic_write_bytes(FRONTEND_DIR / "index.html", patched_html.encode("utf-8"))
            prev["mods_hash"] = mods_hash
            prev["synced_at"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            atomic_write_bytes(STATE_FILE, json.dumps(prev, indent=2).encode("utf-8"))
            print(f"[t3-sync] Updated mods.js ({mods_hash[:8]}) for T3 {prev.get('version', 'unknown')}")
            return 0

        # Full sync: app.asar changed (or first run)
        t0 = time.monotonic()
        header, data_offset = read_asar_header(ASAR_PATH)

        version = "unknown"
        pkg_entry = header.get("files", {}).get("package.json")
        with ASAR_PATH.open("rb") as af:
            if pkg_entry and "offset" in pkg_entry:
                try:
                    pkg = json.loads(read_asar_file(af, data_offset, pkg_entry, "/package.json").decode("utf-8"))
                    version = str(pkg.get("version", "unknown"))
                except Exception:
                    pass

            expected_rel_paths: set[str] = {"index.html", "mods.js"}
            index_html_bytes: bytes | None = None
            written = 0
            reused = 0

            for full_path, entry in walk_asar(header):
                if not full_path.startswith(CLIENT_PREFIX):
                    continue
                rel = full_path[len(CLIENT_PREFIX) :]
                if not rel or "link" in entry:
                    continue

                if rel == "index.html":
                    index_html_bytes = read_asar_file(af, data_offset, entry, full_path)
                    continue

                expected_rel_paths.add(rel)
                dest = FRONTEND_DIR / rel
                expected_size = int(entry.get("size", -1))

                # Hashed Vite assets under assets/ can be safely reused if size matches
                if (
                    not force
                    and rel.startswith("assets/")
                    and expected_size >= 0
                    and dest.is_file()
                    and dest.stat().st_size == expected_size
                ):
                    reused += 1
                    continue

                dest.parent.mkdir(parents=True, exist_ok=True)
                if entry.get("unpacked"):
                    src = UNPACKED_PATH / full_path.lstrip("/")
                    shutil.copy2(src, dest)
                else:
                    data = read_asar_file(af, data_offset, entry, full_path)
                    dest.write_bytes(data)
                written += 1

        if index_html_bytes is None:
            raise RuntimeError("index.html not found inside app.asar")

        # Remove stale files from older Nightly builds
        removed = 0
        for existing in list(FRONTEND_DIR.rglob("*")):
            if existing.is_file():
                rel = existing.relative_to(FRONTEND_DIR).as_posix()
                if rel not in expected_rel_paths:
                    existing.unlink(missing_ok=True)
                    removed += 1

        # Write mods.js and cache original index.html
        atomic_write_bytes(FRONTEND_DIR / "mods.js", mods_bytes)
        atomic_write_bytes(ORIG_INDEX_CACHE, index_html_bytes)

        # Write patched index.html LAST so T3's watcher reloads only after all assets exist
        orig_html = index_html_bytes.decode("utf-8")
        patched_html = inject_mods_into_html(orig_html, mods_hash)
        atomic_write_bytes(FRONTEND_DIR / "index.html", patched_html.encode("utf-8"))

        state = {
            "version": version,
            "asar_mtime_ns": st.st_mtime_ns,
            "asar_size": st.st_size,
            "mods_hash": mods_hash,
            "synced_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        atomic_write_bytes(STATE_FILE, json.dumps(state, indent=2).encode("utf-8"))

        elapsed = time.monotonic() - t0
        print(
            f"[t3-sync] Synced T3 {version} in {elapsed:.2f}s "
            f"(written={written}, reused={reused}, removed={removed}, mods={mods_hash[:8]})"
        )
        return 0


if __name__ == "__main__":
    force_flag = "--force" in sys.argv[1:]
    sys.exit(sync(force=force_flag))
