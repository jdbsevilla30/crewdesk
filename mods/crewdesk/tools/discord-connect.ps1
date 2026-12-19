<#
  Crewdesk - connect Discord. Opened by Crewdesk's Alerts panel's Connect button in its own Herdr tab.
  Asks for a Discord webhook URL (hidden input), checks it with Discord, and saves it encrypted with Windows DPAPI
  to %LOCALAPPDATA%\Crewdesk\discord.key: only this Windows account on this computer can decrypt it.
  The URL is never written in plain text and never put on a command line. -Forget removes it.
#>
param([switch]$Forget, [switch]$Plain)  # -Plain is accepted for older callers; the text is always plain
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'Crewdesk'
$file = Join-Path $dir 'discord.key'

if ($Forget) {
  if (Test-Path $file) { Remove-Item $file -Force; Write-Host 'Discord webhook removed.' } else { Write-Host 'No saved Discord webhook.' }
  return
}

Write-Host ''
Write-Host '  Connect Discord' -ForegroundColor Yellow
Write-Host '  Get a Discord message whenever an agent needs you, so you can step in from anywhere.'
Write-Host ''
Write-Host '  In Discord (a server of your own works best):'
Write-Host '    1. Server Settings > Integrations > Webhooks > New Webhook'
Write-Host '    2. Give it a name and pick the channel the messages go to'
Write-Host '    3. Click Copy Webhook URL'
Write-Host '    4. Paste it below (right-click or Ctrl+V) and press Enter. It stays hidden while you paste.'
Write-Host ''
Write-Host '  Help: https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks' -ForegroundColor DarkGray
Write-Host '  Tip: set that channel to notify you for All Messages to get alerts on your phone.' -ForegroundColor DarkGray
Write-Host ''
$secure = Read-Host '  Discord webhook URL' -AsSecureString
if ($secure.Length -eq 0) { Write-Host '  Nothing entered; nothing saved.'; return }

$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $url = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr).Trim()
  if ($url -notmatch '^https://(discord|discordapp)\.com/api/webhooks/\d+/[\w-]+$') { throw 'That is not a Discord webhook URL (https://discord.com/api/webhooks/...).' }
  $info = Invoke-RestMethod -Uri $url -Method Get
  $body = @{ username = 'Crewdesk'; content = 'Crewdesk is connected. You will get a message here when an agent needs you.' } | ConvertTo-Json
  Invoke-RestMethod -Uri $url -Method Post -ContentType 'application/json' -Body $body | Out-Null
} catch {
  Write-Host ''
  Write-Host "  Discord did not accept that: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host '  Nothing saved. Run Connect again to retry.'
  return
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  Remove-Variable url -ErrorAction SilentlyContinue
}

New-Item -ItemType Directory -Force $dir | Out-Null
# write beside it, then swap in: a failed write can never leave a half-written or empty key behind
$tmp = "$file.$PID.tmp"
$secure | ConvertFrom-SecureString | Set-Content -Path $tmp -Encoding ascii
Move-Item -LiteralPath $tmp -Destination $file -Force
Write-Host ''
Write-Host "  Connected to Discord (webhook '$($info.name)'). A test message was sent there." -ForegroundColor Green
Write-Host '  The URL is saved encrypted for this Windows account. You can close this tab.'
