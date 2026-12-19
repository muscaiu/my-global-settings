"""Read only scheduler metadata. No prompts, payloads, tokens or raw error strings."""
import argparse
from datetime import datetime, timezone, timedelta
from difflib import SequenceMatcher
from itertools import combinations
import json
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
from zoneinfo import ZoneInfo

LOCAL = ZoneInfo("Europe/Bucharest")
# Run this same small query on Omarchy. Only the result rows cross SSH.
READER = """
import sqlite3, json
from pathlib import Path
db = sqlite3.connect((Path.home()/'.t3/userdata/statev2.sqlite').as_uri()+'?mode=ro', uri=True, timeout=3)
db.row_factory = sqlite3.Row
db.execute("PRAGMA query_only=ON")
rows = db.execute('''
SELECT p.title AS project, s.title, s.enabled, s.last_run_status AS status,
       s.next_run_at AS due, s.last_run_at AS last,
       json_extract(s.schedule_json, '$.type') AS cadence,
       CASE WHEN s.last_run_error LIKE '%server was not running%' THEN 'offline'
            WHEN s.last_run_error LIKE '%at capacity%' THEN 'capacity'
            ELSE 'unknown' END AS reason
FROM scheduled_tasks AS s LEFT JOIN projection_projects AS p ON s.project_id=p.project_id
ORDER BY p.title, s.title''')
print(json.dumps([dict(row) for row in rows]))
"""

def read(remote):
    command = [sys.executable, "-"]
    if remote:
        command = ["ssh", "-oBatchMode=yes", "-oStrictHostKeyChecking=yes",
                   "-oConnectTimeout=4", "cris@10.0.0.22", "python3 -"]
    output = subprocess.run(command, input=READER, text=True, capture_output=True,
                            timeout=12, check=True).stdout
    return json.loads(output)

def timestamp(value):
    return datetime.fromisoformat(value.replace("Z", "+00:00")) if value else None

def similar(a, b):
    if a["project"] != b["project"]:
        return False
    def terms(title):
        return set(re.findall(r"[a-z0-9]+", title.lower())) - {
            "remind","me","to","remember","and","the","for","check","daily","weekly"}
    x, y = terms(a["title"]), terms(b["title"])
    return (len(x & y) >= 3 and (x <= y or y <= x or len(x & y) / len(x | y) >= .7)
            or SequenceMatcher(None, a["title"].lower(), b["title"].lower()).ratio() >= .88)

def inspect(rows, now):
    active = [r for r in rows if r["enabled"]]
    result = {"enabled": len(active), "paused": len(rows)-len(active), "attention": [],
              "possible_duplicates": [], "verify_completion": []}
    for r in active:
        flags = []
        due, last = timestamp(r["due"]), timestamp(r["last"])
        if r["status"] == "failed":
            flags.append({"offline": "missed while offline", "capacity": "model at capacity"}.get(r["reason"], "last run failed"))
        if due and due < now - timedelta(minutes=10):
            flags.append("overdue")
        if not due and r["cadence"] in ("interval", "fixed_time"):
            flags.append("no next run")
        if last and r["status"] == "running" and now-last > timedelta(hours=2):
            flags.append("long running")
        if flags:
            result["attention"].append(dict(project=r["project"], title=r["title"], flags=flags,
                next_local=due.astimezone(LOCAL).isoformat(timespec="minutes") if due else None,
                last_recorded_start=r["last"]))
        if r["cadence"] in ("fixed_time","interval") and re.search(
                r"approval|approve|payment test|remind|retry|20[0-9]{2}|v?\d+\.\d+\.\d+",r["title"],re.I):
            result["verify_completion"].append(r["title"])
    for a,b in combinations(active, 2):
        if similar(a,b):
            result["possible_duplicates"].append([a["title"], b["title"]])
    return result

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--mac-only", action="store_true")
    args = parser.parse_args()
    output = {}
    for host in (["Mac"] if args.mac_only else ["Mac","Omarchy"]):
        try:
            output[host] = inspect(read(host=="Omarchy"), datetime.now(timezone.utc))
        except (OSError, ValueError, KeyError, subprocess.SubprocessError, sqlite3.Error):
            output[host] = {"unavailable": "Check the connection and scheduler schema via T3."}
    print(json.dumps(output,indent=2))
    sys.exit(int(any("unavailable" in info for info in output.values())))
