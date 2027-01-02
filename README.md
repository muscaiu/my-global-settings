# My Global Settings

Backup of this Mac's global dev environment settings: Ghostty, Herdr, tmux, Hermes, opencode, and Claude Code.

## Contents

- `home/.config/ghostty/` - Ghostty config and shaders
- `home/.config/herdr/` - Herdr theme, UI, history, keybindings, and plugin registration
- `home/.config/opencode/` - Global opencode config, custom agents, and notifier plugin setup
- `home/.hermes/` - Portable Hermes personality prompts and custom skills
- `home/.claude/` - Claude Code global settings, orchestrator mode command/hooks/statusline
- `home/.pi/` - pi coding agent `/orchestrator` extension (orchestrator mode only)
- `home/.config/zen/` - portable Zen preferences, shortcuts, extension inventory, and Hacker News Live Folder recipe (macOS and Omarchy/Linux)
- `skills/` - shared T3 Code skills (`t3-crew`, `t3-crew-default`, `council`, `growth`, `automation-health`; see [Skills](#skills) below)
- `hq/` - HQ, the front-door T3 Code thread: contract (`CLAUDE.md`) and memory templates (see HQ below)
- `home/.config/zed/` - Zed settings and custom themes (secrets and machine-specific entries removed)
- `home/Library/Preferences/eu.exelban.Stats.plist` - Stats (exelban/stats) menu bar monitor preferences
- `home/Library/Preferences/com.sessionwatcher.app.plist` - SessionWatcher menu bar AI usage monitor preferences (license and machine state removed)
- `home/bin/src/copyshotimage.m` - screenshot-to-clipboard helper (see Screenshots below)
- `home/.t3/personal/` - T3 Code (Nightly) personal frontend overlay (`mods.js` + `sync-frontend.py`, see [T3 Code Personal Mods](#t3-code-personal-mods) below)
- `home/.tmux.conf` - tmux config
- `home/.zshrc` - zsh, oh-my-zsh, Powerlevel10k, and autocomplete setup
- `scripts/install-t3-personal.sh` - installs the T3 Code personal frontend overlay, auto-sync LaunchAgent, and local Ollama spoken rewriter
- `scripts/fastmail-latency-test.py` - diagnostic that times Fastmail push vs polling against server receipt time (needs a read-only API token; none stored in the repo)
- `projects/` - reusable, named project profiles for agent guidance and workflows

## T3 Code Personal Mods

Personal UI & voice enhancements for **T3 Code (Nightly)** without forking the repo or modifying `/Applications/T3 Code (Nightly).app`.

```sh
./scripts/install-t3-personal.sh
```

Then activate once in T3 Code via **View → Use Custom Frontend…** → `~/.t3/personal/frontend` (revert anytime with **View → Restore Bundled Frontend**).

What it includes:
- **Auto-sync on Nightly updates:** `sync-frontend.py` + `com.cris.t3-personal-frontend-sync` LaunchAgent extract Nightly's bundled UI from `app.asar` into `~/.t3/personal/frontend/` and inject `mods.js` automatically whenever Nightly updates or `mods.js` is edited.
- **Voice & autoplay (`mods.js`):** autoplays completed replies on the focused thread and when switching to a thread with a green **Done** indicator, adds a composer speaker toggle button, and binds `⌘ E` (play/stop brief), `⌘ ⇧ E` / `Shift+click` (read full verbatim), and `⌘ ;` (toggle autoplay).
- **Natural spoken phrasing:** uses local Ollama (`127.0.0.1:11434`, `gemma4:26b`, about 16 GB of memory, kept loaded for 8 h after use) to rewrite replies into a short high-level English overview before TTS, with an instant rule-based fallback if Ollama isn't running. Recommended T3 voice: **Pocket TTS English (Alba/Paul)** at **1.0×** speed.
- **Reviewer section (`mods.js` + `t3_reviewers.py`):** a "Reviewer" row under Lineage in each thread's right panel: Auto (HowMuchLeft headroom pick), Claude Opus 5.6, Claude Sonnet 5.6, Gemini 4 Neon, Codex gpt-6.3-astra, Codex gpt-6.1-sol, or Off. Saved per thread by the local service (`127.0.0.1:11435/reviewer`) to `~/.t3/personal/reviewers.json`. Agents run `reviewer-for [threadId] [--json]` (defaults to `$T3CODE_THREAD_ID`; child tasks inherit the parent's choice via T3's lineage; anything missing prints `auto`). If T3's panel changes, the row just disappears and agents stay on Auto; `~/.t3/personal/reviewer-probe.json` shows whether the mod found the panel.

## Screenshots

Screenshots are saved to `~/Documents/Screenshots` (iCloud-synced) and each new one is put on the clipboard as an image, so Cmd+V pastes it anywhere, including other Apple devices via Universal Clipboard.

```sh
./scripts/install-screenshot-clipboard.sh
```

It sets the screenshot folder, turns off the floating thumbnail (it delays saving the file by about 5 seconds), compiles `home/bin/src/copyshotimage.m` into `~/bin/copyshotpath-bin`, and installs a LaunchAgent that runs it whenever the folder changes. The script is idempotent. It needs Xcode Command Line Tools (`xcode-select --install`).

A compiled helper is used on purpose: macOS blocks background shell scripts from reading `~/Documents`, and the helper gets its own narrow permission prompt instead of giving `/bin/zsh` Full Disk Access. If macOS asks, allow `copyshotpath-bin` to access Documents.

Restore the thumbnail with `defaults write com.apple.screencapture show-thumbnail -bool true && killall SystemUIServer`. The uninstall command is printed by the script.

## Skills

Run `./scripts/install-skills.sh` to install the local reports. HQ accepts `/growth howmuchleft 7`, `/growth all 28` and `/automation-health`. Codex also accepts `$growth` and `$automation-health`. The reports use the Mac's existing vault, local SEO data and read-only service access. Missing data remains unknown.

Run `python3 scripts/install-project-routing.py mac` to link personal-project guidance. On Omarchy the same installer runs with `omarchy` from `~/.config/cris-routing` alongside `hq/personal-omarchy.md` and `scripts/hq-inbox.py`. It preserves existing unrelated instruction files. A returning Mac can list request references with `python3 scripts/hq-inbox.py list` over existing SSH. Verify the source in T3 before responding or acknowledging. No listener or extra scheduled task is required.

T3 Code skills live once under `skills/<name>/` (harness-neutral `SKILL.md` plus Codex's `agents/openai.yaml`). The installer symlinks each folder into all four harness skill directories so edits in the repo are live everywhere.

```sh
./scripts/install-skills.sh
```

Add a new skill: create `skills/<name>/SKILL.md`, run the installer, restart T3 Code once. Use `--copy` (or `--copy pi` etc.) if a harness does not follow symlinks.

| Skill | What it does |
|---|---|
| `t3-crew` | Orchestrator with wizard: pick dev / dev+reviewer / dev+tester+reviewer and models per role; runs until `off`. Shared state: `~/.claude/t3-crew/last.json`. |
| `t3-crew-default` | Same, fixed crew: dev = Claude Opus 5.5, reviewer = Codex GPT-6.1 Sol; no wizard. |
| `council` | One-shot review with **Codex GPT-6.1 Sol** and **Antigravity Gemini 4 Neon**; merges findings. Args: `staged`, branch, range, `pr <n>`, or default uncommitted + branch-only commits. |

| Harness | `t3-crew` | `t3-crew-default` | `council` |
|---|---|---|---|
| Claude Code | `/t3-crew` | `/t3-crew-default` | `/council` |
| Codex | `$t3-crew` | `$t3-crew-default` | `$council` |
| Antigravity (Gemini) | `/t3-crew` | `/t3-crew-default` | `/council` |
| pi | `/skill:t3-crew` | `/skill:t3-crew-default` | `/skill:council` |

Requires T3 Code MCP tools (`delegate_task`, …) on the orchestrator harness; skills stop if tools are missing. Not verified yet: every harness receives `t3-code` tools when acting as orchestrator.

## HQ

HQ is one pinned T3 Code thread (🏛️, in its own `HQ` project) that you go to for anything. It answers what it can directly, sends follow-ups to existing threads, proposes new threads (and launches them once you say yes), and runs one-off child tasks. It records everything it hands out in a ledger, so asking "status" gives a summary of what needs you, what's in progress, and what's done.

```sh
./scripts/install-hq.sh            # default ~/Projects/Personal/hq
```

- `hq/CLAUDE.md` is the contract. The installer symlinks it into the HQ folder, so edits here take effect there.
- `profile.md` (your style and preferences), `projects.md` (what each project is), `ledger.md` (open and done work), `proposals.md` (parked ideas) and `history/` (long per-project memory) are HQ's memory. They are copied from `hq/templates/` only when missing and are never committed, since HQ rewrites them as it learns. Say "remember …" or correct it, and it updates `profile.md`.
- In T3 Code, add the HQ folder as a project, give it the 🏛️ emoji icon, pin it, and title the thread `🏛️ HQ`.
- `scripts/ai-usage.sh` prints what's left on the Claude, Codex and Antigravity plans (from the HowMuchLeft app's cache) and whether the free local Qwen on the M5 is up. HQ runs it before delegating, to spread work across the subscriptions.
- **Updates overview** moved to the servers project (`~/Projects/Personal/servers`): page `servers/updates/index.html`, collector `servers/scripts/updates-snapshot.mjs`, daily LaunchAgent installer `servers/scripts/install-updates-snapshot.sh`. See that README.

Claude-only for now. To port it to Codex/Cursor, use the same contract as `AGENTS.md` with the `@` imports replaced by "read these files first".

## Project Profiles

Project-specific AI instructions live under `projects/<project>/`. Keep product names, repository paths, release checks, deployment targets, and platform IDs inside that project's profile rather than making them global defaults.

Current profiles:

- `projects/spend/` - Costility/Spend, a pnpm monorepo where mobile is an Expo WebView shell around the deployed web app; release includes App Store/Play Store reconciliation against a `MOBILE_RELEASES` registry.
- `projects/memodesk/` - memodesk, a pnpm monorepo where mobile is a separate native Expo app (not a WebView) sharing sync/storage logic with web via `packages/shared`; release skips store reconciliation since there's no App Store Connect/Play Console listing yet.

For example, ask an agent:

```text
Use the Spend project profile from muscaiu/my-global-settings, especially
projects/spend/RELEASE.md, as the release strategy for this repository.
Adapt repository-specific paths and identifiers; do not copy them blindly.
```

Each profile should contain `AGENTS.md`, the workflow documents it references, and thin command prompts under `commands/`. Add another sibling directory when a project needs different rules.

## Apply On A New Machine

From this repository root on a new machine:

```sh
mkdir -p ~/.config
cp -R home/.config/ghostty ~/.config/
cp -R home/.config/herdr ~/.config/
cp -R home/.config/opencode ~/.config/
cp -R home/.claude/commands ~/.claude/
cp -R home/.claude/hooks ~/.claude/
cp -R home/.claude/scripts ~/.claude/
./scripts/install-skills.sh
cp home/.claude/settings.json ~/.claude/
mkdir -p ~/.pi/agent/extensions
cp -n home/.pi/agent/extensions/orchestrator.ts ~/.pi/agent/extensions/
cp -n home/.pi/agent/extensions/uncensored-boss.ts ~/.pi/agent/extensions/
cp home/.tmux.conf ~/
cp home/.zshrc ~/
./scripts/install-hermes-orchestrator.sh
```

If `~/.claude/settings.json` already exists, merge it manually instead of overwriting it. Preserve any existing hooks, permissions, or other settings the new machine already has.

`home/.config/herdr/plugins.json` contains `manifest_path`/`plugin_root` entries that are absolute paths under this machine's home directory (e.g. `resume-globally` under `~/Applications/plugins/`). On a new machine, either adjust those paths to match the new username/layout or reinstall the plugin there and let Herdr regenerate its own entry.

If `~/.config/opencode/opencode.json` already exists, merge it manually instead of overwriting it. Preserve existing providers, agents, permissions, and MCP servers, then add the notifier plugin entry if missing.

If `~/.zshrc` already exists, merge it manually instead of overwriting it. Preserve local PATH entries, language/runtime managers, aliases, and machine-specific CLI setup.

## Zen Browser

Install the Mac's portable Zen settings on Omarchy/Linux or another Mac after starting Zen once and quitting it:

```sh
python3 scripts/install-zen.py --dry-run
python3 scripts/install-zen.py
```

This backs up existing files, merges a managed preferences block and custom shortcuts, and preserves account/session data. See [the Zen setup notes](home/.config/zen/README.md) for profile selection, extension installation, the Hacker News Live Folder, and rollback. Apple's iCloud Passwords integration is Mac-only; configure a separate password manager on Omarchy. Built-in password saving remains disabled as on the source Mac.

## Pi Uncensored Boss mode

In a T3 Code thread using Pi, run `/uncensored-boss` to show the 👑 Uncensored Boss
badge above the composer and prefix the task title with 👑 in the sidebar. Run
`/uncensored-boss off` to remove both indicators or
`/uncensored-boss status` to check the current state. Pi saves the setting
once the session has a conversation.

While enabled, Pi considers handing substantial coding work to Claude Opus 5.5
or Antigravity Gemini 4 Neon. It prefers the idle provider with more remaining quota
when comparable figures are available and uses Claude first when quota is
unknown. Codex GPT-6.1-Sol is the fallback when both preferred targets are busy or
unavailable. Pi checks the results and handles small tasks directly.

After installing the extension, use **Settings → Providers → Refresh provider
status** in T3 Code to refresh slash-command discovery. Select Pi in the composer
and type `/uncensored-boss`. Start a fresh Pi session if the existing session was
started before the extension was installed.

## Zed

To install the exported settings, panel placement, keymap preset, extension list, and all eight custom themes on the new Mac:

```sh
sh scripts/install-zed.sh
```

This replaces Zed's settings after backing up any existing configuration beside `~/.config/zed` (or under `XDG_CONFIG_HOME` if set). Custom keymaps and other existing files are left intact. Quit Zed before installing, then reopen it. This is a portable configuration export, not a session migration: open tabs, split arrangements, window positions, project history, and conversations are not included. Project-specific `.zed/settings.json` files must travel with their projects. The model selection is copied as-is and may require a currently available model on the new Mac.

Backed up from a macOS machine: `home/.config/zed/settings.json` and `home/.config/zed/themes/`. There is no custom keymap or snippets file, so none is stored.

> **Security warning:** these copied settings permit unsandboxed commands. `agent.sandbox_permissions.allow_unsandboxed` is `true`, and the agent `terminal` tool defaults to `allow` (with `git` commands also always allowed), so the Zed agent can run shell commands without prompting. Review these values before applying, and tighten them on machines or projects you do not fully trust.

Apply on a new machine without overwriting anything (`cp -n` skips existing files):

```sh
mkdir -p ~/.config/zed/themes
cp -n home/.config/zed/themes/*.json ~/.config/zed/themes/
# Only if ~/.config/zed/settings.json does not exist yet:
cp -n home/.config/zed/settings.json ~/.config/zed/settings.json
```

If `~/.config/zed/settings.json` already exists, merge it manually instead of overwriting it. Zed reloads settings automatically.

Not included on purpose, add these per machine:

- `context_servers` GitHub MCP server: its `github_personal_access_token` was removed. Create a new token on the new machine and add the `mcp-server-github` entry through Zed's agent panel settings.
- `ssh_connections`: LAN hosts, usernames, and remote project paths are machine-specific.
- `language_models.openai_compatible` "LM Studio": the `api_url` points to a LAN IP. Re-add with the new machine's LM Studio address.
- `settings_backup.json`, `prompts/` database, extensions, and caches: runtime/machine state.

Per-machine setup that this repo does not provide:

- External agent binaries and auth: `agent_servers` lists `pi-acp`, `opencode`, `codex-acp`, and `claude-acp` as registry agents, which Zed downloads itself, but the tools behind them (opencode, Codex, Claude Code, pi) and their logins or API keys must be installed and signed in on each machine. `agent.default_model` uses the `openai-subscribed` provider, which needs its own sign-in.
- Fonts: no font files are stored here. Zed uses its defaults unless the settings name a font; install any custom font on the new machine.

Extensions installed on the source machine (from `~/Library/Application Support/Zed/extensions/installed`, IDs only):

`catppuccin-icons`, `dockerfile`, `html`, `ktrz-monokai`, `log`, `mcp-server-github`, `monokai-og`, `monokai-pro-ce`

`settings.json` declares them in `auto_install_extensions`, so Zed installs them on first launch. Extension code itself is not stored here. The icon theme "Catppuccin Macchiato" needs `catppuccin-icons`. The files in `themes/` are plain theme files that need no extension; the active dark theme is "One Dark Pro". `mcp-server-github` also needs a new GitHub token (see above).

AI maintenance notes:

- Never copy `~/.config/zed/settings.json` into this repo without removing tokens, API keys, `ssh_connections`, and LAN URLs first.
- Zed settings are JSONC (comments and trailing commas allowed).

## Stats (menu bar system monitor)

[Stats](https://github.com/exelban/stats) shows CPU, RAM, SSD, and network usage in the menu bar. Its preferences are stored as `home/Library/Preferences/eu.exelban.Stats.plist`, exported with `defaults export eu.exelban.Stats` (a per-disk UUID entry was removed because it is machine-specific).

Apply on a new machine:

```sh
brew install --cask stats
# Open Stats once, then quit it so it does not overwrite the import:
osascript -e 'quit app "Stats"'
defaults import eu.exelban.Stats home/Library/Preferences/eu.exelban.Stats.plist
killall cfprefsd
open -a Stats
```

Re-export after changing settings:

```sh
defaults export eu.exelban.Stats home/Library/Preferences/eu.exelban.Stats.plist
plutil -convert xml1 home/Library/Preferences/eu.exelban.Stats.plist
```

Then remove any `<UUID>_details` keys (disk-specific) before committing.

## SessionWatcher (menu bar AI usage monitor)

No longer used since 7 Dec 2026 (replaced by HowMuchLeft, ~/Projects/Personal/howmuchleft). Kept for reference.

SessionWatcher shows Claude, Codex, and Cursor usage limits in the menu bar. Its portable preferences are stored as `home/Library/Preferences/com.sessionwatcher.app.plist`. The notable setting is `SW.showRemainingPercentage` = `true` ("Show remaining % instead of used" in Settings > General), plus the menu bar display modes and enabled providers.

Not included on purpose: the license key/email/plan, machine IDs, rollout and validation state, usage history and deadlines, and the menu bar position. Sign in and activate the license on the new Mac instead.

Apply on a new machine:

```sh
# Install SessionWatcher, open it once, then quit it so it does not overwrite the import:
osascript -e 'quit app "SessionWatcher"'
defaults import com.sessionwatcher.app home/Library/Preferences/com.sessionwatcher.app.plist
killall cfprefsd
open -a SessionWatcher
```

`defaults import` replaces the whole domain, so import before activating the license, or use `defaults write com.sessionwatcher.app SW.showRemainingPercentage -bool true` on an already-activated install.

AI maintenance notes:

- Never export `com.sessionwatcher.app` into this repo without deleting every `SW.license*` key, machine/rollout IDs, and runtime state first.

## zsh Autocomplete

### Full Terminal Migration

The source Mac uses Oh My Zsh with the built-in `git` plugin and Powerlevel10k as the final active prompt. The export includes `.zshrc`, `.zprofile`, `.p10k.zsh`, the fallback Starship configuration, and the active Terminal.app `Homebrew` profile's colors/font settings. It excludes shell history, credentials, signing-key paths, and caches. The original Mac is not modified.

On the new Mac, install Homebrew first if needed, then run from this repository:

```sh
sh scripts/install-terminal.sh
```

The installer installs Homebrew dependencies and fetches Oh My Zsh and Powerlevel10k from their official repositories if absent. Existing shell settings are backed up into `~/terminal-settings-backup.*` before replacement. Review and merge any new-Mac-only configuration from that backup. Developer tools such as nvm, Bun, pnpm, and agent CLIs, and their logins, must be installed separately. The existing `agent` and `cursor agent` wrappers enable auto-approval; review them before use.

For configuration-only installation without downloads, use `sh scripts/install-terminal.sh --config-only`. To restore, copy backed-up files to their original locations; the backed-up `starship.toml` belongs in `~/.config/`.

In Terminal Settings > Profiles, use the action menu's **Import** to select `terminal/Homebrew.terminal`, then set the imported profile as **Default** and open a new window. Importing can create a second profile with the same name; select the imported one. If glyphs look wrong, select the installed **MesloLGS Nerd Font**. The original font is recorded in the profile but its font file is not bundled. Starship initializes only when Powerlevel10k is missing.

The zsh config keeps the existing Ghostty -> tmux -> zsh stack and adds lightweight autocomplete without switching shells.

Install dependencies on a new machine:

```sh
brew install zsh-autosuggestions fzf-tab
```

Required `~/.zshrc` lines, loaded after `source $ZSH/oh-my-zsh.sh`:

```zsh
# Autocomplete enhancements for zsh/tmux/Ghostty.
source /opt/homebrew/opt/fzf-tab/share/fzf-tab/fzf-tab.zsh
source /opt/homebrew/share/zsh-autosuggestions/zsh-autosuggestions.zsh
```

Behavior:

- `zsh-autosuggestions` shows gray inline suggestions from shell history.
- `fzf-tab` replaces plain tab completion with an interactive fuzzy completion menu.

After applying changes, reload zsh or restart tmux:

```sh
source ~/.zshrc
tmux kill-server
```

AI maintenance notes:

- Keep the autocomplete source lines after oh-my-zsh loads.
- Do not replace an existing `~/.zshrc` blindly on another machine; merge the autocomplete block and Homebrew PATH setup only if needed.
- On Apple Silicon Homebrew, the paths above use `/opt/homebrew`. On Intel Homebrew, adjust paths to `/usr/local` or prefer `$(brew --prefix)` when editing manually.

## tmux Plugin

The tmux config uses the Catppuccin theme from this path:

```sh
~/.config/tmux/plugins/catppuccin/tmux/catppuccin.tmux
```

The config sources Catppuccin's `.conf` files directly instead of using `run ~/.config/tmux/plugins/catppuccin/tmux/catppuccin.tmux`. This avoids tmux server PATH issues where the plugin script cannot find the Homebrew `tmux` binary.

Install it on the new machine with:

```sh
mkdir -p ~/.config/tmux/plugins/catppuccin
git clone https://github.com/catppuccin/tmux ~/.config/tmux/plugins/catppuccin/tmux
```

Then reload tmux:

```sh
tmux source-file ~/.tmux.conf
```

Or fully restart tmux if it is already running.

## Ghostty

After copying `home/.config/ghostty` to `~/.config/ghostty`, restart Ghostty so it loads the config.

Ghostty intentionally starts a normal shell. Start tmux manually when wanted:

```sh
tmux new-session -A -s main
```

The Ghostty config keeps only terminal-specific behavior, such as the tmux prefix key helper:

```ini
keybind = super+k=text:\x00
```

AI maintenance notes:

- Do not add a Ghostty `command = tmux ...` auto-start line unless the user explicitly asks for that behavior again.
- Keep tmux theme and behavior in `.tmux.conf`, not in Ghostty config.
- To enter the preferred tmux session manually, use `tmux new-session -A -s main`.

## Herdr

After copying `home/.config/herdr` to `~/.config/herdr`, reload a running Herdr server:

```sh
herdr server reload-config
```

The Herdr config uses the Dracula theme, persists pane history, and uses these keybindings:

- `Ctrl+Space` enters prefix mode.
- `Command+B` toggles the sidebar directly.

## Hermes

`scripts/install-hermes-orchestrator.sh` installs a selectable Hermes personality plus the `hermes-herdr-orchestrator` skill without replacing the rest of `~/.hermes/config.yaml`.

```sh
./scripts/install-hermes-orchestrator.sh
```

To install it into a named Hermes profile instead of the default profile:

```sh
./scripts/install-hermes-orchestrator.sh profile-name
```

Inside Hermes, toggle the mode with:

```text
/personality orchestrator
/personality none
```

When active, Hermes stays in the coordinator pane and uses existing visible Herdr sibling panes as developer and reviewer. It does not create, close, resize, restart, or reconfigure panes or their agents.

## Claude Code

`home/.claude/settings.json` sets:

- `permissions.defaultMode = "bypassPermissions"` and `skipDangerousModePermissionPrompt = true` - Claude Code runs tool calls without an approval prompt on this machine
- A `SessionStart` hook chain (`herdr-agent-state.sh session`, then `orchestrator-session-start.sh`)
- A `statusLine` command (`orchestrator-statusline.sh`) that shows model/dir info plus an orchestrator badge
- `spinnerVerbs`, `autoUpdatesChannel`, `tui`, `theme`, `shiftEnterKeyBindingInstalled` cosmetic/behavior tweaks
- `cleanupPeriodDays = 3650` - keeps session files for 10 years (the default deletes them after 30 days)

`~/.claude/settings.local.json` (allows `Bash(ssh:*)` on this machine) is intentionally not tracked — it's excluded by this machine's global gitignore (`**/.claude/settings.local.json`) since it's meant to stay local, not synced.

### Orchestrator mode

`home/.claude/commands/orchestrator.md` implements the `/orchestrator on|off|status` command. It toggles a per-project state file at `~/.claude/orchestrator-state/<sha256(cwd)>.json` and, once active, delegates implementation/review to existing sibling Herdr panes (leftmost sibling = dev, next = reviewer) without ever creating, closing, or reconfiguring panes or agents.

- `home/.claude/hooks/orchestrator-session-start.sh` - re-injects the orchestrator contract as SessionStart context after `/clear`/compact/resume for a project where orchestrator mode is active; clears the `active` flag on a genuine cold "startup" instead of resurrecting it
- `home/.claude/scripts/orchestrator-statusline.sh` - draws the `🎭 ORCHESTRATOR (dev:x review:y)` statusline badge, but only in the saved coordinator pane

Not backed up: `home/.claude/hooks/herdr-agent-state.sh` (and its opencode counterpart) — these are installed and overwritten by Herdr's own integration on setup, not hand-authored config.

On a new machine, orchestrator mode still needs Herdr running with `HERDR_ENV`, `HERDR_SOCKET_PATH`, and `HERDR_PANE_ID` set in the pane for pane adoption/delegation to work; the command/hooks/statusline alone don't require it just to toggle on/off/status.

T3 Code crew skills are documented under [Skills](#skills); install with `./scripts/install-skills.sh`.

## pi Orchestrator

`home/.pi/agent/extensions/orchestrator.ts` adds a `/orchestrator on|off|status` command to the [pi](https://github.com/earendil-works/pi) coding agent. It is a single-file pi extension, so there is no separate skill: pi loads `~/.pi/agent/extensions/*.ts` on startup, and `/reload` picks up changes in a running session.

What it loads and does:

- Registers the `/orchestrator` command (no argument means `on`).
- Reads and writes the same per-project state file as Claude Code and opencode: `~/.claude/orchestrator-state/<sha256(cwd)>.json`. `/orchestrator status` therefore agrees across all three harnesses.
- While active, on every turn it appends the delegation contract (leftmost sibling Herdr pane = dev, next = reviewer, never create/close/resize panes or agents) plus the live Herdr layout to pi's system prompt, and shows a `🎭 ORCHESTRATOR` badge in the coordinator pane.
- The live layout comes from `home/.claude/scripts/herdr-layout-context.py`, which the extension runs with `python3` at `~/.claude/scripts/herdr-layout-context.py`. It is only invoked when `HERDR_ENV=1`.

Install on a new machine (the generic apply steps above already copy `home/.claude/scripts/`):

```sh
mkdir -p ~/.pi/agent/extensions
cp -n home/.pi/agent/extensions/orchestrator.ts ~/.pi/agent/extensions/
cp -n home/.claude/scripts/herdr-layout-context.py ~/.claude/scripts/
```

Then start pi inside a Herdr pane and run `/orchestrator on`. Dependencies: pi itself, Herdr (`herdr` on `PATH`; `HERDR_ENV`, `HERDR_PANE_ID` set in the pane), `python3`, and a writable `~/.claude/`. The extension only uses Node built-ins and a type-only import, so it needs no `npm install`. The paths use `os.homedir()`, so nothing is machine-specific.

Not backed up on purpose (machine-specific, credentials, or runtime state): `~/.pi/agent/auth.json`, `models.json`, `models-store.json`, `settings.json` (contains a device id, package list, and project trust choices), `trust.json`, `sessions/`, `npm/`, `bin/`, and the other local extensions (`herdr-boss`, `subagent`, `herdr-agent-state`, `compact-via-openai`). Configure provider login and models on each machine with `/login` and `/model`.

Security notes:

- pi extensions run inside the pi process with your full user permissions and pi has no built-in sandbox or per-tool approval. Read `orchestrator.ts` before installing it; it only spawns `python3` on a fixed path (no shell, 5 s timeout, output ignored on failure) and writes the state JSON under `~/.claude/orchestrator-state/`.
- The injected text is the static contract plus pane IDs and agent names/status from Herdr. It does not include pane contents or terminal titles. Delegation goes through `herdr agent prompt`, so each dev/reviewer pane keeps whatever permissions its own agent has.
- The state file is plain JSON keyed by a hash of the project path; anyone who can write it can turn orchestrator mode on or off for that project. `/orchestrator status` prints its contents.
- The author's pi runs with `defaultProjectTrust: "always"`, which loads project `.pi` extensions, skills, and settings without prompting. That is deliberately not copied here. Keep pi's default (`ask`) on machines or folders you do not fully trust.
- The contract tells the coordinator not to read `credentials.json`, commit, push, or approve destructive actions without explicit authorization. It is an instruction to the model, not an enforced boundary.

## opencode Custom Agents

`home/.config/opencode/agents/` holds custom agent definitions used with opencode:

- `orchestrator.md` - primary agent that delegates implementation/review across existing Herdr panes without creating, closing, or reconfiguring them
- `sysadmin.md` - subagent for shell/service/network/server diagnostics with a safety-first, smallest-safe-change approach
- `local-qwen.md` - agent that runs `lmstudio/qwen3.6-35b-a3b-mlx` through LM Studio for implementation and debugging

Start opencode in orchestrator mode with the `opencode --agents` shell function defined in `.zshrc` (runs `opencode --agent orchestrator`).

## opencode Notifier

The opencode config installs `@mohak34/opencode-notifier@latest` globally. It plays a sound and shows a macOS notification when opencode needs attention or finishes work.

Important files:

- `home/.config/opencode/opencode.json` - registers the opencode plugin and LM Studio provider
- `home/.config/opencode/opencode-notifier.json` - enables sound/notifications for `permission`, `complete`, `question`, `error`, and `plan_exit`

This setup intentionally does not use Ghostty OSC notifications. It relies on the notifier plugin's default macOS notification path, which is simpler and works when opencode is running inside tmux from Ghostty.

After copying these files, restart opencode. opencode loads config and plugins only on startup.

Test prompts inside opencode:

```text
say hello and stop
```

```text
ask me which color I prefer using the question tool
```

AI maintenance notes:

- Do not remove existing `provider`, `agent`, `permission`, `mcp`, or `plugin` entries when restoring on another machine.
- If another `plugin` array already exists, append `@mohak34/opencode-notifier@latest` rather than replacing the array.
- If using Ghostty OSC notifications later, add `"notificationSystem": "ghostty"` to `opencode-notifier.json` and enable tmux passthrough with `set -g allow-passthrough on`.
