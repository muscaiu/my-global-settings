#!/usr/bin/env python3
"""Measure how quickly new Fastmail mail reaches this Mac.

Uses the same JMAP EventSource push stream the Fastmail web app relies on, plus
an independent poller, and compares both with the server's receivedAt time.

For every new message it prints:
  - when the server received it (receivedAt)
  - when push noticed it, and when the poller noticed it (seconds after receipt)
It also warns when the push stream goes silent (pings stop) or drops.

Setup: Fastmail > Settings > Privacy & Security > Integrations > New API token
(read-only, Mail scope). Then:

    FASTMAIL_TOKEN=... ./fastmail-latency-test.py
    ./fastmail-latency-test.py --token-file /path/to/token

Send a test email from a throwaway address and note when it appears in the
Fastmail app / phone to compare with the numbers printed here. Stdlib only.
"""
import argparse
import json
import os
import sys
import threading
import time
import urllib.request
from datetime import datetime, timezone

SESSION_URL = "https://api.fastmail.com/jmap/session"
USING = ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"]
PING_SECONDS = 30

lock = threading.Lock()
seen = {}  # email id -> {"received": datetime, "push": ts|None, "poll": ts|None, "subject": str}
baseline = set()
token = ""
api_url = ""
account_id = ""


def now():
    return datetime.now(timezone.utc)


def stamp(dt=None):
    return (dt or now()).astimezone().strftime("%H:%M:%S.%f")[:-3]


def log(msg):
    print(f"[{stamp()}] {msg}", flush=True)


def request(url, data=None):
    body = json.dumps(data).encode() if data is not None else None
    req = urllib.request.Request(url, data=body, headers={
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    })
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.load(resp)


def latest_emails():
    res = request(api_url, {
        "using": USING,
        "methodCalls": [
            ["Email/query", {"accountId": account_id, "limit": 5,
                             "sort": [{"property": "receivedAt", "isAscending": False}]}, "q"],
            ["Email/get", {"accountId": account_id,
                           "#ids": {"resultOf": "q", "name": "Email/query", "path": "/ids"},
                           "properties": ["receivedAt", "subject"]}, "g"],
        ],
    })
    return res["methodResponses"][1][1]["list"]


def check(source):
    """Fetch newest mail; record the first time each source sees each message."""
    try:
        emails = latest_emails()
    except Exception as exc:  # network blip: log and carry on
        log(f"!! {source} query failed: {exc}")
        return
    seen_at = now()
    with lock:
        for e in emails:
            eid = e["id"]
            if eid in baseline:
                continue
            received = datetime.fromisoformat(e["receivedAt"].replace("Z", "+00:00"))
            rec = seen.setdefault(eid, {"received": received, "push": None, "poll": None,
                                        "subject": e.get("subject") or "(no subject)"})
            if rec[source] is not None:
                continue
            rec[source] = seen_at
            delay = (seen_at - received).total_seconds()
            first = rec["push" if source == "poll" else "poll"] is None
            if first:
                log(f"NEW MAIL '{rec['subject']}' received by Fastmail server at {stamp(received)}")
            log(f"   {source.upper():4} saw it {delay:6.1f}s after server receipt")
            if rec["push"] and rec["poll"]:
                gap = (rec["push"] - rec["poll"]).total_seconds()
                verdict = "push is slower than polling" if gap > 3 else "push is keeping up"
                log(f"   => push vs poll gap {gap:+.1f}s ({verdict})")


def poller(interval):
    while True:
        check("poll")
        time.sleep(interval)


def push_listener(session):
    url = (session["eventSourceUrl"]
           .replace("{types}", "Email")
           .replace("{closeafter}", "no")
           .replace("{ping}", str(PING_SECONDS)))
    while True:
        last_data = time.time()
        try:
            req = urllib.request.Request(url, headers={
                "Authorization": f"Bearer {token}", "Accept": "text/event-stream"})
            # timeout > 2 ping intervals: a silent stream raises instead of hanging forever
            with urllib.request.urlopen(req, timeout=PING_SECONDS * 2 + 15) as resp:
                log("push stream connected")
                event = None
                for raw in resp:
                    line = raw.decode().rstrip("\r\n")
                    idle = time.time() - last_data
                    last_data = time.time()
                    if idle > PING_SECONDS + 15:
                        log(f"!! push stream was silent for {idle:.0f}s (expected a ping every {PING_SECONDS}s)")
                    if line.startswith("event:"):
                        event = line[6:].strip()
                    elif line.startswith("data:"):
                        if event == "state":
                            log("push event: Email state changed")
                            check("push")
                        elif event == "ping":
                            log("push ping")
        except Exception as exc:
            log(f"!! push stream dropped after {time.time() - last_data:.0f}s idle: {exc}; reconnecting")
            time.sleep(2)


def main():
    global token, api_url, account_id
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--token-file", help="file containing the Fastmail API token (default: $FASTMAIL_TOKEN)")
    ap.add_argument("--poll", type=float, default=2.0, help="poll interval in seconds (default 2)")
    args = ap.parse_args()

    if args.token_file:
        with open(args.token_file) as fh:
            token = fh.read().strip()
    else:
        token = os.environ.get("FASTMAIL_TOKEN", "").strip()
    if not token:
        sys.exit("No token. Set FASTMAIL_TOKEN or pass --token-file.")

    session = request(SESSION_URL)
    api_url = session["apiUrl"]
    account_id = session["primaryAccounts"]["urn:ietf:params:jmap:mail"]
    for e in latest_emails():
        baseline.add(e["id"])
    log(f"ready ({len(baseline)} existing messages ignored). Send a test email now; Ctrl+C to stop.")

    threading.Thread(target=poller, args=(args.poll,), daemon=True).start()
    threading.Thread(target=push_listener, args=(session,), daemon=True).start()
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        log("stopped")


if __name__ == "__main__":
    main()
