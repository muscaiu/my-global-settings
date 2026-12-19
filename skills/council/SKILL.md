---
name: council
description: Reviews code changes with two fixed T3 reviewers (Codex GPT-6.1 Sol and Antigravity Gemini 4 Neon), merges their findings, and returns a short verdict. User-invoked only.
disable-model-invocation: true
argument-hint: "[staged | <branch> | <range> | pr <n> | <focus> ...]"
---

# council

## Invocation

| Harness | Command |
|---|---|
| Claude Code | `/council` |
| Codex | `$council` |
| Antigravity (Gemini) | `/council` |
| pi | `/skill:council` |

One-shot multi-model code review. This thread is the orchestrator. Nothing runs until the user invokes this skill. The council is fixed (no wizard): **Codex GPT-6.1 Sol** and **Antigravity Gemini 4 Neon**, both launched together as read-only T3 child tasks (`delegate_task`, `mode: async`, `role: review`, `isolation: shared`, current checkout, no worktrees).

Arguments (`$ARGUMENTS` in Claude Code; otherwise whatever the user typed after the command):
- empty: review uncommitted changes plus commits on the current branch that are not on the default branch.
- `staged`: staged changes only (`git diff --cached`).
- a branch name, commit range (`<base>..<head>` or `<base>...<head>`), or `pr <n>`: review that diff (for `pr <n>`, use `gh pr diff <n>` or equivalent to define scope).
- any other text: extra focus for both reviewers (can combine with a scope token above).
- If the argument is ambiguous between a branch name and focus text, prefer scope when `git rev-parse --verify` succeeds for it; otherwise treat it as focus.

## 1. Load

T3 tools: `orchestrator_capabilities`, `delegate_task`, `task_cancel` (in Claude Code, load schemas with ToolSearch `select:` as `mcp__t3-code__*`; otherwise use your harness's MCP mechanism and load schemas first if deferred). Call `orchestrator_capabilities` once this thread. Confirm `codex` + model `gpt-6.1-sol` and `antigravity` + model `gemini-4-neon` exist and can run child tasks (`canRunChildTask` is true). If a T3 tool is missing, say so and stop; never fake the council with the harness's own subagents.

## 2. Scope

In the current checkout, resolve the default branch (`origin/HEAD`, else `main`, else `master`). Document exact git commands the reviewers must use, for example:
- default (empty args): `git status`, `git diff`, `git diff --cached`, and `git diff <merge-base-with-default>...HEAD` (or `...` when comparing branch tips).
- `staged`: `git diff --cached` only.
- branch/range: the matching `git diff` / `git log` one-liner.
- `pr <n>`: how to fetch the PR diff and base ref.

Collect repo rules from `AGENTS.md`, `CLAUDE.md`, and `.cursor/rules` if present (summarize; do not assume the child can see the orchestrator's context).

## 3. Launch reviewers (parallel)

Start **two** `delegate_task` calls in the same turn, with distinct stable `clientRequestId`s (e.g. `council-codex`, `council-neon`). Each target:

| Reviewer | `providerInstanceId` | `model` |
|---|---|---|
| Codex GPT-6.1 Sol | `codex` | `gpt-6.1-sol` |
| Antigravity Gemini 4 Neon | `antigravity` | `gemini-4-neon` |

Each brief must stand alone and include:
- Repo root path and that work is in the **current checkout** (shared).
- The diff scope and the exact git commands to reproduce it.
- Summarized project rules from step 2.
- What to look for: correctness bugs, regressions, missing edge cases, security, violations of project rules; style only when serious.
- **Read-only:** do not edit, commit, push, or run commands that change repo or machine state (read-only git and file reads are fine).
- Return format: each finding with **severity** (`high` / `medium` / `low`), **file:line**, the problem, a **concrete failure scenario**, and a **suggested fix**; then a one-line **verdict** (`ship` or `fix first`).
- Any user **focus** text from the arguments.

End the turn after both delegates are started. Do not poll `task_status`.

## 4. When children complete

Completion notifications wake this thread. If only one reviewer has finished, wait for the other (end the turn again; do not poll). If a reviewer fails (billing, limits, unavailable tool), say which failed and continue with the other when it finishes.

## 5. Merge and verify

Read the code for each finding. Drop false positives and note what you dropped. Group:
- findings both reviewers raised (same issue),
- findings only one raised that you confirmed,
- dropped findings (briefly, if any).

Derive an overall **verdict**: `ship` only if both verdicts are `ship` and you found no confirmed high/medium issues; otherwise `fix first`.

## 6. Reply

Short and plain. Order:
1. **Verdict** (`ship` or `fix first`).
2. Findings both reviewers agree on.
3. Single-reviewer findings you confirmed — tag **Codex** or **Neon** on each.
4. Note reviewer failures, if any.

Do not fix anything automatically. End with: `Fix them?`

## Rules

- Keep the fixed models; do not substitute if unavailable — report and use the other reviewer only.
- Never use worktrees or separate threads for the council.
- `task_cancel` only if the user asks to abort a stuck review.