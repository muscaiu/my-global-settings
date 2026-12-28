#!/usr/bin/env python3
"""List a Cloudflare zone's DNS records, or add one. Never changes or deletes a record.
  vault run shared --only CLOUDFLARE_API_TOKEN -- python3 dns.py <domain>
  vault run shared --only CLOUDFLARE_API_TOKEN -- python3 dns.py <domain> add <A|CNAME|TXT> <full name> <value>"""
import json, os, sys, urllib.error, urllib.parse, urllib.request


def call(method, path, body=None):
    req = urllib.request.Request(
        "https://api.cloudflare.com/client/v4" + path, method=method,
        data=json.dumps(body).encode() if body else None,
        headers={"Authorization": "Bearer " + os.environ["CLOUDFLARE_API_TOKEN"], "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            out = json.load(r)
    except urllib.error.HTTPError as e:
        out = json.loads(e.read())
    if not out["success"]:
        sys.exit(f"Cloudflare refused: {out['errors']}")
    return out["result"]


def conflict(records, kind, name, value):
    """'same' if it exists, a reason if adding it would clash, else None. TXT records can sit side by side."""
    here = [r for r in records if r["name"] == name]
    if any(r["type"] == kind and r["content"].strip('"') == value for r in here):
        return "same"
    if kind == "TXT":
        clash = [r for r in here if r["type"] == "CNAME"]
    else:
        clash = [r for r in here if r["type"] in ("A", "AAAA", "CNAME")]
    return f"{name} already has {clash[0]['type']} {clash[0]['content']}: ask before changing it" if clash else None


def main(args):
    if len(args) not in (1, 5) or (len(args) == 5 and (args[1] != "add" or args[2] not in ("A", "CNAME", "TXT"))):
        sys.exit(__doc__)
    domain = args[0]
    zones = call("GET", f"/zones?name={domain}")
    if not zones:
        sys.exit(f"The token can't see {domain}. Is it on this Cloudflare account, and in the token's zones?")
    path = f"/zones/{zones[0]['id']}/dns_records"
    records = call("GET", path + "?per_page=500")
    if len(args) == 5:
        kind, name, value = args[2:]
        if name != domain and not name.endswith("." + domain):
            sys.exit(f"{name} is not in {domain}")
        here = call("GET", path + "?per_page=500&name=" + urllib.parse.quote(name))
        problem = conflict(here, kind, name, value)
        if problem and problem != "same":
            sys.exit(problem)
        if not problem:
            body = {"type": kind, "name": name, "content": f'"{value}"' if kind == "TXT" else value, "ttl": 1}
            if kind != "TXT":
                body["proxied"] = False
            call("POST", path, body)
        print("already there" if problem else "added")
        records = call("GET", path + "?per_page=500")
    for r in records:
        print(r["type"], r["name"], r["content"], "proxied" if r.get("proxied") else "")
    if not records:
        print("no records")


if __name__ == "__main__":
    main(sys.argv[1:])
