# ForeTees sync setup for Windows. Run through setup.cmd.
# Installs the one package, saves the ForeTees login to .env (this computer only), runs a test pull,
# and adds a Task Scheduler job that runs every hour from 6am to 10pm while you're signed in.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$here = $PSScriptRoot

$node = (Get-Command node -ErrorAction SilentlyContinue).Source
if (-not $node) { throw 'Node.js not found. Install the LTS version from nodejs.org, then run setup again.' }
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") |
  Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $chrome) { throw 'Chrome not found.' }

Write-Host 'Installing...'
npm ci --no-audit --no-fund --loglevel=error
if ($LASTEXITCODE) { throw 'npm install failed.' }

# Login. Press Enter at a prompt to keep what's already saved.
$envFile = Join-Path $here '.env'
$vals = [ordered]@{ FT_USER = ''; FT_PASS = ''; DINING_USER = ''; DINING_PASS = ''; SYNC_KEY = ''; DAYS = '60'; HEADLESS = '1' }
if (Test-Path $envFile) {
  foreach ($line in Get-Content $envFile) { if ($line -match '^\s*([A-Z_]+)\s*=\s*(.*?)\s*$') { $vals[$matches[1]] = $matches[2] } }
}
if (-not $vals.SYNC_KEY) { throw 'SYNC_KEY is missing from .env. Use the zip Claude sent.' }
$u = Read-Host 'ForeTees pro shop username'
if ($u) { $vals.FT_USER = $u.Trim() }
$sp = Read-Host 'ForeTees pro shop password' -AsSecureString
$p = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sp))
if ($p) { $vals.FT_PASS = $p }
if (-not $vals.FT_USER -or -not $vals.FT_PASS) { throw 'ForeTees username and password are both needed.' }
$du = Read-Host 'ForeTees dining username'
if ($du) { $vals.DINING_USER = $du.Trim() }
$dsp = Read-Host 'ForeTees dining password' -AsSecureString
$dp = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($dsp))
if ($dp) { $vals.DINING_PASS = $dp }
if (-not $vals.DINING_USER -or -not $vals.DINING_PASS) { throw 'ForeTees dining username and password are both needed.' }

function Save-Env {
  $text = ($vals.Keys | ForEach-Object { "$_=$($vals[$_])" }) -join "`n"
  [IO.File]::WriteAllText($envFile, $text + "`n", (New-Object Text.UTF8Encoding $false))
}
Save-Env
icacls $envFile /inheritance:r /grant:r "${env:USERDOMAIN}\${env:USERNAME}:(R,W)" | Out-Null

# Test pull: hidden Chrome first, then an off-screen window if ForeTees won't load hidden.
$ok = $false
foreach ($h in @('1', '0')) {
  Write-Host ($(if ($h -eq '1') { 'Test pull...' } else { 'Trying again with a regular Chrome window, parked off-screen...' }))
  $env:HEADLESS = $h
  & $node (Join-Path $here 'sync.mjs') --check
  if ($LASTEXITCODE -eq 0) { $vals.HEADLESS = $h; $ok = $true; break }
}
Remove-Item Env:HEADLESS -ErrorAction SilentlyContinue
Save-Env
if (-not $ok) { throw "Test pull failed. Screenshots and the error are in $here\logs" }

# Hourly job, 6am to 10pm. conhost --headless keeps a console window from flashing up.
New-Item -ItemType Directory -Force (Join-Path $here 'logs') | Out-Null
$run = Join-Path $here 'run.cmd'
[IO.File]::WriteAllText($run, "@echo off`r`ncd /d `"%~dp0`"`r`n`"$node`" sync.mjs > logs\last-run.txt 2>&1`r`n", (New-Object Text.UTF8Encoding $false))
$action = New-ScheduledTaskAction -Execute 'conhost.exe' -Argument "--headless `"$run`"" -WorkingDirectory $here
$trigger = New-ScheduledTaskTrigger -Daily -At '6:00AM'
$trigger.Repetition = (New-ScheduledTaskTrigger -Once -At '6:00AM' -RepetitionInterval (New-TimeSpan -Hours 1) -RepetitionDuration (New-TimeSpan -Hours 16 -Minutes 1)).Repetition
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30)
Register-ScheduledTask -TaskName 'ForeTees sync' -Action $action -Trigger $trigger -Settings $settings -Force `
  -Description 'Pulls ForeTees golf and dining into the Clubhouse hub every hour, 6am to 10pm.' | Out-Null

Write-Host ''
Write-Host 'Done. It runs on its own every hour from 6am to 10pm while you are signed in to this computer.' -ForegroundColor Green
