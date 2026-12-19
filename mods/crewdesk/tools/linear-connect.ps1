<#
  Crewdesk - connect Linear. Opened by Crewdesk's Linear panel's Connect button in its own Herdr tab.
  Asks for a Linear personal API key (hidden input), checks it with Linear, and saves it encrypted with Windows DPAPI
  to %LOCALAPPDATA%\Crewdesk\linear.key: only this Windows account on this computer can decrypt it.
  The key is never written in plain text, never put on a command line, and only ever sent to api.linear.app.
  -Forget removes the saved key.
#>
param([switch]$Forget)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'Crewdesk'
$file = Join-Path $dir 'linear.key'

if ($Forget) {
  if (Test-Path $file) { Remove-Item $file -Force; Write-Host 'Linear key removed. The Linear panel is disconnected.' } else { Write-Host 'No saved Linear key.' }
  return
}

Write-Host ''
Write-Host '  Crewdesk - connect Linear' -ForegroundColor Yellow
Write-Host ''
Write-Host '  1. In Linear: Settings > Security & access > Personal API keys > New key.'
Write-Host '     Give it Read and Write access to change status and assignee from the board (Read alone: view only).'
Write-Host '  2. Copy the key and paste it below (Ctrl+V or right-click). It will not be shown.'
Write-Host ''
$secure = Read-Host '  Linear API key' -AsSecureString
if ($secure.Length -eq 0) { Write-Host '  Nothing entered; nothing saved.'; return }

$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr).Trim()
  $body = '{"query":"{ viewer { name } organization { name } }"}'
  $r = Invoke-RestMethod -Uri 'https://api.linear.app/graphql' -Method Post -ContentType 'application/json' -Headers @{ Authorization = $plain } -Body $body
  if (-not $r.data.viewer) { throw ($r.errors | ConvertTo-Json -Compress) }
} catch {
  Write-Host ''
  Write-Host "  Linear did not accept that key: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host '  Nothing saved. Run Connect again to retry.'
  return
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  Remove-Variable plain -ErrorAction SilentlyContinue
}

New-Item -ItemType Directory -Force $dir | Out-Null
# write beside it, then swap in: a failed write can never leave a half-written or empty key behind
$tmp = "$file.$PID.tmp"
$secure | ConvertFrom-SecureString | Set-Content -Path $tmp -Encoding ascii
Move-Item -LiteralPath $tmp -Destination $file -Force
Write-Host ''
Write-Host "  Connected as $($r.data.viewer.name) ($($r.data.organization.name))." -ForegroundColor Green
Write-Host '  The key is saved encrypted for this Windows account. You can close this tab.'
