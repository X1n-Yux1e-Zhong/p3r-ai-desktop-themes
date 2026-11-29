# Codex P3R Reload Signature

适用于 Microsoft Store 版 Codex Desktop 的 Windows 主题。它提供动态壁纸、深蓝毛玻璃、月相和生成状态 HUD，以及可拖拽的 TACTICS 控制面板。

![Codex Desktop P3R Reload Signature](../docs/previews/preview-codex.jpg)

## 环境要求

- Windows 11 和通过 Microsoft Store 安装的 Codex Desktop（**请在 Codex 设置中切换为深色模式 / Dark Mode**）。
- Node.js 22 或更高版本，且 `node.exe` 在 `PATH` 中。无需安装 npm 依赖。
- 启用主题前，先双击 `../media-server/Start-MediaServer.cmd` 启动公共媒体服务。使用自备视频时，按[媒体服务说明](../media-server/README.md)准备文件。

## 启用、刷新与还原

| 入口 | 操作 |
| --- | --- |
| `Start-P3R.cmd` | 双击启用主题并打开受管 Codex 窗口。首次打开独立配置时可能需要登录。已启用时，重复运行会在同一窗口刷新主题。 |
| `Reload-P3R.cmd` | 受管主题窗口打开时，双击重新读取样式、脚本和静态素材。 |
| `Restore-Codex.cmd` | 双击从受管窗口卸载主题，恢复 Codex 原生外观并保留窗口和独立配置。 |

可运行 `powershell.exe -NoProfile -File .\P3R.ps1 -Action Status` 查看状态。独立配置和控制器状态默认写入 `%LOCALAPPDATA%\CodexP3R\<目录标识>`，其中目录标识由当前检出路径生成。还原后可再次运行 `Start-P3R.cmd` 启用。主题窗口打开期间，Electron 的调试端口绑定在本机回环地址。关闭该窗口会结束其调试端口。

## 壁纸与静态降级

视频只从 `http://127.0.0.1:47319` 读取。媒体服务的 `/health` 返回 `introReady` 和 `loopReady`，可用来确认自备视频是否就绪。

遇到视频不可用时，主题会自动使用本目录 `assets/` 中已内置的三张静态降级素材（`shenti_1080p.webp`、`lingdai.webp`、`yanjing.webp`）。也可以在启动时通过参数指定自定义素材目录。

```powershell
powershell.exe -NoProfile -File .\P3R.ps1 -Action Start -AssetsDirectory '你的素材目录'
```

静态文件缺失或不齐时，主题会自动回退到内置深蓝样式。

## 自测

在本目录打开 PowerShell。

```powershell
node --test

$tokens = $null
$errors = $null
$scriptPath = (Resolve-Path -LiteralPath .\P3R.ps1).Path
[void][System.Management.Automation.Language.Parser]::ParseFile($scriptPath, [ref]$tokens, [ref]$errors)
if ($errors) {
    $errors | Out-String | Write-Error
    exit 1
}
'PowerShell syntax OK'
```

以下可选冒烟测试使用独立的 Microsoft Edge 测试配置与合成页面。

```powershell
node tests/visual-smoke.mjs
node tests/signature-smoke.mjs
```

- `visual-smoke.mjs` 自带合成 WebP 测试数据，验证画布及切换、兼容降级和清理。
- `signature-smoke.mjs` 验证布局、面板和清理。若媒体服务提供两段 4K 测试视频，可临时设置 `$env:P3R_TEST_REAL_VIDEO = '1'` 再运行该脚本，检查视频解码和衔接。
- Edge 安装在非默认位置时，将 `P3R_TEST_EDGE` 设为其可执行文件路径。

## 许可

本项目是受《女神异闻录 3 Reload》启发的非官方粉丝主题。仓库代码遵循[上层 MIT 许可证](../LICENSE)，改编代码的署名见[第三方声明](THIRD-PARTY-NOTICES.md)。
