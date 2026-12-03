#!/usr/bin/env python3
"""Install the portable Zen preferences without copying a browser profile."""
import argparse
import configparser
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

SOURCE = Path(__file__).resolve().parents[1] / 'home/.config/zen'
BEGIN = '// BEGIN my-global-settings Zen preferences'
END = '// END my-global-settings Zen preferences'


def default_profile():
    if sys.platform == 'darwin':
        roots = [Path.home() / 'Library/Application Support/zen']
    else:
        roots = [Path.home() / '.zen',
                 Path.home() / '.var/app/app.zen_browser.zen/.zen',
                 Path(os.environ.get('XDG_CONFIG_HOME', Path.home() / '.config')) / 'zen']
    candidates = []
    for root in roots:
        ini = root / 'profiles.ini'
        if not ini.is_file():
            continue
        cfg = configparser.ConfigParser(interpolation=None)
        cfg.read(ini)
        installed = [cfg[s]['Default'] for s in cfg.sections()
                     if s.startswith('Install') and cfg[s].get('Default')]
        if len(set(installed)) > 1:
            raise ValueError(f'Multiple installation defaults in {ini}; use --profile.')
        if installed:
            candidate = Path(installed[0]).expanduser()
            candidates.append(candidate if candidate.is_absolute() else root / candidate)
            continue
        profiles = [s for s in cfg.sections() if s.startswith('Profile')]
        selected = [s for s in profiles if cfg[s].get('Default') == '1']
        if not selected and len(profiles) == 1:
            selected = profiles
        if len(selected) != 1:
            raise ValueError(f'Ambiguous profiles in {ini}; use --profile.')
        section = cfg[selected[0]]
        candidate = Path(section['Path']).expanduser()
        candidates.append(root / candidate if section.get('IsRelative', '1') == '1' else candidate)
    candidates = list(dict.fromkeys(p.resolve() for p in candidates))
    if len(candidates) != 1:
        raise ValueError('Start Zen once, quit it, then use --profile /path/to/profile if needed.')
    return candidates[0]


def atomic_write(path, text):
    fd, temporary = tempfile.mkstemp(prefix='.' + path.name + '.', dir=path.parent)
    try:
        with os.fdopen(fd, 'w') as stream:
            stream.write(text)
        os.replace(temporary, path)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--profile', type=Path, help='Existing Zen profile directory')
    parser.add_argument('--dry-run', action='store_true', help='Show changes without writing')
    args = parser.parse_args()
    profile = (args.profile.expanduser().resolve() if args.profile else default_profile())
    if not profile.is_dir() or not (profile / 'prefs.js').is_file():
        raise ValueError(f'Not an initialized Zen profile: {profile}')
    # Refuse writes while any Zen instance can overwrite the profile files.
    for name in ('zen', 'zen-bin'):
        result = subprocess.run(['pgrep', '-x', name], stdout=subprocess.DEVNULL, check=False)
        if result.returncode not in (0, 1):
            raise ValueError('Could not check running processes; no files changed.')
        if result.returncode == 0 and not args.dry_run:
            raise ValueError('Quit Zen completely before installing. No files changed.')
    target = profile / 'user.js'
    old = target.read_text() if target.exists() else ''
    if old.count(BEGIN) != old.count(END) or old.count(BEGIN) > 1:
        raise ValueError('Malformed managed block in user.js; no files changed.')
    block = BEGIN + '\n' + (SOURCE / 'user.js').read_text() + END
    if BEGIN in old:
        start = old.index(BEGIN)
        end = old.index(END) + len(END)
        if end < start:
            raise ValueError('Malformed managed block in user.js; no files changed.')
        merged = old[:start] + block + old[end:]
    else:
        merged = old + ('\n' if old and not old.endswith('\n') else '') + block + '\n'
    keyfile = profile / 'customKeys.json'
    keys = json.loads(keyfile.read_text()) if keyfile.exists() else {}
    if not isinstance(keys, dict):
        raise ValueError('Existing customKeys.json is not an object; no files changed.')
    keys.update(json.loads((SOURCE / 'customKeys.json').read_text()))
    changes = {target: merged, keyfile: json.dumps(keys, indent=2) + '\n'}
    changes = {p: text for p, text in changes.items() if not p.exists() or p.read_text() != text}
    print(f'Zen profile: {profile}')
    if not changes:
        print('Portable settings are already installed.')
        return
    print('Files to update: ' + ', '.join(p.name for p in changes))
    if args.dry_run:
        print('Dry run: no files changed.')
        return
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    backup = Path(tempfile.mkdtemp(prefix=f'zen-settings-{stamp}-', dir=profile.parent))
    # Record absence as well as contents so rollback also works on fresh profiles.
    manifest = {p.name: p.exists() for p in changes}
    for path in changes:
        if path.exists():
            shutil.copy2(path, backup / path.name)
    (backup / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    for path, text in changes.items():
        atomic_write(path, text)
    print(f'Backup: {backup}')
    print('Installed. Start Zen; install extensions and recreate the feed using home/.config/zen/README.md.')


if __name__ == '__main__':
    try:
        main()
    except (ValueError, OSError, KeyError, configparser.Error) as error:
        sys.exit(str(error))
