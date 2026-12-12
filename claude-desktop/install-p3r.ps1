# install-p3r.ps1 - put the patched app.asar, ion-dist.asar and claude.exe into the Claude install folder.
# Usage: powershell -ExecutionPolicy Bypass -File install-p3r.ps1 [-DryRun] [-AppDir <path>]
# Close Claude completely first. -DryRun checks everything and writes nothing.
param([switch]$DryRun, [string]$AppDir)
. (Join-Path $PSScriptRoot 'p3r-common.ps1')
$AppDir = Resolve-AppDir $AppDir

try {
  Log "install start (DryRun=$DryRun) AppDir=$AppDir"
  if (-not (Test-Path -LiteralPath $AppDir)) { throw "Install folder not found: $AppDir (the app may have been updated; pass -AppDir)" }

  $sumBak = Read-Sums (Join-Path $Bak 'SHA256.txt')
  $sumOut = Read-Sums (Join-Path $Out 'SHA256.txt')
  Assert-Sources $sumBak $sumOut $true
  Log 'OK: backup-current and out match their checksum files'

  Assert-AppClosed $AppDir $DryRun.IsPresent

  # Every file must be original (backup-current), an earlier P3R build (known-p3r.txt) or already this build.
  $known = Read-Known
  $states = @{}
  foreach ($t in $Targets) {
    $states[$t.Name] = Get-State $AppDir $t $sumBak $sumOut $known
    Log ("state {0}: {1}" -f $t.Name, $states[$t.Name])
  }
  $bad = @($Targets | Where-Object { @('original', 'old-p3r', 'patched') -notcontains $states[$_.Name] })
  if ($bad.Count -gt 0) {
    throw ('Install folder is not in a known state ({0}). Run restore-p3r.ps1, or the app was updated. Aborting.' -f (($bad | ForEach-Object { $_.Name }) -join ', '))
  }
  $todo = @($Targets | Where-Object { $states[$_.Name] -ne 'patched' })
  if ($todo.Count -eq 0) { Log 'Already patched. Nothing to do.'; exit 0 }
  if ($DryRun) { Log ('DryRun: all checks passed, would write: {0}. Nothing written.' -f (($todo | ForEach-Object { $_.Name }) -join ', ')); exit 0 }

  $done = @()
  try {
    foreach ($t in $todo) {
      Copy-Verified (Join-Path $Out $t.Name) (Join-Path $AppDir $t.Rel) $sumOut[$t.Name]
      $done += $t
      Log ("wrote {0}" -f $t.Name)
    }
  } catch {
    Log "ERROR while writing: $($_.Exception.Message) - rolling back"
    foreach ($t in $done + @($Targets | Where-Object { $done -notcontains $_ })) {
      try { Copy-Verified (Join-Path $Bak $t.Name) (Join-Path $AppDir $t.Rel) $sumBak[$t.Name]; Log ("rolled back {0}" -f $t.Name) }
      catch { Log ("ROLLBACK FAILED for {0}: {1}" -f $t.Name, $_.Exception.Message) }
    }
    throw
  }

  foreach ($t in $Targets) {
    if ((Get-State $AppDir $t $sumBak $sumOut) -ne 'patched') { throw "Verification failed for $($t.Name)" }
  }
  Log 'DONE: all files are patched. Start Claude normally. If it does not open, run restore-p3r.ps1.'
} catch {
  Log "FAILED: $($_.Exception.Message)"
  exit 1
}
