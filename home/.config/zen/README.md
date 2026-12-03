# Zen Browser

Portable export from Zen 1.25b on macOS, captured 2026-12-03. Use a matching or newer Zen release. This is a settings export; existing tabs, workspaces, bookmarks, accounts and saved passwords stay on the destination machine.

## Install on Omarchy / Linux or macOS

Start Zen once to create a profile, then quit it completely. Run from this repository:

```sh
python3 scripts/install-zen.py --dry-run
python3 scripts/install-zen.py
```

The installer checks macOS, native Linux (`~/.zen`), Flatpak and XDG profile locations. It uses the installation's default profile from `profiles.ini` ahead of the generic profile default. If there are multiple installations, choose explicitly:

```sh
python3 scripts/install-zen.py --profile "$HOME/.zen/your-profile-directory" --dry-run
python3 scripts/install-zen.py --profile "$HOME/.zen/your-profile-directory"
```

Python 3 and `pgrep` are required (available on macOS and normal Omarchy installations). No administrator access is needed. The script does not install Zen, change the default browser, or restart a running browser.

The installer merges a marked block into `user.js` and merges the exported shortcuts into `customKeys.json`. Other shortcuts and text outside the managed block are retained. The exported toolbar arrangement replaces the destination toolbar arrangement. Existing files are backed up to a newly created `zen-settings-<timestamp>-*` directory beside the profile; `manifest.json` records files that did not previously exist. Re-running with the same settings makes no changes. `user.js` reapplies these preferences every startup; edit the managed block or the repo export if a preference should change permanently.

## Included

- System theme, standard tracking protection, bookmarks toolbar on new tabs, and sidebar behavior.
- Compact mode disabled at startup, original new-tab behavior, and continue where left off.
- Toolbar placements, excluding the Mac-only iCloud Passwords button.
- Custom shortcuts: `accel+N` creates a tab; `accel+Alt+L` toggles the Library. `accel` maps to Command on macOS and Ctrl on Linux. Empty overrides are retained as stored by Zen.
- Built-in password saving disabled and device authentication enabled for password management on supported systems. This does not create a Primary Password or authenticate each autofill.

`zen-themes.json` and `chrome/zen-themes.css` were empty on the source Mac, so there is no custom theme payload to install.

## Extensions and passwords

`extensions.json` is an inventory with installation links, not a Zen runtime file. Install **uBlock Origin** from its linked Mozilla Add-ons listing. Extension code, private settings and extension storage are not copied.

**iCloud Passwords is Mac-only here. It cannot provide Apple Passwords autofill on Omarchy/Linux.** Install it separately on another supported Mac and pair locally. On Omarchy, configure a Linux-compatible password manager separately. Until you do, built-in saving is disabled and there is no migrated password vault. To deliberately use Zen's own manager instead, remove the `signon.rememberSignons` preference from the managed `user.js` block and enable saving in Zen settings; set a strong Primary Password locally. Never commit password exports or profile encryption keys.

## Hacker News Live Folder

The source Mac has the official HN front-page RSS feed, refreshed every 30 minutes, with a limit of 10 items and no time-range cutoff. `live-folders.json` records those settings in readable form; it is not a Zen runtime file.

Recreate this folder in Zen: **+ → Live Folder → RSS Feed**, enter `https://news.ycombinator.com/rss`, then set the refresh interval and item limit in **Live Folder Options**. Each feed item appears as its own tab. This feed follows the ranked front page, rather than every newest submission.

The live-folder runtime file references folder IDs in Zen's session store. Copying it alone does not recreate the sidebar folder reliably; copying the session would publish open tabs and browsing state. Therefore the folder is recreated in the UI rather than importing a session.

## Excluded

Passwords, `key4.db`, `logins*`, cookies, history, bookmarks, saved forms/cards, Sync credentials, account identifiers, site permissions, device IDs, extension storage, workspace IDs, tab/session data, migration flags, and machine-specific paths. Sign into Mozilla Sync separately if wanted. The Primary Password is local to each profile and is never exported.

## Roll back

Quit Zen. Restore the backed-up `user.js` and `customKeys.json` to the profile; if `manifest.json` says a file did not exist, remove the file created by the installer instead. Preferences already loaded from `user.js` also persist in `prefs.js`: restore their previous values in `about:config` (or reset values that were previously defaults). Restoring `user.js` alone stops reapplying them but does not reset those persisted values. Shortcut rollback takes effect at the next launch.
