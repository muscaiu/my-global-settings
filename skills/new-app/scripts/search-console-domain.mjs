#!/usr/bin/env node
// Verify a domain in Google Search Console with the shared service account. No clicks needed.
//   node search-console-domain.mjs <domain> token    prints the TXT value to add in DNS (it is public)
//   node search-console-domain.mjs <domain> verify   run once the TXT record is live; adds the property
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseEnv } from "node:util";

const [domain, command] = process.argv.slice(2);
if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain || "") || !["token", "verify"].includes(command)) {
  console.error("Usage: search-console-domain.mjs <domain> <token|verify>");
  process.exit(2);
}

const env = parseEnv(readFileSync(join(homedir(), "Projects/Personal/costility/.env.models.access"), "utf8"));
const account = JSON.parse(Buffer.from(env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON_BASE64, "base64").toString());
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const now = Math.floor(Date.now() / 1000);
const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({
  iss: account.client_email,
  scope: "https://www.googleapis.com/auth/siteverification https://www.googleapis.com/auth/webmasters",
  aud: "https://oauth2.googleapis.com/token",
  iat: now,
  exp: now + 600,
})}`;
const assertion = `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(account.private_key).toString("base64url")}`;
const login = await fetch("https://oauth2.googleapis.com/token", {
  method: "POST",
  body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
});
if (!login.ok) throw new Error(`Google sign-in failed: HTTP ${login.status}`);
const { access_token: accessToken } = await login.json();

async function google(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${new URL(url).pathname}: HTTP ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const verification = "https://www.googleapis.com/siteVerification/v1";
const site = { type: "INET_DOMAIN", identifier: domain };
if (command === "token") {
  console.log((await google("POST", `${verification}/token`, { site, verificationMethod: "DNS_TXT" })).token);
} else {
  const property = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(`sc-domain:${domain}`)}`;
  await google("POST", `${verification}/webResource?verificationMethod=DNS_TXT`, { site });
  await google("PUT", property);
  const { siteUrl, permissionLevel } = await google("GET", property);
  console.log(siteUrl, permissionLevel);
}
