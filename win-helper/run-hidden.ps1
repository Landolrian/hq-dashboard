$Node = (Get-Command node -ErrorAction Stop).Source
$Helper = Join-Path $PSScriptRoot 'helper.mjs'
$Process = Start-Process -FilePath $Node -ArgumentList ('"' + $Helper + '"') -WindowStyle Hidden -PassThru -Wait
exit $Process.ExitCode
