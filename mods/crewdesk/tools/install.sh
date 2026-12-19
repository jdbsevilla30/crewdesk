#!/bin/sh
# Crewdesk installer for macOS and Linux. One line, in a terminal:
#   curl -fsSL https://raw.githubusercontent.com/jdbsevilla30/crewdesk/main/install.sh | sh
# It downloads Crewdesk, puts mods/crewdesk into your Herdr home and checks it. An existing copy is kept aside in
# crewdesk-backups/ next to mods/, never overwritten. It doesn't touch your layouts or keys: afterwards, ask the AI agent in
# Herdr to add the panels you want (it follows mods/crewdesk/INTEGRATION.md and asks you first).
# Options: CREWDESK_REPO=owner/name  CREWDESK_REF=main  HERDR_APP_HOME=<folder>
# Note: saving the Linear key and Discord webhook is Windows-only for now; the other panels work here.
set -eu
REPO="${CREWDESK_REPO:-jdbsevilla30/crewdesk}"
REF="${CREWDESK_REF:-main}"
HOME_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
case "$REPO" in OWNER/*) echo "Set the repository: CREWDESK_REPO=<owner>/<name>" >&2; exit 1 ;; esac
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
echo "Downloading github.com/$REPO ($REF)..."
curl -fsSL "https://github.com/$REPO/archive/refs/heads/$REF.tar.gz" | tar -xz -C "$WORK"
SRC="$(find "$WORK" -type d -path '*/mods/crewdesk' | head -n 1)"
[ -n "$SRC" ] || { echo "No mods/crewdesk folder in that download." >&2; exit 1; }
mkdir -p "$HOME_DIR/mods"
DEST="$HOME_DIR/mods/crewdesk"
FRESH=1; [ -e "$DEST" ] && FRESH=0
if [ -e "$DEST" ]; then
  # outside mods/, so Herdr doesn't load the old copy as a second mod
  mkdir -p "$HOME_DIR/crewdesk-backups"
  BAK="$HOME_DIR/crewdesk-backups/crewdesk-$(date +%Y%m%d-%H%M%S)"
  mv "$DEST" "$BAK"
  echo "Kept your previous copy as $BAK"
fi
cp -R "$SRC" "$DEST"
echo "Installed Crewdesk to $DEST"
if command -v herdr-app >/dev/null 2>&1; then herdr-app check "$DEST" || true
else echo "(herdr-app isn't on PATH, so the check was skipped; Herdr will load it anyway.)"; fi
# Read-only: what this machine already has, so the agent (and you) can pick only the features you need.
echo ""
echo "Already on this machine (nothing was changed):"
for t in git node claude codex; do
  if command -v "$t" >/dev/null 2>&1; then printf '  %-8s found\n' "$t"; else printf '  %-8s not found\n' "$t"; fi
done
[ -d "$HOME/.codex/sessions" ] && echo "  Codex session logs found (Usage reads them, no setup)" || true
CS="$HOME/.claude/settings.json"
if [ -f "$CS" ] && grep -q '"statusLine"' "$CS" && ! grep -q 'usage-statusline' "$CS"; then
  echo "  Claude Code already has a status line: Usage's Set up will leave it alone"
fi
KEYS="$HOME_DIR/keys.json"
if [ -f "$KEYS" ]; then
  K="$(grep -o '"ctrl-shift-a"[[:space:]]*:[[:space:]]*"[^"]*"' "$KEYS" | grep -v 'mod.open:crewdesk' | head -n 1 | sed 's/.*:[[:space:]]*"//; s/"$//')"
  [ -n "$K" ] && echo "  Ctrl+Shift+A is taken ($K): pick another key for the command window" || true
fi
for o in "$HOME_DIR"/mods/*/; do
  n="$(basename "$o")"; [ "$n" = crewdesk ] && continue
  hits=""
  grep -rqs --include='*.js' --include='*.json' --include='*.md' 'api\.linear\.app' "$o" && hits="$hits, ticket board" || true
  grep -rqsE --include='*.js' --include='*.json' --include='*.md' 'discord(app)?\.com/api/webhooks' "$o" && hits="$hits, Discord alerts" || true
  grep -rqsE --include='*.js' --include='*.json' --include='*.md' 'rate_limits|usage\.json' "$o" && hits="$hits, usage" || true
  [ "$n" = worktree ] && hits="$hits, worktrees (Herdr's)" || true
  [ "$n" = wayfarer ] && hits="$hits, most of Crewdesk (it came from Wayfarer)" || true
  [ -n "$hits" ] && echo "  mods/$n already has: ${hits#, }" || true
done
PLACED="$(grep -lsE '"mod"[[:space:]]*:[[:space:]]*"crewdesk"' "$HOME_DIR"/layouts/*.json 2>/dev/null | xargs -n1 basename 2>/dev/null | tr '\n' ' ')"
[ -n "$PLACED" ] && echo "  Crewdesk panels already in: $PLACED" || true
echo ""
# a first install: open Crewdesk's setup window in Herdr (pick features there; it asks before changing anything)
OPENED=0
if [ "$FRESH" = 1 ] && command -v herdr-app >/dev/null 2>&1; then
  sleep 2
  herdr-app do mod.open:crewdesk >/dev/null 2>&1 && OPENED=1 || true
fi
if [ "$OPENED" = 1 ]; then
  echo "Crewdesk's setup is open in Herdr: tick what you want, then Install selected."
else
  echo "Next: in Herdr, run mod.open:crewdesk from the command palette (or press Ctrl+Shift+A) for the setup,"
  echo "or ask your AI agent:  Add Crewdesk to my layout. Follow mods/crewdesk/INTEGRATION.md."
fi
echo "Linear, Discord and DeepSeek keys are connected later, from the panels."
