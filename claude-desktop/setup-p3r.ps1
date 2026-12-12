# setup-p3r.ps1 - First-run one-shot setup: backup -> build -> patch -> install.
# Run as Administrator. Close Claude Desktop completely before running.
# Usage: powershell -ExecutionPolicy Bypass -File setup-p3r.ps1 [-AppDir <path>] [-DryRun]
#
# What it does:
#   1. Auto-detects (or uses -AppDir) the Claude Desktop install directory.
#   2. Creates backup-official/ from the live install if it does not already exist.
#   3. Uses backup-current/ or creates it once on first install.
#   4. Runs: node build.mjs -> node patch.mjs -> install-p3r.ps1
#
# -DryRun rebuilds local outputs but never creates backups or installs files.
param([string]$AppDir, [switch]$DryRun)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'p3r-common.ps1')
$AppDir = Resolve-AppDir $AppDir

function Write-Sums([string]$dir, $targets) {
  $lines = foreach ($t in $targets) {
    $fp = Join-Path $dir $t.Name
    if (Test-Path -LiteralPath $fp) {
      $h = Get-Sha $fp
      "$h *$($t.Name)"
    }
  }
  Set-Content -LiteralPath (Join-Path $dir 'SHA256.txt') -Value $lines -Encoding ASCII
}

try {
  Log "setup start AppDir=$AppDir"

  # --- Step 1: backup-official (never overwrite if already valid) ---
  $offTargets = $Targets + @(@{ Name = 'cowork-svc.exe'; Rel = 'resources\cowork-svc.exe' })
  $needOff = $true
  if (Test-Path -LiteralPath (Join-Path $BakOff 'SHA256.txt')) {
    try {
      $s = Read-Sums (Join-Path $BakOff 'SHA256.txt')
      $ok = $true
      foreach ($t in $Targets) {
        $f = Join-Path $BakOff $t.Name
        if (-not (Test-Path -LiteralPath $f) -or (Get-Sha $f) -ne $s[$t.Name]) { $ok = $false; break }
      }
      if ($ok) { Log 'backup-official already valid, skipping'; $needOff = $false }
    } catch { }
  }
  if ($needOff) {
    if ($DryRun -or (Test-Path -LiteralPath $BakOff)) {
      throw 'Missing or invalid backup-official. No backup-official files were written.'
    }
    Log 'Creating backup-official ...'
    New-Item -ItemType Directory -Force -Path $BakOff | Out-Null
    foreach ($t in $offTargets) {
      $src = Join-Path $AppDir $t.Rel
      if (Test-Path -LiteralPath $src) {
        Copy-Item -LiteralPath $src -Destination (Join-Path $BakOff $t.Name) -Force
        Log ("  backed up official $($t.Name)")
      }
    }
    Write-Sums $BakOff $offTargets
    Log 'backup-official created'
  }

  # --- Step 2: backup-current (protected patch base) ---
  $known = Read-Known
  $outSums = @{}
  if (Test-Path -LiteralPath (Join-Path $Out 'SHA256.txt')) {
    try { $outSums = Read-Sums (Join-Path $Out 'SHA256.txt') } catch { $outSums = @{} }
  }
  $needBak = $true
  if (Test-Path -LiteralPath (Join-Path $Bak 'SHA256.txt')) {
    try {
      $s = Read-Sums (Join-Path $Bak 'SHA256.txt')
      $ok = $true
      foreach ($t in $Targets) {
        $f = Join-Path $Bak $t.Name
        if (-not (Test-Path -LiteralPath $f) -or (Get-Sha $f) -ne $s[$t.Name]) { $ok = $false; break }
      }
      if ($ok) {
        $liveUnknown = $false
        foreach ($t in $Targets) {
          if ((Get-State $AppDir $t $s $outSums $known) -eq 'unknown') { $liveUnknown = $true; break }
        }
        if ($liveUnknown) {
          Log 'Installed Claude files are unfamiliar to this backup and recorded builds.'
        } else {
          Log 'backup-current already valid for current Claude Desktop version'
          $needBak = $false
        }
      }
    } catch { }
  }
  if ($needBak) {
    if ($DryRun -or (Test-Path -LiteralPath $Bak)) {
      throw 'Missing, invalid or incompatible backup-current. No backup-current files were written.'
    }
    Log 'Creating backup-current ...'
    New-Item -ItemType Directory -Force -Path $Bak | Out-Null
    foreach ($t in $Targets) {
      $live = Join-Path $AppDir $t.Rel
      $liveHash = Get-Sha $live
      $isKnownPatched = ($outSums.ContainsKey($t.Name) -and $liveHash -eq $outSums[$t.Name]) -or $known.ContainsKey("$($t.Name)|$liveHash")
      if ($isKnownPatched -and (Test-Path -LiteralPath (Join-Path $BakOff $t.Name))) {
        Copy-Item -LiteralPath (Join-Path $BakOff $t.Name) -Destination (Join-Path $Bak $t.Name) -Force
        Log ("  live $($t.Name) is already a P3R build; using backup-official as base")
      } else {
        Copy-Item -LiteralPath $live -Destination (Join-Path $Bak $t.Name) -Force
      }
    }
    Write-Sums $Bak $Targets
    Log 'backup-current created'
  }

  # --- Step 3: node build.mjs ---
  Push-Location $PSScriptRoot
  try {
    Log 'Running: node build.mjs'
    $buildOut = & node (Join-Path $PSScriptRoot 'build.mjs') 2>&1
    $buildOut | ForEach-Object { Log "  [build] $_" }
    if ($LASTEXITCODE -ne 0) { throw "node build.mjs failed (exit $LASTEXITCODE)" }

    # --- Step 4: node patch.mjs ---
    $jsPath  = Join-Path $PSScriptRoot 'dist\p3r.js'
    Log 'Running: node patch.mjs'
    $patchOut = & node (Join-Path $PSScriptRoot 'patch.mjs') 2>&1
    $patchOut | ForEach-Object { Log "  [patch] $_" }
    if ($LASTEXITCODE -ne 0) { throw "node patch.mjs failed (exit $LASTEXITCODE)" }
  } finally {
    Pop-Location
  }

  # --- Step 5: install-p3r.ps1 ---
  $installArgs = @('-ExecutionPolicy', 'Bypass', '-File', (Join-Path $PSScriptRoot 'install-p3r.ps1'), '-AppDir', $AppDir)
  if ($DryRun) { $installArgs += '-DryRun' }
  Log ('Running: install-p3r.ps1' + $(if ($DryRun) { ' -DryRun' } else { '' }))
  & powershell @installArgs
  if ($LASTEXITCODE -ne 0) { throw "install-p3r.ps1 failed (exit $LASTEXITCODE)" }

  # --- Step 6: hot-load assets + mode.json under %LOCALAPPDATA%\P3R\claude-desktop ---
  if ($DryRun) { Install-WebAssets -DryRun } else { Install-WebAssets }

  Log 'setup complete.'
} catch {
  Log "FAILED: $($_.Exception.Message)"
  exit 1
}
