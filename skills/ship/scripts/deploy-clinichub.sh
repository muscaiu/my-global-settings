#!/usr/bin/env bash
# Deploys a commit of origin/main to ClinicHub production (.13, pm2). Pushing main does not deploy.
#   deploy-clinichub.sh            dry run: list the files that would change
#   deploy-clinichub.sh --apply    copy, build, restart and check the live sites
#   deploy-clinichub.sh --rollback put the previous build back
set -euo pipefail
REPO="$HOME/Projects/Personal/clinichub"; HOST=10.0.0.13; DIR=projects/clinichub
MODE="${1:---dry-run}"
case "$MODE" in --dry-run|--apply|--rollback) ;; *) sed -n 2,6p "$0"; exit 1;; esac
SSH=(ssh -oBatchMode=yes -oConnectTimeout=5 "$HOST")

check() {
  local bad=0 code u
  for u in https://clinichub.ro/ro https://clinichub.ro/en https://app.clinichub.ro/login; do
    code=$(curl -sL -m 20 -o /dev/null -w '%{http_code}' "$u" || true); echo "$code $u"; [ "$code" = 200 ] || bad=1
  done
  return $bad
}

if [ "$MODE" = --rollback ]; then
  "${SSH[@]}" 'bash -s' <<'R'
set -euo pipefail
export PATH=$HOME/.npm-global/bin:$HOME/.local/bin:$PATH; cd ~/projects/clinichub
for x in app web; do test -f ~/clinichub-rollback/$x/.next/BUILD_ID; done
for x in app web; do rsync -a --delete ~/clinichub-rollback/$x/.next/ apps/$x/.next/; done
cp ~/clinichub-rollback/REVISION REVISION; pm2 restart clinichub-app clinichub-web >/dev/null; sleep 6; echo "Back on $(cat REVISION)"
R
  check; exit
fi

git -C "$REPO" fetch -q origin main
REV=$(git -C "$REPO" rev-parse --short origin/main); LIVE=$("${SSH[@]}" "cat $DIR/REVISION")
echo "live $LIVE -> main $REV"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
git -C "$REPO" archive origin/main apps/app apps/web | tar -x -C "$TMP"

if git -C "$REPO" cat-file -e "$LIVE^{commit}" 2>/dev/null; then
  # Only installed packages matter here; a new npm script in package.json is fine.
  deps() { for f in package.json apps/app/package.json apps/web/package.json; do git -C "$REPO" show "$1:$f" | python3 -c 'import json,sys; d=json.load(sys.stdin); print(json.dumps([d.get(k) for k in ("dependencies","devDependencies","optionalDependencies","pnpm")],sort_keys=True))'; done; }
  if ! git -C "$REPO" diff --quiet "$LIVE" origin/main -- pnpm-lock.yaml pnpm-workspace.yaml || [ "$(deps "$LIVE")" != "$(deps origin/main)" ]; then
    echo "STOP: dependencies changed. This script does not install packages; handle that on .13 first."
    [ "$MODE" = --dry-run ] || exit 1
  fi
  echo "Files removed from git since the live version (left on .13, remove by hand if they matter):"
  git -C "$REPO" diff --name-only --diff-filter=D "$LIVE" origin/main -- apps/app apps/web
else
  echo "STOP: the live commit $LIVE is not in this repo, so dependency changes can't be checked."
  [ "$MODE" = --dry-run ] || exit 1
fi

OPTS=(-rc --exclude node_modules --exclude .next --exclude '.env*')
[ "$MODE" = --apply ] || OPTS+=(-ni)
for x in app web; do rsync "${OPTS[@]}" -e 'ssh -oBatchMode=yes' "$TMP/apps/$x/" "$HOST:$DIR/apps/$x/"; done
[ "$MODE" = --apply ] || { echo "Dry run only. Nothing changed."; exit 0; }

"${SSH[@]}" "REV=$REV bash -s" <<'R'
set -euo pipefail
export PATH=$HOME/.npm-global/bin:$HOME/.local/bin:$PATH NEXT_TELEMETRY_DISABLED=1; cd ~/projects/clinichub
mkdir -p ~/clinichub-rollback/app/.next ~/clinichub-rollback/web/.next
for x in app web; do rsync -a --delete apps/$x/.next/ ~/clinichub-rollback/$x/.next/; done
cp REVISION ~/clinichub-rollback/REVISION
for x in app web; do (cd apps/$x && node node_modules/next/dist/bin/next build 2>&1 | tail -3); done
echo "$REV" > REVISION; pm2 restart clinichub-app clinichub-web >/dev/null; sleep 6
R
check || { echo "Live check FAILED. Roll back with: $0 --rollback"; exit 1; }
echo "ClinicHub $REV is live."
