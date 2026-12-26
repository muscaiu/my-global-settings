---
name: improve
description: Review how Cristian has worked recently and bring one evidence-backed idea to improve or automate the workflow. Use for /improve, the Friday review, or when they ask how to work better. Runs in HQ.
---

Bring **one** idea, or none. It is about how they work (agents, releases, testing, HQ), never new features or app ideas.

1. Catch up first, as HQ's `CLAUDE.md` describes.
2. Run `python3 ~/Projects/Personal/my-global-settings/skills/improve/scripts/patterns.py 7`, then read the real messages for the top candidates with `--show NAME`. Counts are keyword matches, so judge by the messages. Never repeat secrets from them.
3. Read `~/Projects/Personal/hq/improvements.md`. Do not raise anything under **No** again. Raise a **Later** item only with new evidence.
4. For each item under **Built** that has had a week of use, check whether the friction it targeted dropped. If it did not help, suggest fixing or removing it. That counts as this week's idea.
5. Reviewer check (user, 26 Dec: monitor weekly before changing anything): run `python3 ~/Projects/Personal/my-global-settings/skills/improve/scripts/reviews.py 7`. Match reviews to shipped features, and open the thread of any feature with no review to see why. Add one line to the reply, outside the word limit: "Reviewer: X of Y features reviewed, Z real problems found", naming the skipped ones. If skips keep happening or a skipped one had a bug the user hit, offer the parked fix under **Later** in improvements.md. Ask to drop this check after 4 clean weeks.
6. Pick the idea that saves the most repeated effort. Prefer, in order: removing a step, fixing an existing tool, a rule, a new tool. No paid services. No new recurring notifications.
7. Check that it does not already exist.

Reply in under 120 words: the pattern with one or two real examples, the change, what it saves, and "yes, later or no?". Nothing worth changing: say so in one line.

Build nothing before a yes. Record the idea as **Waiting**, then move it by their answer. No answer by the next review means **Later**.
