# 无黑框原版 Codex 启动器：先将 ~\.codex\config.toml 的 [desktop].appearanceTheme 切回 "light"，再拉起微软商店原版 Codex。
# 由 Start-Vanilla.js 通过 wscript.exe //E:JScript 隐藏窗口调用。
[CmdletBinding()]
param(
    [string]$ConfigPath = (Join-Path $env:USERPROFILE '.codex\config.toml'),
    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$target = 'shell:AppsFolder\OpenAI.Codex_2p2nqsd0c76g0!App'

# 1. 切回浅色外观（绝不阻断启动，绝不打印配置内容）
try {
    $appearanceScript = Join-Path $PSScriptRoot 'Set-CodexDarkAppearance.ps1'
    if (Test-Path -LiteralPath $appearanceScript -PathType Leaf) {
        . $appearanceScript
        [void](Set-CodexDarkAppearance -Path $ConfigPath -Theme 'light' -Quiet)
    }
} catch {
    # 切外观失败时不阻断原版 Codex 启动
}

if ($DryRun) {
    Write-Output ('DryRun: theme=light target=' + $target)
    exit 0
}

# 2. 拉起微软商店原版 Codex
Start-Process -FilePath 'explorer.exe' -ArgumentList $target
