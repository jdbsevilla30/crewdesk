# Crewdesk usage probe (Windows, this computer or an SSH machine). The Usage panel runs this about once a minute on
# every machine Herdr is connected to. It only reads, and prints one tagged line per finding:
#   CLAUDE <usage.json>     what tools/usage-statusline.js saved (Claude's 5-hour and weekly limits)
#   CODEX <rollout line>    the newest Codex session-log line that carries its rate limits
#   CODEX_PRESENT / HAS_CLAUDE / HAS_NODE    what is installed here
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'
$L = if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { Join-Path $HOME 'AppData\Local' }
foreach ($f in @((Join-Path $L 'Crewdesk\usage.json'), (Join-Path $L 'Wayfarer\usage.json'))) {
  if (Test-Path -LiteralPath $f) { 'CLAUDE ' + ((Get-Content -Raw -LiteralPath $f) -replace '\r?\n', '') }
}
if (Get-Command claude -ErrorAction SilentlyContinue) { 'HAS_CLAUDE' }
if (Get-Command node -ErrorAction SilentlyContinue) { 'HAS_NODE' }
$C = if ($env:CODEX_HOME) { Join-Path $env:CODEX_HOME 'sessions' } else { Join-Path $HOME '.codex\sessions' }
if ((Test-Path -LiteralPath $C) -or (Get-Command codex -ErrorAction SilentlyContinue)) { 'CODEX_PRESENT' }
if (Test-Path -LiteralPath $C) {
  $since = (Get-Date).AddDays(-8)
  $fs = Get-ChildItem -LiteralPath $C -Recurse -File -Filter 'rollout-*.jsonl' | Where-Object { $_.LastWriteTime -gt $since } |
    Sort-Object LastWriteTime -Descending | Select-Object -First 3
  foreach ($f in $fs) {
    $m = Select-String -LiteralPath $f.FullName -Pattern '"rate_limits": ?\{' | Select-Object -Last 1
    if ($m) { 'CODEX ' + $m.Line; break }
  }
}
