#!/usr/bin/env python3
"""Repeated friction in the user's own T3 messages. Read-only. Usage: patterns.py [days] [--show NAME]"""
import json, re, sqlite3, sys
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path

show = sys.argv[sys.argv.index("--show") + 1] if "--show" in sys.argv else None
days = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 7
now = datetime.now(timezone.utc); iso = lambda d: (now - timedelta(days=d)).strftime("%Y-%m-%dT%H:%M:%S")
PATTERNS = {
    "shipping": r"\b(release|deploy|merge|push|ship)\b",
    "access": r"\b(tokens?|keys?|passwords?|access|manually|credentials)\b",
    "testing": r"\b(test|preview|simulator|emulator)\b|where (do|can) i|dev server|localhost",
    "correction": r"still (not|dont|don't|doesn|the same)|doesn.?t work|not working|\bwrong\b|i (said|asked)|messed up",
    "status": r"is it (done|live|ready)|in progress|what.?s (left|next|happening)|how do we stand|any update",
    "frustration": r"fuck|fking|damn|exhaust|exaust|annoying",
    "cleanup": r"clean ?up|worktree|remove the|delete the old",
}
db = sqlite3.connect((Path.home() / ".t3/userdata/statev2.sqlite").as_uri() + "?mode=ro", uri=True, timeout=10)
rows = []
for ts, title, project, text in db.execute("""SELECT m.created_at, json_extract(t.payload_json,'$.title'), p.title, json_extract(m.payload_json,'$.text')
FROM orchestration_v2_projection_messages m JOIN orchestration_v2_projection_threads t USING(thread_id)
LEFT JOIN projection_projects p ON p.project_id=t.project_id
WHERE m.role='user' AND json_extract(m.payload_json,'$.createdBy')='user' AND m.created_at>? ORDER BY m.created_at""", (iso(days * 2),)):
    # Long pastes are mostly not the user's own words.
    text = re.sub(r"\S{24,}", "<long>", re.sub(r"\s+", " ", text or "")).strip()
    rows.append((ts, title or "?", project or "?", text))
this = [r for r in rows if r[0] > iso(days)]; before = [r for r in rows if r[0] <= iso(days)]
hit = lambda rs, rx: [r for r in rs if len(r[3]) < 600 and re.search(rx, r[3], re.I)]
if show:
    for ts, title, project, text in hit(this, PATTERNS[show]): print(f"{ts[:10]} | {project} | {title[:40]} | {text[:220]}")
    raise SystemExit
print(f"Last {days} days: {len(this)} messages (previous {days}: {len(before)})")
print("By project:", ", ".join(f"{k} {v}" for k, v in Counter(r[2] for r in this).most_common(8)))
for name, rx in PATTERNS.items(): print(f"{name:12} {len(hit(this, rx)):4}  before {len(hit(before, rx)):4}")
print("Keyword counts are approximate. Read the messages with --show NAME before drawing conclusions.")
