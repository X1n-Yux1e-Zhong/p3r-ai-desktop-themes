# Start-Claude-P3R.ps1 - no-console launcher: enable P3R mode, start Claude.
# Invoked by launch\Claude-P3R.vbs through wscript.exe (window style 0).
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File Start-Claude-P3R.ps1 [-DryRun]
param([switch]$DryRun)
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
. (Join-Path $Root 'p3r-common.ps1')

try {
  $target = Get-ClaudeLaunchTarget
  if ($DryRun) {
    Write-Host ("DryRun: mode=enabled target={0}" -f $target)
    exit 0
  }
  Set-P3RMode $true
  Start-Process -FilePath 'explorer.exe' -ArgumentList $target
} catch {
  $log = Join-Path $P3RHome 'launcher.log'
  try {
    New-Item -ItemType Directory -Force -Path $P3RHome | Out-Null
    Add-Content -LiteralPath $log -Value ('{0} P3R launcher failed: {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $_.Exception.Message) -Encoding UTF8
  } catch { }
  exit 1
}
