<#
  Crewdesk installer for Windows. One line, in PowerShell:
    irm https://raw.githubusercontent.com/jdbsevilla30/crewdesk/main/install.ps1 | iex
  It downloads Crewdesk, puts mods/crewdesk into your Herdr home and checks it. An existing copy is kept aside in
  crewdesk-backups/ next to mods/, never overwritten. It doesn't touch your layouts or keys: afterwards, ask the AI agent in
  Herdr to add the panels you want (it follows mods/crewdesk/INTEGRATION.md and asks you first).
  Options when run as a file:  -Repo owner/name  -Ref main  -Zip <local zip>  -HerdrHome <folder>
#>
param(
  [string]$Repo = $(if ($env:CREWDESK_REPO) { $env:CREWDESK_REPO } else { "jdbsevilla30/crewdesk" }),
  [string]$Ref = "main",
  [string]$Zip = "",
  [string]$HerdrHome = $(if ($env:HERDR_APP_HOME) { $env:HERDR_APP_HOME } else { Join-Path $HOME ".config\herdr-app" })
)
$ErrorActionPreference = "Stop"
$work = Join-Path ([IO.Path]::GetTempPath()) ("crewdesk-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
New-Item -ItemType Directory -Force $work | Out-Null
try {
  if (-not $Zip) {
    if ($Repo -like "OWNER/*") { throw "Set the repository: -Repo <owner>/<name>, or `$env:CREWDESK_REPO." }
    $Zip = Join-Path $work "crewdesk.zip"
    Write-Host "Downloading github.com/$Repo ($Ref)..."
    Invoke-WebRequest -UseBasicParsing "https://github.com/$Repo/archive/refs/heads/$Ref.zip" -OutFile $Zip
  }
  Expand-Archive -LiteralPath $Zip -DestinationPath (Join-Path $work "x") -Force
  $src = Get-ChildItem (Join-Path $work "x") -Recurse -Directory -Filter crewdesk | Where-Object { $_.Parent.Name -eq "mods" } | Select-Object -First 1
  if (-not $src) { throw "No mods/crewdesk folder in that download." }
  $mods = Join-Path $HerdrHome "mods"
  New-Item -ItemType Directory -Force $mods | Out-Null
  $dest = Join-Path $mods "crewdesk"
  $fresh = -not (Test-Path $dest)
  if (Test-Path $dest) {
    # outside mods/, so Herdr doesn't load the old copy as a second mod
    $bakDir = Join-Path $HerdrHome "crewdesk-backups"
    New-Item -ItemType Directory -Force $bakDir | Out-Null
    $bak = Join-Path $bakDir "crewdesk-$(Get-Date -Format yyyyMMdd-HHmmss)"
    Move-Item $dest $bak
    Write-Host "Kept your previous copy as $bak"
  }
  Copy-Item $src.FullName $dest -Recurse
  Write-Host "Installed Crewdesk to $dest"
  $herdr = Get-Command herdr-app -ErrorAction SilentlyContinue
  if ($herdr) {
    $out = & $herdr.Source check $dest 2>&1 | Out-String
    Write-Host $out.Trim()
  } else { Write-Host "(herdr-app isn't on PATH, so the check was skipped; Herdr will load it anyway.)" }
  # Read-only: what this machine already has, so the agent (and you) can pick only the features you need.
  Write-Host ""
  Write-Host "Already on this machine (nothing was changed):" -ForegroundColor Yellow
  try {
    foreach ($t in "git", "node", "claude", "codex") {
      $c = Get-Command $t -ErrorAction SilentlyContinue
      Write-Host ("  {0,-8} {1}" -f $t, $(if ($c) { "found" } else { "not found" }))
    }
    if (Test-Path (Join-Path $HOME ".codex\sessions")) { Write-Host "  Codex session logs found (Usage reads them, no setup)" }
    $cs = Join-Path $HOME ".claude\settings.json"
    if ((Test-Path $cs) -and ((Get-Content -Raw $cs) -match '"statusLine"') -and ((Get-Content -Raw $cs) -notmatch 'usage-statusline')) {
      Write-Host "  Claude Code already has a status line: Usage's Set up will leave it alone"
    }
    $keys = Join-Path $HerdrHome "keys.json"
    if (Test-Path $keys) {
      $m = [regex]::Matches((Get-Content -Raw $keys), '"ctrl-shift-a"\s*:\s*"([^"]*)"') | Where-Object { $_.Groups[1].Value -ne "mod.open:crewdesk" }
      if ($m) { Write-Host "  Ctrl+Shift+A is taken ($($m[0].Groups[1].Value)): pick another key for the command window" }
    }
    $others = Get-ChildItem $mods -Directory | Where-Object { $_.Name -ne "crewdesk" }
    foreach ($o in $others) {
      $hits = @()
      $txt = (Get-ChildItem $o.FullName -Recurse -File -Include *.js, *.json, *.md -ErrorAction SilentlyContinue | Get-Content -Raw -ErrorAction SilentlyContinue) -join "`n"
      if ($txt -match 'api\.linear\.app') { $hits += "ticket board" }
      if ($txt -match 'discord(app)?\.com/api/webhooks') { $hits += "Discord alerts" }
      if ($txt -match 'rate_limits|usage\.json') { $hits += "usage" }
      if ($o.Name -eq "worktree") { $hits += "worktrees (Herdr's)" }
      if ($o.Name -eq "wayfarer") { $hits += "most of Crewdesk (it came from Wayfarer)" }
      if ($hits) { Write-Host "  mods/$($o.Name) already has: $($hits -join ', ')" }
    }
    $placed = Get-ChildItem (Join-Path $HerdrHome "layouts") -File -Filter *.json -ErrorAction SilentlyContinue | Where-Object { (Get-Content -Raw $_.FullName) -match '"mod"\s*:\s*"crewdesk"' }
    if ($placed) { Write-Host "  Crewdesk panels already in: $(($placed | ForEach-Object { $_.Name }) -join ', ')" }
  } catch { Write-Host "  (couldn't finish the check: $($_.Exception.Message))" }
  Write-Host ""
  # a first install: open Crewdesk's setup window in Herdr (pick features there; it asks before changing anything)
  $opened = $false
  if ($fresh -and $herdr) {
    Start-Sleep -Seconds 2
    & $herdr.Source do mod.open:crewdesk *> $null
    $opened = ($LASTEXITCODE -eq 0)
  }
  if ($opened) {
    Write-Host "Crewdesk's setup is open in Herdr: tick what you want, then Install selected." -ForegroundColor Yellow
  } else {
    Write-Host "Next: in Herdr, run mod.open:crewdesk from the command palette (or press Ctrl+Shift+A) for the setup," -ForegroundColor Yellow
    Write-Host "or ask your AI agent:  Add Crewdesk to my layout. Follow mods/crewdesk/INTEGRATION.md."
  }
  Write-Host "Linear, Discord and DeepSeek keys are connected later, from the panels."
} finally {
  Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
