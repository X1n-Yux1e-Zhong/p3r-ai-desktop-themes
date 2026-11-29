# Install-Autostart.ps1 - Register or remove silent Windows Startup launcher for P3R Media Server.
# Usage:
#   powershell -ExecutionPolicy Bypass -File Install-Autostart.ps1
#   powershell -ExecutionPolicy Bypass -File Install-Autostart.ps1 -Uninstall
param([switch]$Uninstall)
$ErrorActionPreference = 'Stop'

$startupDir = [Environment]::GetFolderPath('Startup')
$vbsPath = Join-Path $startupDir 'P3R-Media-Server.vbs'

if ($Uninstall) {
  if (Test-Path -LiteralPath $vbsPath) {
    Remove-Item -LiteralPath $vbsPath -Force
    Write-Host "Removed autostart launcher: $vbsPath"
  } else {
    Write-Host "Autostart launcher not found: $vbsPath"
  }
  exit 0
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  throw 'Node.js not found in PATH. Please install Node.js 22+ first.'
}

$nodeExe = $nodeCmd.Source
$serverScript = Join-Path $PSScriptRoot 'server.mjs'
if (-not (Test-Path -LiteralPath $serverScript)) {
  throw "Missing server script: $serverScript"
}

$vbsContent = @"
Set WshShell = CreateObject("WScript.Shell")
WshShell.Run """$nodeExe"" ""$serverScript""", 0, False
"@

Set-Content -LiteralPath $vbsPath -Value $vbsContent -Encoding ASCII
Write-Host "Installed autostart launcher: $vbsPath"
Start-Process -FilePath 'wscript.exe' -ArgumentList "`"$vbsPath`""
Start-Sleep -Seconds 1
try {
  $h = Invoke-RestMethod -Uri 'http://127.0.0.1:47319/health' -TimeoutSec 3
  Write-Host ("Server healthy: " + ($h | ConvertTo-Json -Compress))
} catch {
  Write-Host 'Launcher registered. Verify http://127.0.0.1:47319/health after a moment.'
}
