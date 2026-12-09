$ErrorActionPreference = 'Stop'
$Root = Join-Path $env:USERPROFILE '.hq'
New-Item -ItemType Directory -Force -Path $Root | Out-Null
$Node = (Get-Command node -ErrorAction Stop).Source
$Helper = Join-Path $PSScriptRoot 'helper.mjs'
if (-not (Test-Path (Join-Path $Root 'helper.json'))) {
  $Worker = Read-Host 'Worker URL (https://...)'
  $Token = Read-Host 'Helper token'
  $CommandKey = Read-Host 'Command signing key'
  @{ worker = $Worker; token = $Token; commandKey = $CommandKey } | ConvertTo-Json | Set-Content -Encoding UTF8 (Join-Path $Root 'helper.json')
}
$Runner = Join-Path $PSScriptRoot 'run-hidden.ps1'
$Action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ('-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "' + $Runner + '"') -WorkingDirectory $PSScriptRoot
$Trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$Settings = New-ScheduledTaskSettingsSet -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
$Principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'HQ Windows Helper' -Action $Action -Trigger $Trigger -Settings $Settings -Principal $Principal -Force | Out-Null
Start-ScheduledTask -TaskName 'HQ Windows Helper'
Write-Host 'Installed. The helper runs at logon.'
