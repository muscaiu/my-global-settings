#!/usr/bin/env python3
"""Local CORS-safe spoken overview rewriter for T3 Code (127.0.0.1:11435).

Bridges T3 Code's Electron renderer (t3code://app) to local Ollama (127.0.0.1:11434)
with unconditional CORS + Private Network Access headers so Chromium never blocks
the response, and logs every rewritten summary to ~/.t3/personal/rewriter.log.
"""

from __future__ import annotations

import collections
import datetime
import hashlib
import json
import os
import pathlib
import re
import sqlite3
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

try:  # Reviewer setting store; the rewriter keeps working if this is missing
    import t3_reviewers
except Exception as _exc:  # pragma: no cover
    t3_reviewers = None
    print(f"[rewriter] Reviewer store unavailable: {_exc}", file=sys.stderr, flush=True)

SUMMARY_DIR = pathlib.Path.home() / ".t3" / "personal" / "summaries" / "latest"
SUMMARY_MAX_AGE_S = 15 * 60
PROBE_PATH = pathlib.Path.home() / ".t3" / "personal" / "reviewer-probe.json"

HOST = "127.0.0.1"
PORT = int(os.environ.get("T3_REWRITER_PORT", "11435"))
OLLAMA_URL = os.environ.get("T3_OLLAMA_URL", "http://127.0.0.1:11434/api/generate")
OLLAMA_MODEL = os.environ.get("T3_REWRITER_MODEL", "gemma4:26b")
OLLAMA_TIMEOUT_S = float(os.environ.get("T3_REWRITER_TIMEOUT_S", "20"))

SPOKEN_REWRITE_SYSTEM = """Summarize this coding agent's message into a very brief, natural spoken English status update for a busy developer.

Strict rules:
- Maximum 2 short sentences (3 ONLY if there is an important caveat, suggestion, or action needed from the user).
- State ONLY: (1) the high-level goal/outcome of what was done, (2) whether checks/push succeeded or failed, and (3) any suggestion or action that needs the user's attention.
- DO NOT list sub-items, bullet points, individual UI labels (like eyebrow, intro, card body, placeholder, headings), quotes, before/after text, translations, file names, line numbers, or technical details. Summarize the whole change at one level higher.
- If the message answers a question or explains something, say the answer itself. Never say something was changed, built or sent unless the message says it was. Offers ("I can...") are not done yet.
- Strictly English only—never quote, pronounce, or translate non-English text.
- If nothing needs the user's attention, do NOT say "ready for review", "let me know", or ask a question.
- Never start with "Sure", "Okay", "Alright", or "Here's". Output ONLY the spoken sentences.

Example 1 input:
Updated /signup and /login copy in ro and en to stay generic across all clinic types: Eyebrow "X" / "Y" (replaced "Z"), Intro "...", Card body "...", Placeholder "...", Step 3 heading "...". All app tests (61/61), lint, and typecheck passed; pushed to PR #17.
Example 1 output:
I updated the signup and login copy so it stays generic across all clinic types. All 61 tests, lint, and typecheck passed, and the changes are pushed to PR 17.

Example 2 input:
Migrated the Stripe webhook handler and updated 4 unit tests. All 38 tests pass. I recommend rotating the staging webhook secret before merging. Ready for you to approve merging PR #42?
Example 2 output:
I migrated the Stripe webhook handler and all 38 tests pass. I recommend rotating the staging webhook secret before merging, and PR 42 is ready for your approval.

Example 3 input:
Yes, a little. The nightly backup is free, but the hourly one uses about 2 GB of paid storage a month. I'd keep both. If you'd rather save, I can turn the hourly one off.
Example 3 output:
Yes, a little: the nightly backup is free, but the hourly one uses about 2 gigabytes of paid storage a month. I'd keep both, but I can turn the hourly one off if you want."""

CACHE: collections.OrderedDict[str, str] = collections.OrderedDict()
CACHE_MAX = 40


def clean_for_speech(raw: str) -> str:
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", str(raw or ""))
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"(?:^|\n)\s*Local changes:[^\n]*", "", text, flags=re.I)
    text = re.sub(r"\(\s*replaced\b[^)\n]*\)", "", text, flags=re.I)
    text = re.sub(r'"[^"\n]*[^\x00-\x7F][^"\n]*"\s*/\s*("[^"\n]+")', r"\1", text)
    text = re.sub(r'"[^"\n]*[^\x00-\x7F][^"\n]*"', "", text)
    text = re.sub(r"https?://(?:www\.)?([a-z0-9.-]+)(?:/[^\s)\]]*)?", r"\1", text, flags=re.I)
    text = re.sub(r"\b(?:127\.0\.0\.1|localhost):\d+\b", "localhost", text, flags=re.I)
    text = (
        text.replace("⌘", "Command ")
        .replace("⌥", "Option ")
        .replace("⇧", "Shift ")
    )
    text = re.sub(r"\bCmd\+", "Command ", text, flags=re.I)
    text = re.sub(r"\bShift\+", "Shift ", text, flags=re.I)
    text = re.sub(r"\bOpt(?:ion)?\+", "Option ", text, flags=re.I)
    text = re.sub(r"\b\d+\.\d+\.\d+-nightly\.\d+\.(\d+)\b", r"nightly \1", text, flags=re.I)
    text = re.sub(r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b", "", text, flags=re.I)
    text = re.sub(r"\b(?:commit\s+)?(?=[0-9a-f]*[a-f])(?=[0-9a-f]*\d)[0-9a-f]{7,40}\b", "", text, flags=re.I)
    # Strip multi-segment file paths; turn single-word routes like /signup into signup
    text = re.sub(
        r"(?:^|(?<=[\s(\[\"'`]))(?:~/|\.{1,2}/|/[A-Za-z0-9._-]+/)[A-Za-z0-9._/@-]+(?::\d+(?:-\d+)?)?",
        "",
        text,
    )
    text = re.sub(r"(?:^|(?<=[\s(\[\"'`]))/([a-z][a-z0-9_-]{1,24})\b", r"\1", text, flags=re.I)
    text = re.sub(r"\b(?:[A-Za-z0-9._-]+/){2,}[A-Za-z0-9._-]+(?::\d+(?:-\d+)?)?", "", text)
    text = re.sub(r"\b[A-Za-z0-9._-]+/[A-Za-z0-9._-]+\.[a-z0-9]{1,6}(?::\d+(?:-\d+)?)?\b", "", text, flags=re.I)
    text = re.sub(
        r"\b[A-Za-z0-9._-]+\.(?:js|ts|tsx|jsx|mjs|cjs|py|sh|zsh|md|json|plist|yml|yaml|toml|css|html|gguf|log|txt|swift|m)\b(?:\s*[·:,]\s*(?:lines?\s*)?L?\d+(?:\s*(?:[-–—]|to|through)\s*L?\d+)?)?",
        "",
        text,
        flags=re.I,
    )
    text = re.sub(
        r"(?:^|\s)[·•,]?\s*(?:lines?\s+\d+(?:\s*(?:[-–—]|to|through)\s*\d+)?|L\d+(?:[-–—]L?\d+)?)\b",
        " ",
        text,
        flags=re.I,
    )
    text = re.sub(r"(?:^|\s)--[a-z0-9-]+(?:=\S+)?", " ", text, flags=re.I)
    text = re.sub(r"\(\s*(?:commit|sha|id|hash|pr)?\s*[,;:\-–—]*\s*\)", "", text, flags=re.I)
    text = re.sub(r"\[\s*[,;:\-–—]*\s*\]", "", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r" *([,.;:!?])", r"\1", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text


# What the user has to do or decide is copied from the reply, not left to the model, which
# sometimes drops it. Only sentences aimed at the user count, and the last ones win.
ACTION_START_RE = re.compile(
    r"^(?:so |then |now |also |and |if [^,]{3,80}, )?(?:please|tell me|say|reply|choose|pick|tap|click|open|check|"
    r"test|try|refresh|confirm|approve|send me|let me know|sign in|log in|restart|install|"
    r"(?:don['’]t|do not) (?:click|open|tap|delete|close|reply|send|restart))\b", re.I)
ACTION_ANY_RE = re.compile(
    r"\b(?:please|you(?:['’]ll| will)? (?:need|have) to|i need you to|needs? your|waiting (?:for|on) you|"
    r"your (?:ok|okay|go|approval|answer|decision|choice))\b", re.I)
NO_ACTION_RE = re.compile(r"\b(?:don['’]t|do not|won['’]t|no longer|nothing|no) (?:\w+ ){0,2}(?:need|have)\b|\bnothing (?:needs|else)\b", re.I)
ACTION_MAX_CHARS = 260


def user_actions(raw: str) -> str:
    """The reply's question or request to the user, word for word (empty if there is none)."""
    text = re.sub(r"```.*?```", "", str(raw or ""), flags=re.S)
    lines = [line for line in text.split("\n") if not line.lstrip().startswith((">", "|", "#"))]
    text = clean_for_speech("\n".join(lines))
    text = re.sub(r"\*\*|__|`", "", text)
    text = re.sub(r"\s*(?:→|->)\s*", ", then ", text)
    found = []
    for line in text.split("\n"):
        line = re.sub(r"^\s*(?:[-•*]|\d+[.)])\s+", "", line).strip()
        for sentence in re.split(r"(?<=[.!?])\s+(?=[\"“'A-Z])", line):
            sentence = re.sub(r"^(?:next|action|to do|your turn)\s*:\s*", "", sentence.strip(), flags=re.I)
            if len(sentence) < 8 or len(sentence) > ACTION_MAX_CHARS or sentence.endswith(":"):
                continue
            if re.match(r"^[^.?!,:]{2,30}:\s", sentence):  # a label such as "Open chats: ..."
                sentence = sentence.split(":", 1)[1].strip()
            asks = sentence.endswith("?") or ACTION_START_RE.search(sentence) or ACTION_ANY_RE.search(sentence)
            if asks and not NO_ACTION_RE.search(sentence) and sentence not in found:
                found.append(sentence if sentence[-1] in ".!?" else sentence + ".")
    # Questions matter most; then the requests closest to the end.
    questions = [s for s in found if s.endswith("?")][-1:]
    rest = [s for s in found if s not in questions]
    picked = list(questions)
    for sentence in reversed(rest):
        if len(picked) >= 2 or sum(map(len, picked)) + len(sentence) > ACTION_MAX_CHARS:
            break
        picked.append(sentence)
    return " ".join(s for s in found if s in picked)


def rewrite_text(raw: str) -> tuple[str, bool, int]:
    t0 = time.monotonic()
    cleaned = clean_for_speech(raw)
    if not cleaned:
        return raw, False, 0

    if cleaned in CACHE:
        CACHE.move_to_end(cleaned)
        return CACHE[cleaned], True, 0

    bounded = f"{cleaned[:3200]}\n...\n{cleaned[-900:]}" if len(cleaned) > 4200 else cleaned
    actions = user_actions(raw)
    if actions:
        # Said word for word after the summary, so the model only has to give the outcome.
        bounded += (
            "\n\n(Summarize only the outcome, in 1-2 short sentences. Leave out questions and requests "
            f"to the user, they are added separately: {actions})"
        )
    req_body = json.dumps(
        {
            "model": OLLAMA_MODEL,
            "system": SPOKEN_REWRITE_SYSTEM,
            "prompt": bounded,
            "stream": False,
            "think": False,
            "keep_alive": "8h",
            "options": {
                "temperature": 0.15,
                "num_ctx": 4096,
                "num_predict": 95,
            },
        }
    ).encode("utf-8")

    req = urllib.request.Request(
        OLLAMA_URL,
        data=req_body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=OLLAMA_TIMEOUT_S) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    spoken = str(data.get("response", "")).strip()
    spoken = re.sub(r'^["“\']+|["”\']+$', "", spoken)
    spoken = re.sub(r"^(?:Sure|Okay|Alright|Here'?s[^:]*:)[,!\s]+", "", spoken, flags=re.I)
    spoken = re.sub(r"\*\*([^*]+)\*\*", r"\1", spoken)
    spoken = re.sub(r"`([^`]+)`", r"\1", spoken)
    spoken = re.sub(r"\s+", " ", spoken).strip()

    if "?" not in raw:
        spoken = re.sub(
            r"\s+(?:Is there anything else|Anything else|Let me know if you need anything|Ready for (?:your )?review)[^.?!]*[.?!]?\s*$",
            "",
            spoken,
            flags=re.I,
        ).strip()

    if spoken and not re.search(r"[.!?…]$", spoken):
        last_end = max(spoken.rfind("."), spoken.rfind("!"), spoken.rfind("?"))
        if last_end > 40:
            spoken = spoken[: last_end + 1].strip()

    if len(spoken) < 10:
        raise RuntimeError("Ollama returned empty rewrite")
    if actions:
        kept = [x for x in re.split(r"(?<=[.!?])\s+", spoken) if not x.endswith("?") and x not in actions]
        spoken = f"{' '.join(kept)} For you: {actions}".strip()

    CACHE[cleaned] = spoken
    while len(CACHE) > CACHE_MAX:
        CACHE.popitem(last=False)

    ms = int((time.monotonic() - t0) * 1000)
    return spoken, False, ms


def warm_ollama() -> None:
    try:
        req = urllib.request.Request(
            OLLAMA_URL,
            data=json.dumps(
                {
                    "model": OLLAMA_MODEL,
                    "prompt": "",
                    "keep_alive": "8h",
                    "options": {"num_ctx": 4096},
                }
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=20):
            pass
        print(f"[rewriter] Warmed {OLLAMA_MODEL}", flush=True)
    except Exception as exc:
        print(f"[rewriter] Warmup skipped: {exc}", flush=True)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:
        return

    def _send_cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Max-Age", "86400")

    def _send_json(self, status: int, obj: dict) -> None:
        body = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self._send_cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self._send_cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def _origin_ok(self) -> bool:
        # Writes only from T3 itself (the desktop app sends no Origin; t3code://app or the
        # loopback web UI) or local tools. Websites, and sandboxed frames ("null"), are refused.
        if "Origin" not in self.headers:
            return True
        origin = (self.headers.get("Origin") or "").strip()
        if origin.startswith("t3code://"):
            return True
        return bool(re.match(r"^https?://(127\.0\.0\.1|localhost)(:\d+)?$", origin))

    def _read_json_body(self, limit: int = 65536) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0 or length > limit:
            raise ValueError("bad body length")
        payload = json.loads(self.rfile.read(length).decode("utf-8"))
        if not isinstance(payload, dict):
            raise ValueError("body must be an object")
        return payload

    def _reviewer_get(self) -> None:
        if t3_reviewers is None:
            self._send_json(503, {"error": "reviewer store unavailable"})
            return
        thread = (parse_qs(urlsplit(self.path).query).get("thread") or [""])[0]
        if not t3_reviewers.valid_thread_id(thread):
            self._send_json(400, {"error": "bad thread"})
            return
        result = t3_reviewers.resolve(thread, check_panel=False)
        result["own"] = t3_reviewers.own_choice(thread)
        self._send_json(200, result)

    def _summary_get(self) -> None:
        """The thread's latest `say-summary` text, if it is recent."""
        if not self._origin_ok():
            self._send_json(403, {"error": "origin not allowed"})
            return
        thread = (parse_qs(urlsplit(self.path).query).get("thread") or [""])[0]
        path = SUMMARY_DIR / f"{hashlib.sha256(thread.encode('utf-8')).hexdigest()}.txt"
        try:
            fresh = time.time() - path.stat().st_mtime <= SUMMARY_MAX_AGE_S
            text = path.read_text("utf-8").strip() if fresh else ""
        except OSError:
            text = ""
        self._send_json(200, {"spoken": text})

    def _reviewer_post(self) -> None:
        if t3_reviewers is None:
            self._send_json(503, {"error": "reviewer store unavailable"})
            return
        if not self._origin_ok():
            self._send_json(403, {"error": "origin not allowed"})
            return
        try:
            payload = self._read_json_body(4096)
            thread, choice = payload.get("thread"), payload.get("choice")
            t3_reviewers.save(thread, choice)
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})
            return
        print(f"[reviewer] {thread} -> {choice}", flush=True)
        result = t3_reviewers.resolve(thread, check_panel=False)
        result["own"] = t3_reviewers.own_choice(thread)
        self._send_json(200, result)

    def _reviewer_probe(self) -> None:
        if not self._origin_ok():
            self._send_json(403, {"error": "origin not allowed"})
            return
        try:
            payload = self._read_json_body(65536)
            payload["receivedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
            payload["origin"] = self.headers.get("Origin")
            tmp = PROBE_PATH.with_suffix(".tmp")
            tmp.write_text(json.dumps(payload, indent=2), "utf-8")
            os.replace(tmp, PROBE_PATH)
            if payload.get("found") is True and t3_reviewers is not None:
                t3_reviewers.mark_panel_seen()
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})
            return
        self._send_json(200, {"ok": True})

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send_json(200, {"ok": True, "model": OLLAMA_MODEL, "reviewer": t3_reviewers is not None})
            return
        if urlsplit(self.path).path == "/reviewer":
            self._reviewer_get()
            return
        if urlsplit(self.path).path == "/summary":
            self._summary_get()
            return
        self._send_json(404, {"error": "not found"})

    def do_POST(self) -> None:
        if self.path == "/reviewer":
            self._reviewer_post()
            return
        if self.path == "/reviewer/probe":
            self._reviewer_probe()
            return
        if self.path == "/warm":
            warm_ollama()
            self._send_json(200, {"ok": True})
            return
        if self.path != "/rewrite":
            self._send_json(404, {"error": "not found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw_bytes = self.rfile.read(length) if length > 0 else b"{}"
            payload = json.loads(raw_bytes.decode("utf-8"))
            text = payload.get("text", "")
            if not isinstance(text, str) or not text.strip():
                self._send_json(400, {"error": "missing text"})
                return
            spoken, cached, ms = rewrite_text(text)
            tag = "cache" if cached else f"{ms}ms"
            print(
                f"[rewriter] {tag} | {len(text)}->{len(spoken)} | {spoken}",
                flush=True,
            )
            self._send_json(200, {"spoken": spoken, "cached": cached, "ms": ms, "model": OLLAMA_MODEL})
        except Exception as exc:
            print(f"[rewriter] ERROR: {exc}", file=sys.stderr, flush=True)
            self._send_json(502, {"error": str(exc)})


# --- Spoken summaries for the T3 iPhone app -------------------------------------------------
# Agents end a reply with ![Spoken summary](~/.t3/personal/summaries/<name>.m4a), a file that does
# not exist yet. This thread finds finished replies with such a link in T3's database (read-only),
# has Ollama write the summary and say-summary make the audio, so it costs no AI plan usage.
# The phone fetches the file only when it is tapped.
STATE_DB = pathlib.Path(os.environ.get("T3_STATE_DB", str(pathlib.Path.home() / ".t3/userdata/statev2.sqlite")))
SUMMARIES = pathlib.Path.home() / ".t3" / "personal" / "summaries"
SAY_SUMMARY = pathlib.Path(__file__).resolve().parent / "say-summary"
LINK_RE = re.compile(r"!\[Spoken summary\]\(" + re.escape(str(SUMMARIES)) + r"/([a-z0-9][a-z0-9-]{2,80})\.m4a\)")
MADE_BY_COMMAND_RE = re.compile(r"^summary-\d{8}-\d{6}-\d+$")
WATCH_EVERY_S = 2
WATCH_MAX_AGE_S = 60 * 60


def pending_summaries() -> list[tuple[str, pathlib.Path, str]]:
    con = sqlite3.connect(f"file:{STATE_DB}?mode=ro", uri=True, timeout=2)
    try:
        rows = con.execute(
            "select message_id, updated_at, json_extract(payload_json, '$.text')"
            " from orchestration_v2_projection_messages"
            " where rowid > (select max(rowid) from orchestration_v2_projection_messages) - 300"
            " and role = 'assistant' and streaming = 0 and payload_json like '%[Spoken summary](%'"
        ).fetchall()
    finally:
        con.close()
    found = []
    for message_id, updated_at, text in rows:
        links = LINK_RE.findall(text or "")
        if not links or MADE_BY_COMMAND_RE.match(links[-1]):
            continue
        done_at = datetime.datetime.fromisoformat(updated_at.replace("Z", "+00:00")).timestamp()
        out = SUMMARIES / f"{links[-1]}.m4a"
        if time.time() - done_at > WATCH_MAX_AGE_S or (out.exists() and out.stat().st_mtime >= done_at):
            continue
        found.append((message_id, out, LINK_RE.sub("", text)))
    return found


def watch_summaries() -> None:
    tries: collections.Counter[str] = collections.Counter()
    last_error = ""
    while True:
        try:
            for message_id, out, text in pending_summaries():
                if tries[message_id] >= 3:
                    continue
                tries[message_id] += 1
                t0 = time.monotonic()
                try:
                    spoken = rewrite_text(text)[0]
                except Exception as exc:
                    if tries[message_id] < 3:
                        raise
                    print(f"[summary] Ollama failed, reading the start instead: {exc}", flush=True)
                    spoken = clean_for_speech(text)
                spoken = re.sub(r"\s+", " ", spoken).strip()
                if len(spoken) > 590:
                    spoken = spoken[:590].rsplit(" ", 1)[0]
                SUMMARIES.mkdir(parents=True, exist_ok=True)
                subprocess.run(
                    [str(SAY_SUMMARY), "--out", str(out)],
                    input=spoken, text=True, check=True, capture_output=True, timeout=90,
                    env={k: v for k, v in os.environ.items() if k != "T3CODE_THREAD_ID"},
                )
                print(f"[summary] {time.monotonic() - t0:.1f}s | {out.name} | {spoken}", flush=True)
            last_error = ""
        except Exception as exc:
            if str(exc) != last_error:
                last_error = str(exc)
                print(f"[summary] ERROR: {exc}", file=sys.stderr, flush=True)
        time.sleep(WATCH_EVERY_S)


def main() -> None:
    threading.Thread(target=watch_summaries, name="summaries", daemon=True).start()
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"[rewriter] Listening on http://{HOST}:{PORT} (model={OLLAMA_MODEL})", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
