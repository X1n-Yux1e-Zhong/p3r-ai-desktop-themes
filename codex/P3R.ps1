[CmdletBinding()]
param(
    [ValidateSet('Start', 'Reload', 'Status', 'Restore')]
    [string]$Action = 'Start',
    [string]$AssetsDirectory = (Join-Path $PSScriptRoot 'assets'),
    [string]$StateDirectory
)

$ErrorActionPreference = 'Stop'

function Get-PathId([string]$Path) {
    $hash = [Security.Cryptography.SHA256]::Create()
    try {
        $normalized = $Path.TrimEnd([char[]]'\/').ToUpperInvariant()
        return [BitConverter]::ToString($hash.ComputeHash([Text.Encoding]::UTF8.GetBytes($normalized))).Replace('-', '')
    } finally { $hash.Dispose() }
}

if (-not $PSBoundParameters.ContainsKey('StateDirectory')) {
    $localData = [Environment]::GetFolderPath([Environment+SpecialFolder]::LocalApplicationData)
    $checkoutId = (Get-PathId $PSScriptRoot).Substring(0, 16)
    $StateDirectory = Join-Path (Join-Path $localData 'CodexP3R') $checkoutId
}
$windowsApps = Join-Path $env:ProgramFiles 'WindowsApps'
$package = Get-AppxPackage -Name 'OpenAI.Codex' -ErrorAction SilentlyContinue |
    Where-Object PackageFamilyName -EQ 'OpenAI.Codex_2p2nqsd0c76g0' |
    Sort-Object Version -Descending | Select-Object -First 1

if ($package) {
    $executable = Join-Path $package.InstallLocation 'app\ChatGPT.exe'
} else {
    $packagePattern = '^' + [regex]::Escape($windowsApps) +
        '\\OpenAI\.Codex_[\d.]+_(x64|arm64)__2p2nqsd0c76g0\\app\\ChatGPT\.exe$'
    $executable = Get-Process -Name ChatGPT -ErrorAction SilentlyContinue |
        Where-Object { $_.Path -match $packagePattern } |
        Select-Object -ExpandProperty Path -First 1
}

if (-not $executable -or -not (Test-Path -LiteralPath $executable -PathType Leaf)) {
    throw 'The official Windows Store Codex executable could not be resolved.'
}
if (-not $executable.StartsWith($windowsApps + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'The Codex package path is outside WindowsApps.'
}

$node = (Get-Command node.exe -ErrorAction Stop).Source
$nodeVersion = (& $node --version).TrimStart('v').Split('.')[0]
if ([int]$nodeVersion -lt 22) { throw 'Node.js 22 or newer is required.' }

$statePath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($StateDirectory)
$assetPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($AssetsDirectory)
$pathId = Get-PathId $statePath
$mutex = [Threading.Mutex]::new($false, ('Local\CodexP3R-' + $pathId))
$ownsMutex = $false
$arguments = @(
    (Join-Path $PSScriptRoot 'src\session.mjs'),
    $Action.ToLowerInvariant(),
    $executable,
    $statePath,
    $assetPath
)
try {
    try { $ownsMutex = $mutex.WaitOne(45000) }
    catch [Threading.AbandonedMutexException] { $ownsMutex = $true }
    if (-not $ownsMutex) { throw 'Another P3R command is still working.' }
    if ($Action -eq 'Start') {
        # Switch Codex to the dark appearance before launch. Never blocks startup.
        try {
            . (Join-Path $PSScriptRoot 'Set-CodexDarkAppearance.ps1')
            [void](Set-CodexDarkAppearance -Theme 'dark')
        } catch {
            Write-Warning ('Codex appearance was not applied (starting anyway): ' + $_.Exception.Message)
        }
    } elseif ($Action -eq 'Restore') {
        # Switch Codex back to the light appearance on restore. Never blocks restore.
        try {
            . (Join-Path $PSScriptRoot 'Set-CodexDarkAppearance.ps1')
            [void](Set-CodexDarkAppearance -Theme 'light')
        } catch {
            Write-Warning ('Codex light appearance was not applied (restoring anyway): ' + $_.Exception.Message)
        }
    }
    & $node @arguments
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
    if ($ownsMutex) { $mutex.ReleaseMutex() }
    $mutex.Dispose()
}
