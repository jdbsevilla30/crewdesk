<#
  Crewdesk - connect DeepSeek. Opened by the Usage settings' Connect button in its own Herdr tab.
  Asks for a DeepSeek API key (hidden input), checks it by reading your balance, and saves it encrypted with Windows
  DPAPI to %LOCALAPPDATA%\Crewdesk\deepseek.key: only this Windows account on this computer can decrypt it.
  The key is never written in plain text, never put on a command line, and only ever sent to api.deepseek.com.
  Crewdesk uses it for one thing: GET /user/balance, to draw the balance bar.
  -Forget removes the saved key.
#>
param([switch]$Forget)
$ErrorActionPreference = 'Stop'
$dir = Join-Path $env:LOCALAPPDATA 'Crewdesk'
$file = Join-Path $dir 'deepseek.key'

if ($Forget) {
  if (Test-Path $file) { Remove-Item $file -Force; Write-Host 'DeepSeek key removed. Its usage row is gone.' } else { Write-Host 'No saved DeepSeek key.' }
  return
}

Write-Host ''
Write-Host '  Crewdesk - connect DeepSeek (balance bar)' -ForegroundColor Yellow
Write-Host ''
Write-Host '  1. Open https://platform.deepseek.com/api_keys and click "Create new API key".'
Write-Host '     Tip: a key just for Crewdesk, so you can delete it on its own later.'
Write-Host '  2. Copy the key and paste it below (Ctrl+V or right-click). It will not be shown.'
Write-Host ''
$secure = Read-Host '  DeepSeek API key' -AsSecureString
if ($secure.Length -eq 0) { Write-Host '  Nothing entered; nothing saved.'; return }

$bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
try {
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr).Trim()
  $r = Invoke-RestMethod -Uri 'https://api.deepseek.com/user/balance' -Headers @{ Authorization = "Bearer $plain"; Accept = 'application/json' }
  if (-not $r.balance_infos) { throw 'no balance in the reply' }
} catch {
  Write-Host ''
  Write-Host "  DeepSeek did not accept that key: $($_.Exception.Message)" -ForegroundColor Red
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
$b = $r.balance_infos | Select-Object -First 1
Write-Host ''
Write-Host "  Connected. Balance: $($b.total_balance) $($b.currency)." -ForegroundColor Green
Write-Host '  The key is saved encrypted for this Windows account. You can close this tab.'
