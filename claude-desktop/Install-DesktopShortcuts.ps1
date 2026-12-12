# Install-DesktopShortcuts.ps1 - create the two no-console desktop entries.
# Shortcuts point at wscript.exe + launch\*.vbs, so no console window ever opens.
# The icon is extracted on this machine from the official Claude install; no
# trademarked icon is stored in this repository.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File Install-DesktopShortcuts.ps1 -DryRun
#   powershell -ExecutionPolicy Bypass -File Install-DesktopShortcuts.ps1
# Existing shortcuts are skipped unless -Force is given.
param([switch]$DryRun, [switch]$Force, [string]$Desktop)
$ErrorActionPreference = 'Stop'
$Root = $PSScriptRoot
. (Join-Path $Root 'p3r-common.ps1')

if (-not $Desktop) { $Desktop = [Environment]::GetFolderPath('Desktop') }
$launchDir = Join-Path $Root 'launch'
$items = @(
  @{ Name = 'Claude · P3R 版'; Vbs = 'Claude-P3R.vbs'; Desc = 'Claude Desktop - P3R 视觉主题' },
  @{ Name = 'Claude · 原版干活'; Vbs = 'Claude-Vanilla.vbs'; Desc = 'Claude Desktop - 原版纯净模式' }
)

foreach ($i in $items) {
  $vbs = Join-Path $launchDir $i.Vbs
  if (-not (Test-Path -LiteralPath $vbs)) { throw "missing launcher: $vbs" }
}

$pkg = Get-AppxPackage -Name '*Claude*' -ErrorAction SilentlyContinue |
       Sort-Object Version -Descending |
       Select-Object -First 1
if (-not $pkg) { throw 'Claude Desktop is not installed.' }
$exe = Join-Path $pkg.InstallLocation 'app\claude.exe'
if (-not (Test-Path -LiteralPath $exe)) { throw "claude.exe not found: $exe" }

$iconDir = Join-Path $P3RHome 'assets'
$icon = Join-Path $iconDir 'claude.ico'
if (-not (Test-Path -LiteralPath $icon) -and -not $DryRun) {
  New-Item -ItemType Directory -Force -Path $iconDir | Out-Null
  Add-Type -AssemblyName System.Drawing
  $ico = [System.Drawing.Icon]::ExtractAssociatedIcon($exe)
  if (-not $ico) { throw "cannot extract icon from $exe" }
  $stream = [System.IO.File]::Create($icon)
  try { $ico.Save($stream) } finally { $stream.Dispose(); $ico.Dispose() }
  Write-Host ("Extracted icon -> {0}" -f $icon)
}

$ws = New-Object -ComObject WScript.Shell
foreach ($i in $items) {
  $lnkPath = Join-Path $Desktop ($i.Name + '.lnk')
  if ($DryRun) {
    Write-Host ("DryRun: would create {0} -> wscript.exe {1}" -f $lnkPath, $i.Vbs)
    continue
  }
  if ((Test-Path -LiteralPath $lnkPath) -and -not $Force) {
    Write-Host ("Skip existing (use -Force to overwrite): {0}" -f $lnkPath)
    continue
  }
  $lnk = $ws.CreateShortcut($lnkPath)
  $lnk.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
  $lnk.Arguments = '"' + (Join-Path $launchDir $i.Vbs) + '"'
  $lnk.WorkingDirectory = $Root
  $lnk.IconLocation = "$icon,0"
  $lnk.Description = $i.Desc
  $lnk.Save()
  Write-Host ("Created {0}" -f $lnkPath)
}
