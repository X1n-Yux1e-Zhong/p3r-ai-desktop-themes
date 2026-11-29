# Antigravity — P3R Reload Signature 皮肤预设

面向 Google Antigravity 的 P3R Reload Signature 主题预设（`presets/p3r.css` + `presets/p3r.js`），基于开源补丁框架 [`chuanban-antigravity-theme-patch`](https://github.com/Anarcadia/chuanban-antigravity-theme-patch) 的热重载用户层运行，不修改客户端安装包。

![Antigravity P3R Reload Signature](../docs/previews/preview-antigravity.jpg)

## 前置条件

1. 已按 [`chuanban-antigravity-theme-patch`](https://github.com/Anarcadia/chuanban-antigravity-theme-patch) 说明安装好底座补丁（`%USERPROFILE%\.gemini\antigravity\theme-patch` 存在且正常运行），并**在 Antigravity 外观设置中切换为深色模式（Dark Mode）**。
2. 已按 [`../media-server/README.md`](../media-server/README.md) 启动本地壁纸服务（`http://127.0.0.1:47319/health` 返回 `{"ok":true,...}`）。

## 安装与启用

```powershell
powershell -ExecutionPolicy Bypass -File .\Install-Antigravity-P3R.ps1
```

脚本会自动：
- 首次安装时把你原有的 `user\custom.css` 和 `user\custom.js` 备份到 `user\p3r-backup\`；
- 复制 `p3r.css` 与 `p3r.js` 到 `user\presets\` 并启用到 `user\custom.css` / `user\custom.js`；
- 依赖 `theme-patch` 热重载机制立即生效（无需重装客户端）。

## 一键还原

```powershell
powershell -ExecutionPolicy Bypass -File .\Install-Antigravity-P3R.ps1 -Restore
```
