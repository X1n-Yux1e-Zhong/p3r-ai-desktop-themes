# Install-Antigravity-P3R.ps1 - Install or restore the P3R Reload Signature preset for Antigravity.
# Requires chuanban-antigravity-theme-patch installed under %USERPROFILE%\.gemini\antigravity\theme-patch
# Usage:
#   powershell -ExecutionPolicy Bypass -File Install-Antigravity-P3R.ps1
#   powershell -ExecutionPolicy Bypass -File Install-Antigravity-P3R.ps1 -Restore
param(
  [switch]$Restore,
  [string]$ThemePatchDir = (Join-Path $env:USERPROFILE '.gemini\antigravity\theme-patch')
)
$ErrorActionPreference = 'Stop'

$userDir = Join-Path $ThemePatchDir 'user'
$presetsDir = Join-Path $userDir 'presets'
$backupDir = Join-Path $userDir 'p3r-backup'

if (-not (Test-Path -LiteralPath $userDir)) {
  throw "Antigravity theme-patch user directory not found: $userDir`nInstall chuanban-antigravity-theme-patch first."
}

if ($Restore) {
  $bakCss = Join-Path $backupDir 'custom.css'
  $bakJs  = Join-Path $backupDir 'custom.js'
  if ((Test-Path -LiteralPath $bakCss) -or (Test-Path -LiteralPath $bakJs)) {
    if (Test-Path -LiteralPath $bakCss) { Copy-Item -LiteralPath $bakCss -Destination (Join-Path $userDir 'custom.css') -Force }
    if (Test-Path -LiteralPath $bakJs)  { Copy-Item -LiteralPath $bakJs  -Destination (Join-Path $userDir 'custom.js')  -Force }
    Write-Host "Restored previous custom.css/custom.js from $backupDir"
  } else {
    Set-Content -LiteralPath (Join-Path $userDir 'custom.css') -Value '/* P3R theme disabled */' -Encoding UTF8
    Set-Content -LiteralPath (Join-Path $userDir 'custom.js')  -Value '// P3R theme disabled' -Encoding UTF8
    Write-Host "No prior backup found; cleared custom.css and custom.js."
  }
  exit 0
}

$srcCss = Join-Path $PSScriptRoot 'presets\p3r.css'
$srcJs  = Join-Path $PSScriptRoot 'presets\p3r.js'
if (-not (Test-Path -LiteralPath $srcCss) -or -not (Test-Path -LiteralPath $srcJs)) {
  throw "Missing preset files under $PSScriptRoot\presets"
}

New-Item -ItemType Directory -Path $presetsDir -Force | Out-Null
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null

# Back up existing custom.css / custom.js once before overwriting
$curCss = Join-Path $userDir 'custom.css'
$curJs  = Join-Path $userDir 'custom.js'
if ((Test-Path -LiteralPath $curCss) -and -not (Test-Path -LiteralPath (Join-Path $backupDir 'custom.css'))) {
  Copy-Item -LiteralPath $curCss -Destination (Join-Path $backupDir 'custom.css') -Force
}
if ((Test-Path -LiteralPath $curJs) -and -not (Test-Path -LiteralPath (Join-Path $backupDir 'custom.js'))) {
  Copy-Item -LiteralPath $curJs -Destination (Join-Path $backupDir 'custom.js') -Force
}

Copy-Item -LiteralPath $srcCss -Destination (Join-Path $presetsDir 'p3r.css') -Force
Copy-Item -LiteralPath $srcJs  -Destination (Join-Path $presetsDir 'p3r.js')  -Force
Copy-Item -LiteralPath $srcCss -Destination $curCss -Force
Copy-Item -LiteralPath $srcJs  -Destination $curJs  -Force

Write-Host "Installed P3R Reload Signature into: $userDir"
Write-Host "Make sure media-server (http://127.0.0.1:47319) is running. Hot-reload applies automatically."
