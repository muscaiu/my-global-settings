#!/usr/bin/env bash
# Prints how much is LEFT on each AI subscription, from the HowMuchLeft menu bar app's cache
# (~/Library/Application Support/HowMuchLeft/cache.json), plus whether the free local Qwen is up.
# Used by HQ to pick a provider before delegating. Read-only. SessionWatcher was dropped on 7 Dec 2026.
# HowMuchLeft is a work in progress: if its cache format changes, this prints what it can and says so.
set -uo pipefail

cache="$HOME/Library/Application Support/HowMuchLeft/cache.json"

python3 - "$cache" <<'PY'
import json, sys, os, datetime as dt
path = sys.argv[1]
APPLE_EPOCH = 978307200  # Swift Date is seconds since 2001-01-01
now = dt.datetime.now(dt.timezone.utc).timestamp()
try:
    data = json.load(open(path))
except Exception as e:
    print(f"howmuchleft cache unreadable ({type(e).__name__}); is HowMuchLeft running?"); sys.exit(0)
def when(t):
    try: return dt.datetime.fromtimestamp(t + APPLE_EPOCH, dt.timezone.utc)
    except Exception: return None
def ago(t):
    w = when(t); return f"{(now - w.timestamp())/60:.0f}m ago" if w else "?"
def resets(t):
    w = when(t)
    if not w: return "?"
    h = (w.timestamp() - now) / 3600
    return f"{h:.0f}h" if h < 48 else f"{h/24:.1f}d"
for p in data if isinstance(data, list) else []:
    try:
        pid = p.get("id", "?")
        if pid == "local": continue
        if p.get("isMissing") or p.get("error"):
            print(f"{pid:<12} no data ({p.get('error') or 'missing'})"); continue
        parts = []
        for w in p.get("windows", []):
            grp = w.get("group")
            if pid == "antigravity" and grp and grp != "Gemini": continue  # Neon = Gemini quota
            pct = w.get("percentLeft")
            kind = "session" if w.get("kind") == "session" else "week" if w.get("kind") == "weekly" else w.get("kind", "?")
            r = f", resets in {resets(w['resetsAt'])}" if w.get("resetsAt") else ""
            parts.append(f"{kind} {pct:.0f}% left{r}" if isinstance(pct, (int, float)) else f"{kind} ?")
        notes = "; ".join(p.get("notes") or [])
        print(f"{pid:<12} " + "  |  ".join(parts or ["no windows"]) + (f"  ({notes})" if notes else "") + f"  [{ago(p.get('fetchedAt', 0))}]")
    except Exception as e:
        print(f"{p.get('id','?') if isinstance(p, dict) else '?':<12} unparsed ({type(e).__name__}; HowMuchLeft format changed?)")
try:
    age_min = (now - os.path.getmtime(path)) / 60
    if age_min > 30: print(f"note: HowMuchLeft cache is {age_min:.0f}m old; numbers may be stale")
except Exception: pass
PY

if curl -s -m 2 http://10.0.0.25:1234/v1/models >/dev/null 2>&1; then
  echo "qwen         free, up (Pi → lmstudio/qwen3.8-27b-uncensored-mlx on M5)"
else
  echo "qwen         free, DOWN (M5 LM Studio not answering)"
fi
