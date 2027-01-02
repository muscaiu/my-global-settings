#!/bin/zsh
# Install T3 Code (Nightly) personal frontend overlay + local Ollama spoken rewriter.
# Idempotent: safe to re-run.
#
# - Symlinks home/.t3/personal/{mods.js,sync-frontend.py} into ~/.t3/personal/
# - Installs a LaunchAgent that re-syncs Nightly's bundled UI + mods.js automatically
#   whenever T3 Code (Nightly).app updates or mods.js is edited (never modifies the .app bundle)
# - Links `reviewer-for` (per-thread Reviewer setting from the thread panel) into ~/.local/bin
# - If Ollama is installed, configures a localhost-only LaunchAgent with T3 CORS and pulls the model below
set -euo pipefail

REPO_DIR="${0:A:h:h}"
SRC_DIR="$REPO_DIR/home/.t3/personal"
DEST_DIR="$HOME/.t3/personal"
LAUNCH_AGENTS="$HOME/Library/LaunchAgents"

SYNC_LABEL="com.cris.t3-personal-frontend-sync"
SYNC_PLIST="$LAUNCH_AGENTS/$SYNC_LABEL.plist"

OLLAMA_LABEL="com.cris.t3-ollama"
OLLAMA_PLIST="$LAUNCH_AGENTS/$OLLAMA_LABEL.plist"
OLLAMA_MODEL="gemma4:26b"

REWRITER_LABEL="com.cris.t3-speech-rewriter"
REWRITER_PLIST="$LAUNCH_AGENTS/$REWRITER_LABEL.plist"

mkdir -p "$DEST_DIR" "$LAUNCH_AGENTS"

ln -sfn "$SRC_DIR/mods.js" "$DEST_DIR/mods.js"
ln -sfn "$SRC_DIR/sync-frontend.py" "$DEST_DIR/sync-frontend.py"
ln -sfn "$SRC_DIR/speech-rewriter.py" "$DEST_DIR/speech-rewriter.py"
ln -sfn "$SRC_DIR/t3_reviewers.py" "$DEST_DIR/t3_reviewers.py"
chmod +x "$SRC_DIR/sync-frontend.py" "$SRC_DIR/speech-rewriter.py" "$SRC_DIR/t3_reviewers.py"

# `reviewer-for [threadId]`: per-thread reviewer choice for agents (auto / model id / off)
mkdir -p "$HOME/.local/bin"
ln -sfn "$SRC_DIR/t3_reviewers.py" "$HOME/.local/bin/reviewer-for"

# `say-summary`: short spoken summary for the T3 iPhone app (tokenizers 0.23 breaks pocket-tts)
ln -sfn "$SRC_DIR/say-summary" "$HOME/.local/bin/say-summary"
if command -v uv >/dev/null && ! command -v pocket-tts >/dev/null; then
  uv tool install pocket-tts --with 'tokenizers<0.23'
fi

cat > "$SYNC_PLIST" <<PLIST_EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$SYNC_LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/python3</string>
    <string>$DEST_DIR/sync-frontend.py</string>
  </array>
  <key>WatchPaths</key>
  <array>
    <string>/Applications/T3 Code (Nightly).app</string>
    <string>/Applications/T3 Code (Nightly).app/Contents/Info.plist</string>
    <string>/Applications/T3 Code (Nightly).app/Contents/Resources/app.asar</string>
    <string>$DEST_DIR/mods.js</string>
    <string>$SRC_DIR/mods.js</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>2</integer>
  <key>StandardOutPath</key>
  <string>$DEST_DIR/sync.log</string>
  <key>StandardErrorPath</key>
  <string>$DEST_DIR/sync.log</string>
</dict>
</plist>
PLIST_EOF

reload_agent() {
  local label="$1"
  local plist="$2"
  local domain="gui/$(id -u)"
  launchctl bootout "$domain/$label" 2>/dev/null || true
  for _ in {1..15}; do
    launchctl print "$domain/$label" >/dev/null 2>&1 || break
    sleep 0.2
  done
  launchctl bootstrap "$domain" "$plist"
}

reload_agent "$SYNC_LABEL" "$SYNC_PLIST"

/usr/bin/python3 "$DEST_DIR/sync-frontend.py"

OLLAMA_BIN=""
if [[ -x "/opt/homebrew/opt/ollama/bin/ollama" ]]; then
  OLLAMA_BIN="/opt/homebrew/opt/ollama/bin/ollama"
elif command -v ollama >/dev/null 2>&1; then
  OLLAMA_BIN="$(command -v ollama)"
fi

if [[ -n "$OLLAMA_BIN" ]]; then
  cat > "$OLLAMA_PLIST" <<PLIST_EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$OLLAMA_LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>$OLLAMA_BIN</string>
    <string>serve</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>OLLAMA_HOST</key>
    <string>127.0.0.1:11434</string>
    <key>OLLAMA_ORIGINS</key>
    <string>*</string>
    <key>OLLAMA_KEEP_ALIVE</key>
    <string>30m</string>
    <key>OLLAMA_FLASH_ATTENTION</key>
    <string>1</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$DEST_DIR/ollama.log</string>
  <key>StandardErrorPath</key>
  <string>$DEST_DIR/ollama.log</string>
</dict>
</plist>
PLIST_EOF

  reload_agent "$OLLAMA_LABEL" "$OLLAMA_PLIST"

  for _ in {1..20}; do
    curl -sf http://127.0.0.1:11434/api/tags >/dev/null && break
    sleep 0.3
  done

  if ! "$OLLAMA_BIN" list 2>/dev/null | grep -q "^$OLLAMA_MODEL"; then
    "$OLLAMA_BIN" pull "$OLLAMA_MODEL"
  fi

  cat > "$REWRITER_PLIST" <<PLIST_EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>$REWRITER_LABEL</string>
  <key>ProgramArguments</key>
  <array>
    <string>/usr/bin/python3</string>
    <string>$DEST_DIR/speech-rewriter.py</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>$DEST_DIR/rewriter.log</string>
  <key>StandardErrorPath</key>
  <string>$DEST_DIR/rewriter.log</string>
</dict>
</plist>
PLIST_EOF

  reload_agent "$REWRITER_LABEL" "$REWRITER_PLIST"
else
  echo "Note: ollama not found. Install with 'brew install ollama' and re-run for AI spoken rewrites (instant fallback filter still works)."
fi

echo ""
echo "Installed T3 personal frontend overlay."
echo "Activate once in T3 Code: View -> Use Custom Frontend... -> $DEST_DIR/frontend"
echo "Recommended voice in Settings -> Voice -> Read aloud: Pocket TTS English (Alba) at 1.0x speed."
echo "Uninstall:"
echo "  launchctl bootout gui/\$(id -u)/$SYNC_LABEL 2>/dev/null || true"
echo "  launchctl bootout gui/\$(id -u)/$OLLAMA_LABEL 2>/dev/null || true"
echo "  launchctl bootout gui/\$(id -u)/$REWRITER_LABEL 2>/dev/null || true"
echo "  rm -f \"$SYNC_PLIST\" \"$OLLAMA_PLIST\" \"$REWRITER_PLIST\""
