# restore-p3r.ps1 - put the pre-P3R files back.
# Default: restore from backup-current (before P3R) - app.asar, ion-dist.asar and claude.exe.
# -Official: restore the pristine signed files from backup-official - app.asar, ion-dist.asar,
#   claude.exe and cowork-svc.exe.
# Usage: powershell -ExecutionPolicy Bypass -File restore-p3r.ps1 [-Official] [-AppDir <path>]
# Close Claude completely first.
param([switch]$Official, [string]$AppDir)
. (Join-Path $PSScriptRoot 'p3r-common.ps1')
$AppDir = Resolve-AppDir $AppDir

# The official claude.exe embeds the official app.asar header hash, so all four files must move together.
if ($Official) {
  $src = $BakOff
  $set = $Targets + @(
    @{ Name = 'cowork-svc.exe'; Rel = 'resources\cowork-svc.exe' }
  )
} else {
  $src = $Bak
  $set = $Targets
}
$label = Split-Path $src -Leaf

try {
  Log "restore start source=$label AppDir=$AppDir"
  if (-not (Test-Path -LiteralPath $AppDir)) { throw "Install folder not found: $AppDir" }
  $sums = Read-Sums (Join-Path $src 'SHA256.txt')
  foreach ($t in $set) {
    $f = Join-Path $src $t.Name
    if (-not (Test-Path -LiteralPath $f)) { throw "Missing file: $f" }
    if (-not $sums.ContainsKey($t.Name)) { throw "No checksum for $($t.Name) in $label\SHA256.txt" }
    if ((Get-Sha $f) -ne $sums[$t.Name]) { throw "Checksum mismatch: $f" }
  }
  Log "OK: $label matches SHA256.txt"
  Assert-AppClosed $AppDir $false

  foreach ($t in $set) {
    $dst = Join-Path $AppDir $t.Rel
    if ((Test-Path -LiteralPath $dst) -and (Get-Sha $dst) -eq $sums[$t.Name]) { Log ("{0} already matches {1}" -f $t.Name, $label); continue }
    Copy-Verified (Join-Path $src $t.Name) $dst $sums[$t.Name]
    Log ("restored {0}" -f $t.Name)
  }
  Log "DONE: files restored from $label. Start Claude normally."
} catch {
  Log "FAILED: $($_.Exception.Message)"
  exit 1
}
