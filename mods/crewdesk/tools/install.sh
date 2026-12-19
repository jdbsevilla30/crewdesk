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
echo ""
echo "Next: in Herdr, ask your AI agent:"
echo "  Add Crewdesk to my layout. Follow mods/crewdesk/INTEGRATION.md."
echo "Then connect your own Linear key and Discord webhook from its panels."
