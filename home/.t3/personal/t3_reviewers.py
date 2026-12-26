#!/usr/bin/env python3
"""Per-thread reviewer choice for T3 Code (Nightly) personal mods.

Store: ~/.t3/personal/reviewers.json, written by the local service
(speech-rewriter.py) when the user picks a reviewer in the thread panel.

CLI (symlinked as ~/.local/bin/reviewer-for):
  reviewer-for [threadId] [--json]
    threadId defaults to $T3CODE_THREAD_ID. Prints one of:
      auto | off | claude-opus-5-6 | claude-sonnet-5-6 | gemini-4-neon | gpt-6.3-astra | gpt-6.1-sol
    A thread with no saved choice inherits its parent's (child tasks),
    walking up T3's lineage. Anything missing or unreadable -> auto, and so is
    every saved choice while the panel section isn't showing on the installed
    T3 version (e.g. right after an update changed the panel).
"""
from __future__ import annotations

import json
import os
import pathlib
import re
import sqlite3
import sys
import tempfile
import threading
import time

STORE_PATH = pathlib.Path(
    os.environ.get("T3_REVIEWERS_PATH", str(pathlib.Path.home() / ".t3" / "personal" / "reviewers.json"))
)
PERSONAL_DIR = pathlib.Path.home() / ".t3" / "personal"
SYNC_STATE = pathlib.Path(os.environ.get("T3_SYNC_STATE", str(PERSONAL_DIR / ".sync-state.json")))
PANEL_SEEN = pathlib.Path(os.environ.get("T3_PANEL_SEEN", str(PERSONAL_DIR / "reviewer-panel-seen.json")))
STATE_DB = pathlib.Path(
    os.environ.get("T3_STATE_DB", str(pathlib.Path.home() / ".t3" / "userdata" / "statev2.sqlite"))
)

# choice -> (T3 provider instance, model) for delegate_task
REVIEWERS: dict[str, tuple[str, str]] = {
    "claude-opus-5-6": ("claudeAgent", "claude-opus-5-6"),
    "claude-sonnet-5-6": ("claudeAgent", "claude-sonnet-5-6"),
    "gemini-4-neon": ("antigravity", "gemini-4-neon"),
    "gpt-6.3-astra": ("codex", "gpt-6.3-astra"),
    "gpt-6.1-sol": ("codex", "gpt-6.1-sol"),
}
CHOICES = ("auto", *REVIEWERS.keys(), "off")
THREAD_ID_RE = re.compile(r"^[A-Za-z0-9:._%\-]{1,400}$")
MAX_PARENT_HOPS = 8

_lock = threading.Lock()


def valid_thread_id(thread_id: object) -> bool:
    return isinstance(thread_id, str) and bool(THREAD_ID_RE.match(thread_id))


def load() -> dict:
    try:
        data = json.loads(STORE_PATH.read_text("utf-8"))
        if isinstance(data, dict) and isinstance(data.get("threads"), dict):
            return data
    except Exception:
        pass
    return {"version": 1, "threads": {}}


def own_choice(thread_id: str, data: dict | None = None) -> str | None:
    entry = (data or load())["threads"].get(thread_id)
    choice = entry.get("choice") if isinstance(entry, dict) else None
    return choice if choice in CHOICES else None


def save(thread_id: str, choice: str) -> None:
    """An explicit choice, Auto included, overrides anything inherited from a parent."""
    if not valid_thread_id(thread_id) or choice not in CHOICES:
        raise ValueError("invalid thread id or choice")
    with _lock:
        data = load()
        data["threads"][thread_id] = {
            "choice": choice,
            "updatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        STORE_PATH.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=str(STORE_PATH.parent), prefix=".reviewers.", suffix=".tmp")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, sort_keys=True)
            f.write("\n")
        os.replace(tmp, STORE_PATH)


def _t3_version() -> str | None:
    try:
        version = json.loads(SYNC_STATE.read_text("utf-8")).get("version")
        return version if isinstance(version, str) and version else None
    except Exception:
        return None


def mark_panel_seen() -> None:
    """Called by the service when the mod drew the section in the running T3."""
    version = _t3_version()
    if not version:
        return
    try:
        if json.loads(PANEL_SEEN.read_text("utf-8")).get("t3Version") == version:
            return
    except Exception:
        pass
    tmp = PANEL_SEEN.with_suffix(".tmp")
    tmp.write_text(json.dumps({"t3Version": version, "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}) + "\n", "utf-8")
    os.replace(tmp, PANEL_SEEN)


def panel_verified() -> bool:
    """True once the section has been drawn on the T3 version now installed.
    After a T3 update that broke the panel, saved choices can't be seen or
    changed, so agents use Auto until the section shows again."""
    version = _t3_version()
    if not version:
        return False
    try:
        return json.loads(PANEL_SEEN.read_text("utf-8")).get("t3Version") == version
    except Exception:
        return False


def parent_of(thread_id: str) -> str | None:
    """T3 lineage parent, read-only from T3's state DB. None on any problem."""
    try:
        con = sqlite3.connect(f"file:{STATE_DB}?mode=ro", uri=True, timeout=1)
        try:
            row = con.execute(
                "select json_extract(payload_json, '$.lineage.parentThreadId') "
                "from orchestration_v2_projection_threads where thread_id = ?",
                (thread_id,),
            ).fetchone()
        finally:
            con.close()
        parent = row[0] if row else None
        return parent if valid_thread_id(parent) and parent != thread_id else None
    except Exception:
        return None


def resolve(thread_id: str | None, check_panel: bool = True) -> dict:
    """Effective reviewer for a thread: its own choice, else nearest ancestor's, else auto."""
    result = {"thread": thread_id, "choice": "auto", "source": "default"}
    if not valid_thread_id(thread_id):
        return result
    data = load()
    current, seen = thread_id, set()
    for hop in range(MAX_PARENT_HOPS + 1):
        if current in seen:
            break
        seen.add(current)
        choice = own_choice(current, data)
        if choice:
            result.update(choice=choice, source="thread" if hop == 0 else "parent", setOn=current)
            break
        current = parent_of(current)
        if not current:
            break
    if check_panel and result["source"] != "default" and not panel_verified():
        result.update(saved=result["choice"], choice="auto", source="panel-unverified")
    if result["choice"] in REVIEWERS:
        provider, model = REVIEWERS[result["choice"]]
        result.update(provider=provider, model=model)
    return result


def main(argv: list[str]) -> int:
    args = [a for a in argv if not a.startswith("-")]
    if "-h" in argv or "--help" in argv:
        print(__doc__.strip())
        return 0
    thread_id = args[0] if args else os.environ.get("T3CODE_THREAD_ID")
    result = resolve(thread_id)
    if "--json" in argv:
        print(json.dumps(result))
    else:
        print(result["choice"])
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
