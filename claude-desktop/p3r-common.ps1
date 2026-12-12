# p3r-common.ps1 - shared helpers, dot-sourced by all P3R scripts.
# Messages are English on purpose: Windows PowerShell 5.1 misreads UTF-8 files without a BOM.
$ErrorActionPreference = 'Stop'
$Root    = $PSScriptRoot
$Bak     = Join-Path $Root 'backup-current'
$BakOff  = Join-Path $Root 'backup-official'
$Out     = Join-Path $Root 'out'
$LogFile = Join-Path $Root 'install.log'
$KnownFile = Join-Path $Root 'known-p3r.txt'

$Targets = @(
  @{ Name = 'app.asar';      Rel = 'resources\app.asar' },
  @{ Name = 'ion-dist.asar'; Rel = 'resources\ion-dist.asar' },
  @{ Name = 'claude.exe';    Rel = 'claude.exe' }
)

# %LOCALAPPDATA%\P3R\claude-desktop - hot-loaded web assets + mode switch.
$P3RHome = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'P3R\claude-desktop'
$P3RWeb  = Join-Path $P3RHome 'web'
$P3RMode = Join-Path $P3RHome 'mode.json'

function Write-Utf8NoBom([string]$Path, [string]$Text) {
  $enc = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllText($Path, $Text, $enc)
}

# Deploy mode.json (never overwrite an existing user config) and web assets.
function Install-WebAssets([switch]$DryRun) {
  $assets = 'p3r.css', 'p3r.js', 'p3r-web.css', 'p3r-web.js'
  foreach ($asset in $assets) {
    $source = Join-Path $Root "dist\$asset"
    if (-not (Test-Path -LiteralPath $source -PathType Leaf)) {
      throw "Theme asset missing: $source (run node build.mjs first)"
    }
  }
  if ($DryRun) {
    Log ("DryRun: would deploy {0} to {1}" -f ($assets -join ', '), $P3RWeb)
    return
  }
  New-Item -ItemType Directory -Force -Path $P3RWeb | Out-Null
  foreach ($asset in $assets) {
    Copy-Item -LiteralPath (Join-Path $Root "dist\$asset") -Destination (Join-Path $P3RWeb $asset) -Force
  }
  if (-not (Test-Path -LiteralPath $P3RMode)) {
    Write-Utf8NoBom $P3RMode ('{"enabled": true}' + "`r`n")
    Log 'mode.json created (enabled=true)'
  } else {
    Log 'mode.json already exists, left untouched'
  }
  Log ("web assets deployed to {0}" -f $P3RWeb)
}

# Set mode.json enabled flag, preserving any other user keys.
function Set-P3RMode([bool]$Enabled) {
  New-Item -ItemType Directory -Force -Path $P3RHome | Out-Null
  $obj = @{}
  if (Test-Path -LiteralPath $P3RMode) {
    try {
      $raw = Get-Content -LiteralPath $P3RMode -Raw -Encoding UTF8
      $parsed = $raw | ConvertFrom-Json
      if ($parsed) { foreach ($p in $parsed.PSObject.Properties) { $obj[$p.Name] = $p.Value } }
    } catch { }
  }
  $obj['enabled'] = $Enabled
  Write-Utf8NoBom $P3RMode (($obj | ConvertTo-Json -Compress) + "`r`n")
}

# shell:AppsFolder\<PackageFamilyName>!<AppId> resolved from the installed package.
function Get-ClaudeLaunchTarget {
  $pkg = Get-AppxPackage -Name '*Claude*' -ErrorAction SilentlyContinue |
         Sort-Object Version -Descending |
         Select-Object -First 1
  if (-not $pkg) { throw 'Claude Desktop is not installed (no AppxPackage named *Claude* found).' }
  $manifest = Get-AppxPackageManifest -Package $pkg
  $app = $manifest.Package.Applications.Application | Select-Object -First 1
  if (-not $app -or -not $app.Id) { throw 'Claude Appx manifest has no Application Id.' }
  return ('shell:AppsFolder\{0}!{1}' -f $pkg.PackageFamilyName, $app.Id)
}

# Auto-detect the Claude Desktop install directory via AppxPackage.
# Returns the app sub-folder (the one that contains claude.exe).
# Throws if Claude is not installed and no -AppDir override was given.
function Resolve-AppDir([string]$Override) {
  if ($Override) {
    if (-not (Test-Path -LiteralPath $Override)) { throw "AppDir not found: $Override" }
    return $Override
  }
  $pkg = Get-AppxPackage -Name '*Claude*' -ErrorAction SilentlyContinue |
         Sort-Object Version -Descending |
         Select-Object -First 1
  if (-not $pkg) { throw 'Claude Desktop is not installed (no AppxPackage named *Claude* found). Install it first, or pass -AppDir.' }
  $dir = Join-Path $pkg.InstallLocation 'app'
  if (-not (Test-Path -LiteralPath $dir)) { throw "Expected Claude app folder not found: $dir" }
  return $dir
}

function Log([string]$m) {
  $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m
  Write-Host $line
  Add-Content -LiteralPath $LogFile -Value $line
}

function Get-Sha([string]$p) { (Get-FileHash -Algorithm SHA256 -LiteralPath $p).Hash.ToLower() }

# Reads "<sha256> *<name>" lines (sha256sum format) into a hashtable name -> hash.
function Read-Sums([string]$f) {
  if (-not (Test-Path -LiteralPath $f)) { throw "Missing checksum file: $f" }
  $h = @{}
  foreach ($l in Get-Content -LiteralPath $f) {
    if ($l -match '^([0-9a-fA-F]{64}) \*?(.+?)\s*$') { $h[$Matches[2]] = $Matches[1].ToLower() }
  }
  return $h
}

function Assert-Sources($sumBak, $sumOut, [bool]$needOut) {
  $sets = @(,@($Bak, $sumBak))
  if ($needOut) { $sets += ,@($Out, $sumOut) }
  foreach ($t in $Targets) {
    foreach ($s in $sets) {
      $f = Join-Path $s[0] $t.Name
      if (-not (Test-Path -LiteralPath $f)) { throw "Missing file: $f" }
      if ((Get-Sha $f) -ne $s[1][$t.Name]) { throw "Checksum mismatch: $f" }
    }
  }
}

# Any claude.exe running from the install folder holds a lock and would be replaced under it.
function Assert-AppClosed([string]$appDir, [bool]$warnOnly) {
  $run = @(Get-CimInstance Win32_Process -Filter "Name='claude.exe'" |
    Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith($appDir, [StringComparison]::OrdinalIgnoreCase) })
  if ($run.Count -eq 0) { Log 'OK: no Claude process is running from the install folder'; return }
  $msg = "Claude is still running ($($run.Count) processes from $appDir). Close it completely first."
  if ($warnOnly) { Log "WARN: $msg" } else { throw $msg }
}

# Returns a hashtable of "name|sha256" keys from known-p3r.txt (empty if the file is absent).
function Read-Known {
  $s = @{}
  if (Test-Path -LiteralPath $KnownFile) {
    foreach ($l in Get-Content -LiteralPath $KnownFile) {
      if ($l -match '^([0-9a-fA-F]{64}) \*?(.+?)\s*$') { $s["$($Matches[2])|$($Matches[1].ToLower())"] = $true }
    }
  }
  return $s
}

function Get-State([string]$appDir, $t, $sumBak, $sumOut, $known) {
  $p = Join-Path $appDir $t.Rel
  if (-not (Test-Path -LiteralPath $p)) { return 'missing' }
  $h = Get-Sha $p
  if ($sumOut.ContainsKey($t.Name) -and $h -eq $sumOut[$t.Name]) { return 'patched' }
  if ($h -eq $sumBak[$t.Name]) { return 'original' }
  if ($known -and $known.ContainsKey("$($t.Name)|$h")) { return 'old-p3r' }
  return 'unknown'
}

function Copy-Verified([string]$src, [string]$dst, [string]$expect) {
  Copy-Item -LiteralPath $src -Destination $dst -Force
  if ((Get-Sha $dst) -ne $expect) { throw "Hash mismatch after copy: $dst" }
}
