#!/usr/bin/env bash
# Installs every skill under skills/ into Claude Code, Codex, Antigravity (Gemini), and pi as
# symlinks to this repo (edits are live everywhere). Idempotent.
#
# Usage:
#   ./scripts/install-skills.sh              # symlink (default)
#   ./scripts/install-skills.sh --copy       # copy instead of symlink (all harnesses)
#   ./scripts/install-skills.sh --copy pi    # copy only for pi (repeat for multiple apps)
set -euo pipefail

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
skills_src="$repo_root/skills"
date_stamp=$(date +%Y%m%d-%H%M%S)

use_copy_all=false
copy_apps=()

for arg in "$@"; do
  case "$arg" in
    --copy)
      use_copy_all=true
      ;;
    claude|codex|antigravity|pi)
      copy_apps+=("$arg")
      ;;
    -h|--help)
      sed -n '1,12p' "$0"
      exit 0
      ;;
    *)
      printf 'Unknown argument: %s\n' "$arg" >&2
      exit 1
      ;;
  esac
done

should_copy() {
  local app=$1
  if $use_copy_all; then
    return 0
  fi
  if [[ ${#copy_apps[@]} -gt 0 ]]; then
    local a
    for a in "${copy_apps[@]}"; do
      if [[ "$a" == "$app" ]]; then
        return 0
      fi
    done
  fi
  return 1
}

harness_dir() {
  case "$1" in
    claude) printf '%s' ".claude/skills" ;;
    codex)  printf '%s' ".codex/skills" ;;
    antigravity) printf '%s' ".gemini/config/skills" ;;
    pi)     printf '%s' ".pi/agent/skills" ;;
    *)      return 1 ;;
  esac
}

resolve_path() {
  local p=$1
  if [[ -d "$p" ]]; then
    (cd "$p" && pwd -P)
  else
    printf '%s' "$p"
  fi
}

# Backups go OUTSIDE the skills folders: a backup left next to the live skill
# still holds a SKILL.md, and every app would list the command twice.
backup_if_exists() {
  local dest=$1
  if [[ -e "$dest" || -L "$dest" ]]; then
    local rel=${dest#"$HOME"/}
    local backup="$HOME/.skill-backups/${date_stamp}/${rel}"
    mkdir -p "$(dirname "$backup")"
    mv "$dest" "$backup"
    printf 'Backed up %s -> %s\n' "$dest" "$backup"
  fi
}

already_points_at_src() {
  local dest=$1
  local src=$2
  [[ -L "$dest" ]] || return 1
  local target resolved_dest resolved_src
  target=$(readlink "$dest")
  resolved_src=$(resolve_path "$src")
  if [[ "$target" == "$src" ]]; then
    return 0
  fi
  resolved_dest=$(resolve_path "$dest")
  [[ "$resolved_dest" == "$resolved_src" ]]
}

install_skill() {
  local app=$1
  local skill_name=$2
  local rel
  rel=$(harness_dir "$app")
  local src="$skills_src/$skill_name"
  local dest="$HOME/$rel/$skill_name"

  if [[ ! -d "$src" ]]; then
    printf 'Skip missing source: %s\n' "$src" >&2
    return 0
  fi

  mkdir -p "$HOME/$rel"

  if already_points_at_src "$dest" "$src"; then
    printf 'Already linked: %s -> %s\n' "$dest" "$(readlink "$dest")"
    return 0
  fi

  if should_copy "$app"; then
    backup_if_exists "$dest"
    mkdir -p "$dest"
    cp -R "$src/." "$dest/"
    printf 'Copied %s -> %s\n' "$src" "$dest"
    return 0
  fi

  backup_if_exists "$dest"
  ln -s "$src" "$dest"
  printf 'Linked %s -> %s\n' "$dest" "$src"
}

if [[ ! -d "$skills_src" ]]; then
  printf 'No skills/ directory at %s\n' "$skills_src" >&2
  exit 1
fi

found=0
for skill_path in "$skills_src"/*/; do
  [[ -d "$skill_path" ]] || continue
  found=1
  skill_name=$(basename "$skill_path")
  for app in claude codex antigravity pi; do
    install_skill "$app" "$skill_name"
  done
done

if [[ "$found" -eq 0 ]]; then
  printf 'No skill folders under %s\n' "$skills_src" >&2
  exit 1
fi

printf '\nSkills installed. Restart T3 Code once if it was already running.\n\nInvoke:\n'
printf '  t3-crew / t3-crew-default:\n'
printf '    Claude  /t3-crew  /t3-crew-default    Codex  $t3-crew  $t3-crew-default\n'
printf '    Antigravity  /t3-crew  /t3-crew-default    pi     /skill:t3-crew  /skill:t3-crew-default\n'
printf '  council:\n'
printf '    Claude  /council    Codex  $council    Antigravity  /council    pi  /skill:council\n'
printf '  Workflow: /ship in any app thread, /improve in HQ. Codex: $ship and $improve.\n'
printf '  New app or domain: /new-app. Codex: $new-app.\n'
printf '  Reports: /growth all 7 and /automation-health in HQ. Codex also accepts $growth and $automation-health.\n'
