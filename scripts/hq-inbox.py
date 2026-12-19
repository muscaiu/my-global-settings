"""Omarchy stores pointers only. The Mac polls over existing authenticated SSH."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import uuid

REMOTE = "cris@10.0.0.22"
BASE = Path.home()/".local/state/cris-routing"
KINDS = ("dns","vault","apple","device","production","product","report","other")
ID = re.compile(r"[a-zA-Z0-9._:-]{1,180}")

def valid(row):
    return (set(row)=={"id","thread","kind"} and
            bool(re.fullmatch("[a-f0-9]{32}", row["id"])) and
            row["kind"] in KINDS and bool(ID.fullmatch(row["thread"])))

def local(args):
    os.umask(0o077)
    queue = BASE / "pending"
    done = BASE / "handled"
    for folder in (queue,done):
        folder.mkdir(parents=True,exist_ok=True)
    if args.action == "list":
        results=[]
        for path in sorted(queue.glob("*.json")):
            if path.is_symlink() or path.stat().st_size>512:
                raise ValueError("Invalid pending request")
            row=json.loads(path.read_text())
            if not valid(row) or path.stem!=row["id"]:
                raise ValueError("Invalid request reference")
            results.append(row)
        return results
    if args.action == "ack":
        name = args.id + ".json"
        if not (done/name).exists():
            (queue/name).rename(done/name)
        return {"acknowledged":args.id}
    if not ID.fullmatch(args.thread):
        raise ValueError("Supply only the originating T3 thread ID")
    for path in queue.glob("*.json"):
        row=json.loads(path.read_text())
        if row.get("thread")==args.thread and row.get("kind")==args.kind:
            return row
    row={"id":uuid.uuid4().hex,"thread":args.thread,"kind":args.kind}
    tmp = queue/(row["id"]+".tmp")
    with tmp.open("x") as f:
        json.dump(row,f)
    tmp.rename(tmp.with_suffix(".json"))
    return row

def main():
    parser=argparse.ArgumentParser()
    actions=parser.add_subparsers(dest="action",required=True)
    submit=actions.add_parser("submit")
    submit.add_argument("thread")
    submit.add_argument("kind",choices=KINDS)
    actions.add_parser("list")
    ack=actions.add_parser("ack")
    ack.add_argument("id")
    args=parser.parse_args()
    if args.action=="ack" and not re.fullmatch("[a-f0-9]{32}",args.id):
        parser.error("Invalid reference ID")
    machine=(Path.home()/".t3/userdata/environment-id").read_text().strip()
    if machine=="82019c19-76bd-4cef-80f7-cf0ca051625f":
        result=local(args)
    elif machine=="24fb0205-ec64-453d-b352-8507c29dd96c" and args.action!="submit":
        cmd=["ssh","-oBatchMode=yes","-oConnectTimeout=3","-oStrictHostKeyChecking=yes",REMOTE,
             "python3 .config/cris-routing/scripts/hq-inbox.py",args.action]
        if args.action=="ack":
            cmd.append(args.id)
        try:
            result=json.loads(subprocess.check_output(cmd,timeout=8))
        except (OSError,ValueError,subprocess.SubprocessError):
            sys.exit("Omarchy inbox unavailable. Retry on next HQ turn.")
        if args.action=="list" and not all(valid(row) for row in result):
            sys.exit("Invalid remote response")
        if args.action=="ack" and result!={"acknowledged":args.id}:
            sys.exit("Unverified acknowledgement")
    else:
        sys.exit("Submit on Omarchy. Read or acknowledge on the Mac.")
    print(json.dumps(result))

if __name__=="__main__":
    main()
