<#
  Builds Crewdesk's release folder from the live mod (the source of truth), ready to commit and publish.
    powershell -ExecutionPolicy Bypass -File tools/export-release.ps1 [-Out <folder>]
  Default: ~/Projects/crewdesk-release. The folder is rebuilt each time (only its mods/crewdesk and top-level docs are
  replaced; anything else you add there, like .git, is kept). Herdr's generated files (*.d.ts, jsconfig.json) are left
  out: Herdr writes them into every mod folder on start.
#>
param([string]$Out = (Join-Path $HOME 'Projects\crewdesk-release'))
$ErrorActionPreference = 'Stop'
$src = Split-Path -Parent $PSScriptRoot          # mods/crewdesk
$dest = Join-Path $Out 'mods\crewdesk'
New-Item -ItemType Directory -Force $Out | Out-Null
if (Test-Path $dest) { Remove-Item -Recurse -Force $dest }
New-Item -ItemType Directory -Force $dest | Out-Null
# screenshots/ is for the repository page (docs/screenshots), not installs
Get-ChildItem $src -Recurse -File | Where-Object { $_.Extension -ne '.ts' -and $_.Name -ne 'jsconfig.json' -and $_.FullName -notlike "$src\screenshots\*" } | ForEach-Object {
  $rel = $_.FullName.Substring($src.Length + 1)
  $to = Join-Path $dest $rel
  New-Item -ItemType Directory -Force (Split-Path $to) | Out-Null
  Copy-Item $_.FullName $to
}
# the docs also at the top, where a repository shows them
foreach ($f in 'README.md', 'INTEGRATION.md', 'CHANGELOG.md', 'LICENSE') { Copy-Item (Join-Path $src $f) (Join-Path $Out $f) -Force }
# the gallery card and README hero at the top, the other screenshots in docs/screenshots
Copy-Item (Join-Path $src 'preview.png') (Join-Path $Out 'preview.png') -Force
New-Item -ItemType Directory -Force (Join-Path $Out 'docs\screenshots') | Out-Null
Copy-Item (Join-Path $src 'screenshots\*') (Join-Path $Out 'docs\screenshots') -Force
# the one-line installers, at the top where their raw URLs point
Copy-Item (Join-Path $src 'tools\install.ps1') (Join-Path $Out 'install.ps1') -Force
Copy-Item (Join-Path $src 'tools\install.sh') (Join-Path $Out 'install.sh') -Force
New-Item -ItemType Directory -Force (Join-Path $Out 'examples') | Out-Null
# contents, not the folder: copying a folder onto an existing one nests it (examples/examples)
Copy-Item (Join-Path $src 'examples\*') (Join-Path $Out 'examples') -Recurse -Force
New-Item -ItemType Directory -Force (Join-Path $Out 'licenses') | Out-Null
Copy-Item (Join-Path $src 'licenses\*') (Join-Path $Out 'licenses') -Force
if (-not (Test-Path (Join-Path $Out '.gitignore'))) { "*.d.ts`njsconfig.json`nnode_modules/`n" | Set-Content (Join-Path $Out '.gitignore') -Encoding ascii }
$n = (Get-ChildItem $Out -Recurse -File | Where-Object { $_.FullName -notmatch '\\\.git\\' }).Count
Write-Host "Crewdesk release written to $Out ($n files)."
