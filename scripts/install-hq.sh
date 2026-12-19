#!/usr/bin/env bash
# Sets up the HQ folder: the T3 Code project for the HQ front-door thread.
# CLAUDE.md is symlinked to this repo so the contract stays versioned.
# The memory files (profile, projects, ledger, proposals) are copied from templates only
# when missing, so re-running never overwrites what HQ has learned.
# Usage: ./scripts/install-hq.sh [hq-dir]   (default ~/Projects/Personal/hq)
set -euo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
hq_dir=${1:-"$HOME/Projects/Personal/hq"}

mkdir -p "$hq_dir"
ln -sfn "$repo_root/hq/CLAUDE.md" "$hq_dir/CLAUDE.md"
printf 'Linked %s/CLAUDE.md\n' "$hq_dir"

mkdir -p "$hq_dir/history"

for f in profile.md projects.md ledger.md proposals.md; do
  if [ -e "$hq_dir/$f" ]; then
    printf 'Kept   %s/%s\n' "$hq_dir" "$f"
  else
    cp "$repo_root/hq/templates/$f" "$hq_dir/$f"
    printf 'Added  %s/%s\n' "$hq_dir" "$f"
  fi
done

printf '\nNext: add %s as a T3 Code project, pin it, and start a thread titled "🏛️ HQ".\n' "$hq_dir"
