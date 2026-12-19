---
name: growth
description: Run /growth for one or all of Cristian's products, inspect acquisition, activation and payment gaps, or prioritize the next experiment using real aggregate data.
---

Use the Mac. Run `node ~/Projects/Personal/my-global-settings/skills/growth/scripts/growth.mjs all 7`. Replace all with costility, howmuchleft, memodesk, clinichub, chirieok, zelot or portfolio and 7 with 28 as needed. Only use these names. Read the selected product notes. No publishing or changes to analytics.

- Search uses the local SEO snapshot excluding the newest three days. Flag stale or unavailable data. Search clicks are only one traffic source. Treat a missing row as unknown. Report exceptions per source so other metrics remain useful.
- Appwrite returns filtered external accounts, including only verified accounts for Costility. Last access is a proxy for use. Registrations can be web-only. Label counts can overlap. DMG downloads are cumulative, include repeats and do not measure unique installs.
- When reporting Costility, also use the PostHog connector in read-only mode for project 189773. Follow its skill discovery and input schemas. Use query-trends with filterTestAccounts true, BoldNumber totals for $pageview, wallet_created, transaction_created and upgrade_checkout_started over the last 7 or 28 complete days. Specify dates and coverage. Respect consent gaps. Use query-funnel only for verified sequential events on linked identities. Keep third-party tracking out of Memodesk.
- Stripe totals are positive paid checkout amounts in minor currency units for known prices only. Separate currencies, taxes, refunds, renewals and store sales. Never extrapolate recurring revenue or all paying users from them. If billing or store access is unavailable say so. Use aggregate read-only store reports if connected. Never request customer details or pass keys to another project.
- Lead with the strongest supported finding, then one action and the metric to check next. For all, compare like periods and rank only where evidence warrants it. For low counts favor raw numbers and measurement checks. Never divide unrelated populations or infer conversion from parallel totals. Keep reports local and omit personal data.
