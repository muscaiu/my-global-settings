---
name: new-app
description: One checklist for adding a new app beside Cristian's others - name check, domain and HTTPS, Google and search engines, listings, scheduled routines, key backup, review, notes. Use for /new-app, or when they say they bought a domain for an app or ask to add a new app.
---

Work through the steps in order on the Mac. Do each one yourself. Copy the closest existing app: HowMuchLeft or SpeakInstead for a Mac app with a static site, Zelot for a Next.js site. Before each step check what already exists, so a second run only fills gaps.

**Ask first, every time:** price or spending, store submissions, app releases, Facebook pages and public posts, deleting or repointing anything, wider access for any agent. The request to add the app covers its domain, DNS records, listings and routines.

## 1. Name (best before the domain is bought)

Search the exact name and close ones in classes 9 and 42: USPTO (tmsearch.uspto.gov, field-tag search `CM:"the name"`), EUIPO eSearch, the App Store and the web. OSIM asks for a captcha, so give the user the link: https://api.osim.ro:8443/tm-registry. Search one well-known mark too, to prove an empty result is real. Report what was found and the limits. It is not legal advice, and a clash is the user's decision.

## 2. Domain and HTTPS

1. Vercel project: add the apex, and `www` as a 308 redirect to it. `git config user.email` in the repo must be the GitHub one (copy it from howmuchleft), or Vercel blocks every deploy.
2. Cloudflare, DNS only (not proxied): apex A `76.76.21.21`, `www` CNAME `cname.vercel-dns.com`. The script lists the zone first and only ever adds:
   `vault run shared --only CLOUDFLARE_API_TOKEN -- python3 ~/Projects/Personal/my-global-settings/skills/new-app/scripts/dns.py <domain>` then `... <domain> add <A|CNAME|TXT> <name> <value>`
3. Check the certificate, every page, `/download`, a 404, and `www`. This Mac can remember "no such domain" for a while: test with `curl --resolve`.

## 3. Google and other search engines

1. Follow "Onboarding a new project" in `~/.t3/projects/seo/PLAYBOOK.md`: site basics, `seo-check`, IndexNow key and script, and every hub file it lists.
2. Search Console needs no clicks: `node ~/Projects/Personal/my-global-settings/skills/new-app/scripts/search-console-domain.mjs <domain> token`, add that TXT record with `dns.py`, then `... <domain> verify`.
3. After the deploy, submit the sitemap and run IndexNow.

## 4. Listings

Only the portfolio and zelot.dev list the apps. The apps never link to each other (24 Nov decision). True claims only; no price until the user sets one.

- **zelot.dev:** `src/data/apps.ts` (EN and RO), icon in `public/apps/`, the app names in both dictionaries, `src/app/opengraph-image.tsx`, `README.md`, `PRODUCT.md`. The home board and share image get tighter with each app, so look at both at 360 px and desktop.
- **Portfolio:** a Strapi project entry (create it as a draft, look, then publish), the slug in `src/lib/featuredProjects.ts`, and the app names in the Zelot entry's text.

Deploy with the `ship` skill, then IndexNow and sitemap for both sites.

**Directory sites** (public, so ask first): AlternativeTo, Product Hunt and SaaSHub, plus the official MCP Registry if the app has a public MCP server. Accounts, rules and what to prepare are in `~/Projects/Personal/hq/history/directories.md`. SaaSHub wants a person to submit, so prepare it and let the user press the button. Log what was submitted there.

## 5. Routines

Update in place with `schedule_task` (id and prompt only). Never recreate one. Read the current prompt first, change only the app list, then compare old and new.

| Routine | Id | What to add |
|---|---|---|
| Daily Vulnerability Check | `77951dd9-625a-4e48-b5bb-56cc88858480` | project, dependencies, live domain |
| Updates morning brief | `c217cf68-f6aa-41e6-baec-097bed9cf21f` | repo in step 3, and the Renovate line in `~/Projects/Personal/servers/README.md` |
| SEO weekly report | `38dcb2e5-0cff-4e27-ba87-aa0dc205f1ca` | app count, list, reply line |
| Proactive SEO move | `20c5d465-1424-4ce7-a35d-0e635a562821` | app count and list |
| Marketing drafts | `5ea69a7a-ca92-4e61-80e0-e37e5c379c6f` | language list, plus a channel row in `marketing/README.md` and the product in `scripts/marketing.mjs` |
| Weekly MCP review | `fcd62e02-59e2-490f-b9da-52a90125367e` | only if the app has an MCP server |

The daily SEO dashboard (`9c04ed1e-8955-463b-8f89-22ae589ea923`) reads its list from `scripts/dashboard-data.mjs`. The portfolio article scout (`d4b3b861-e4ec-41e4-9094-2f2c126b4de9`) reads all threads and has no app list.

In this repo: `skills/growth` (script and names), the table in `skills/ship`, and `hq/personal-mac.md` (primary roots, thread group). Copy the group row to `hq/personal-omarchy.md` too. HQ keeps `~/Projects/Personal/hq/projects.md`: send it the new line.

## 6. GitHub and keys

- Private repo, pushed. Add `renovate.json` (copy SpeakInstead's), then the user gives Renovate access to the repo: https://github.com/apps/renovate/installations/new.
- Vault: add the app to `APPS` in `~/Projects/Personal/servers/stacks/infisical/tools/provision.py` as `docs/secrets-vault.md` there describes. Running it gives the dev and release agents read access to the new projects, so ask the user before you run it. Update that doc and the project list in `bin/vault`.
- Mac app: store the Sparkle private key in `<app>-prod` as `SPARKLE_ED_PRIVATE_KEY`. Read it from its file inside the script, never as an argument, and compare hashes afterwards. Losing it means installed apps can never update.
- The Developer ID certificate is shared by all the Mac apps and already in the vault (`shared-prod`). Only a renewed one needs storing again.

## 7. Look, review, notes

- Look at every changed page on desktop and phone, and get the second-agent review (`reviewer-for`), as the global rules say.
- Record the purchase, live date and decisions in the app's `PRODUCT.md`, and fix notes that are now wrong.

## Reply

Short: what is live (links), what the review found, what is not done, what needs the user. If a place was missing from this list, add it here.
