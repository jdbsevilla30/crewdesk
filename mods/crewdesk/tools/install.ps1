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
  Write-Host ""
  Write-Host "Next: in Herdr, ask your AI agent:" -ForegroundColor Yellow
  Write-Host '  Add Crewdesk to my layout. Follow mods/crewdesk/INTEGRATION.md.'
  Write-Host "Then connect your own Linear key and Discord webhook from its panels."
} finally {
  Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
}
