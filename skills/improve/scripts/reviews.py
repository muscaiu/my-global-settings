#!/usr/bin/env python3
"""Second-agent review check: reviews that ran vs work that shipped, both machines. Usage: reviews.py [days]. Read-only."""
import datetime, json, subprocess, sys

days = int(sys.argv[1]) if len(sys.argv) > 1 else 7
since = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=days)).strftime("%Y-%m-%dT%H:%M")
REMOTE = "cris@10.0.0.22"
QUERY = f'''
import sqlite3, json, pathlib
c = sqlite3.connect(f"file:{{pathlib.Path.home()}}/.t3/userdata/statev2.sqlite?mode=ro", uri=True)
T = {{i: (t, json.loads(p), cr) for i, t, p, cr in c.execute("select thread_id,title,payload_json,created_at from orchestration_v2_projection_threads")}}
n = 0
for i, (t, p, cr) in sorted(T.items(), key=lambda x: x[1][2]):
    par = (p.get("lineage") or {{}}).get("parentThreadId")
    if not par or cr < "{since}" or "review" not in t.lower(): continue
    st = c.execute("select json_extract(payload_json,'$.status') from orchestration_v2_projection_runs where thread_id=? order by rowid desc limit 1", (i,)).fetchone()
    pt = T.get(par, ("?", {{}}))
    print(" ", cr[:16], "|", pt[0][:45], "->", t[:70], "|", p["modelSelection"]["model"], "|", st[0] if st else "?")
    n += 1
print("  total:", n)
'''

def run(cmd, **kw):
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=60, **kw)
        return r.stdout.rstrip() if r.returncode == 0 else f"  NOT READ: {r.stderr.strip()[-200:]}"
    except (subprocess.TimeoutExpired, OSError) as e:
        return f"  NOT READ: {e}"

print(f"# Reviews since {since}\nmac:\n" + run([sys.executable, "-c", QUERY]))
print("omarchy:\n" + run(["ssh", "-o", "ConnectTimeout=5", REMOTE, "python3 -"], input=QUERY))
print("\n# Shipped (judge which were features; small fixes, copy, docs and updates need no review)")
out = run(["gh", "search", "prs", "--author", "@me", "--merged", "--merged-at", f">={since[:10]}", "--limit", "100", "--json", "repository,number,title"])
try:
    for p in json.loads(out):
        print(f"  {p['repository']['name']}#{p['number']} {p['title'][:110]}")
except json.JSONDecodeError:
    print(out)
print("chirieok (no PRs):\n" + run(["ssh", "-o", "ConnectTimeout=5", REMOTE, f"git -C ~/Projects/chirieok log main --since={since} --format='  %h %s'"]))
