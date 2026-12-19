# Crewdesk usage probe (macOS/Linux, this computer or an SSH machine). The Usage panel runs this with `sh -c` about
# once a minute on every machine Herdr is connected to. It only reads, and prints one tagged line per finding:
#   CLAUDE <usage.json>     what tools/usage-statusline.js saved (Claude's 5-hour and weekly limits)
#   CODEX <rollout line>    the newest Codex session-log line that carries its rate limits
#   CODEX_PRESENT / HAS_CLAUDE / HAS_NODE    what is installed here
H="$HOME"
for f in "${XDG_STATE_HOME:-$H/.local/state}/crewdesk/usage.json" "$H/AppData/Local/Crewdesk/usage.json"; do
  [ -f "$f" ] && { printf 'CLAUDE '; tr -d '\n' < "$f"; echo; }
done
command -v claude >/dev/null 2>&1 && echo HAS_CLAUDE
command -v node >/dev/null 2>&1 && echo HAS_NODE
C="${CODEX_HOME:-$H/.codex}/sessions"
{ [ -d "$C" ] || command -v codex >/dev/null 2>&1; } && echo CODEX_PRESENT
if [ -d "$C" ]; then
  FS=$(find "$C" -name 'rollout-*.jsonl' -mtime -8 2>/dev/null)
  if [ -n "$FS" ]; then
    for f in $(ls -t $FS | head -n 3); do
      l=$(grep -E '"rate_limits": ?\{' "$f" | tail -n 1)
      if [ -n "$l" ]; then printf 'CODEX '; echo "$l"; break; fi
    done
  fi
fi
true
