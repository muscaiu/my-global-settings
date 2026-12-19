#!/usr/bin/env python3
"""What changed in T3 threads since HQ last caught up (Mac + Omarchy). Read-only on T3's database.

  hq-catchup.py               show changes since the saved marker
  hq-catchup.py --since 2026-12-16   show changes since a date, ignore the marker
  hq-catchup.py done STAMP    save the marker, after the ledger and history are updated
"""
import json, re, subprocess, sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

STATE = Path.home() / ".local/state/hq/catchup.json"
HQ = "mcp:launch:d5deb9387a6e20c2e81aae5b5465a2021ebf4545449604d8edbf6843ca579b82"
ENVS = {"mac": "24fb0205-ec64-453d-b352-8507c29dd96c", "omarchy": "82019c19-76bd-4cef-80f7-cf0ca051625f"}
READER = r'''
import sqlite3, json, sys
from pathlib import Path
since = SINCE
db = sqlite3.connect((Path.home()/".t3/userdata/statev2.sqlite").as_uri()+"?mode=ro", uri=True, timeout=8)
out = []
q = """SELECT t.thread_id, t.payload_json, p.title FROM orchestration_v2_projection_threads t
LEFT JOIN projection_projects p ON p.project_id=t.project_id
WHERE t.deleted_at IS NULL AND EXISTS (SELECT 1 FROM orchestration_v2_projection_runs r
WHERE r.thread_id=t.thread_id AND (r.requested_at>? OR r.completed_at>?))"""
for tid, raw, project in db.execute(q, (since, since)).fetchall():
    d = json.loads(raw)
    if (d.get("lineage") or {}).get("relationshipToParent") == "subagent": continue
    run = db.execute("SELECT status FROM orchestration_v2_projection_runs WHERE thread_id=? ORDER BY ordinal DESC LIMIT 1", (tid,)).fetchone()
    asked = db.execute("SELECT count(*) FROM orchestration_v2_projection_messages WHERE thread_id=? AND role='user' AND created_at>? AND json_extract(payload_json,'$.createdBy')='user'", (tid, since)).fetchone()[0]
    last = db.execute("SELECT json_extract(payload_json,'$.text') FROM orchestration_v2_projection_messages WHERE thread_id=? AND role='assistant' ORDER BY created_at DESC LIMIT 1", (tid,)).fetchone()
    users = db.execute("SELECT json_extract(payload_json,'$.text') FROM orchestration_v2_projection_messages WHERE thread_id=? AND role='user' AND created_at>? AND json_extract(payload_json,'$.createdBy')='user' AND substr(COALESCE(json_extract(payload_json,'$.text'),''),1,8) != 'From HQ:' ORDER BY created_at DESC LIMIT 5", (tid, since)).fetchall()
    prs = []
    for pr in d.get("pullRequests") or []:
        s = pr.get("snapshot") or {}
        if (s.get("updatedAt") or pr.get("linkedAt") or "") > since[:19]:
            prs.append("%s#%s %s: %s" % (pr.get("repository","").split("/")[-1], pr.get("number"), s.get("state","?"), s.get("title","")))
    out.append(dict(id=tid, title=d.get("title"), project=project, status=run and run[0], asked=asked,
                    updated=d.get("updatedAt"), grouped=bool(d.get("group")), prs=prs, users=[(u[0] or "") for u in reversed(users)], last=(last and last[0] or "")[:700]))
print(json.dumps(out))
'''

def read(env, since):
    cmd = [sys.executable, "-I", "-"] if env == "mac" else [
        "ssh", "-oBatchMode=yes", "-oConnectTimeout=3", "-oStrictHostKeyChecking=yes", "cris@10.0.0.22", "python3 -I -"]
    r = subprocess.run(cmd, input=READER.replace("SINCE", json.dumps(since), 1), text=True, capture_output=True, timeout=30)
    if r.returncode: raise RuntimeError((r.stderr.strip().splitlines() or ["failed"])[-1][:160])
    return json.loads(r.stdout)

def main():
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    saved = json.loads(STATE.read_text()) if STATE.exists() else {}
    if sys.argv[1:2] == ["done"]:
        stamp = sys.argv[2]
        datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        envs = sys.argv[3:] or list(ENVS)
        if set(envs) - set(ENVS): raise SystemExit("Machines: mac, omarchy")
        STATE.parent.mkdir(parents=True, exist_ok=True)
        STATE.write_text(json.dumps({**saved, **{e: stamp for e in envs}}))
        print("Caught up to", stamp, "for", ", ".join(envs)); return
    since_arg = sys.argv[2] if sys.argv[1:2] == ["--since"] else None
    default = (datetime.now(timezone.utc) - timedelta(days=3)).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    ok = []
    for env, env_id in ENVS.items():
        since = since_arg or saved.get(env, default)
        try: rows = read(env, since)
        except Exception as e:
            print(f"# {env}: NOT READ ({e})"); continue
        ok.append(env)
        rows = [r for r in rows if r["id"] != HQ]
        print(f"# {env}: {len(rows)} threads changed since {since}")
        for r in sorted(rows, key=lambda r: r["updated"] or "", reverse=True):
            print(f"\n- [{r['title']}](t3-thread://v2/{env_id}/{r['id']}) | {r['project']} | {r['status']} | {r['asked']} user messages | {'grouped' if r['grouped'] else 'no group'}")
            for p in r["prs"]: print("  PR", p)
            for u in r["users"]: print("  user:", re.sub(r"\s+", " ", u)[:200])
            print("  last:", re.sub(r"\s+", " ", r["last"]))
    if ok: print(f"\nWhen recorded: hq-catchup.py done {now} {' '.join(ok)}")

main()
