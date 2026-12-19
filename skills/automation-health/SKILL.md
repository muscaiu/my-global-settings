---
name: automation-health
description: Audit Cristian's T3 scheduled tasks across Mac and Omarchy for missed runs, obsolete reminders, capacity failures and duplicate jobs. Use for /automation-health or a schedule reliability question.
---

Run `python3 ~/Projects/Personal/my-global-settings/skills/automation-health/scripts/check.py` on the Mac. It reads T3 metadata in read-only mode on both machines. Use --mac-only for local checks. If a database is unavailable use T3 environment links, project list and list_scheduled_tasks and mark unverified failure causes unknown. Do not print prompts or webhook URLs.

Check flagged candidates with list_scheduled_tasks for that specific project and task. Review the bound thread's latest outcome and actual public release or completion evidence before treating a reminder as obsolete. A successful turn alone does not close an approval or review. Distinguish the last recorded failure from an overdue next run. Check whether a later manual run already covered a miss.

Report actionable exceptions first with one remedy and the next local time. No daily digest. For missed runs, suggest a safe catch-up only when still needed. For capacity, check current headroom before proposing retry. Never edit T3's database. Use T3 tools for authorized changes, prefer a reversible pause for confirmed duplicates, preserve the requested cadence, and re-read after changes. Check for pending runs before replay. Never replay a payment, deployment, notification or cleanup as a side effect of this audit.
