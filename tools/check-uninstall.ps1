# Checks the uninstall hook: powershell -ExecutionPolicy Bypass -File tools\check-uninstall.ps1
$ErrorActionPreference = 'Stop'
$out = Join-Path $env:TEMP "mattofessor-uninstall-check-$PID.exe"
$makensis = Join-Path $env:LOCALAPPDATA 'tauri\NSIS\makensis.exe'
& $makensis /V2 "/DOUT=$out" (Join-Path $PSScriptRoot 'check-uninstall.nsi')
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$run = Start-Process $out -Wait -PassThru
Get-Content "$out.log"
Remove-Item $out, "$out.log"
if ($run.ExitCode) { Write-Host "$($run.ExitCode) check(s) failed"; exit 1 }
Write-Host 'uninstall hook passed'
