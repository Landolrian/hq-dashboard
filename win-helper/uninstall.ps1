$ErrorActionPreference = 'Stop'
$Task = Get-ScheduledTask -TaskName 'HQ Windows Helper' -ErrorAction SilentlyContinue
if ($Task) { Stop-ScheduledTask -TaskName 'HQ Windows Helper' -ErrorAction SilentlyContinue; Unregister-ScheduledTask -TaskName 'HQ Windows Helper' -Confirm:$false }
Write-Host 'Task removed. Credentials and REMOTE_OFF remain in %USERPROFILE%\.hq; remove them manually if desired.'
