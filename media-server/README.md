# P3R 公共动态壁纸媒体服务 (`media-server`)

监听 `http://127.0.0.1:47319`，为 Antigravity、Codex Desktop、Claude Desktop 三端同时提供本地 HTTP Range 视频流，仅绑定本机回环地址，不对外网暴露。

## 1. 内置视频素材

本目录 `videos/` 已自带两段 4K60 VP9 WebM 动态背景视频（可直接启动，无需额外下载；也可按同名替换为你喜欢的自定义视频）：

| 文件名 | 用途 | 推荐规格 |
| :--- | :--- | :--- |
| `p3_intro.webm` | 启动/首次显现时的入场过渡动画 | 1920×1080 或 3840×2160，60fps，VP9 WebM |
| `p3_loop.webm` | 入场结束后的无缝循环水下背景 | 1920×1080 或 3840×2160，60fps，VP9 WebM |

> 也可以通过环境变量 `P3R_MEDIA_DIR` 指定自定义视频目录（无需复制大文件）。

## 2. 启动与开机自启

- **手动启动（当前会话）**：双击 `Start-MediaServer.cmd` 或运行 `node server.mjs`。
- **注册 Windows 开机静默自启**：
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\Install-Autostart.ps1
  ```
- **取消开机自启**：
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\Install-Autostart.ps1 -Uninstall
  ```

## 3. 检查运行状态

在浏览器或终端访问 `http://127.0.0.1:47319/health`，返回如下内容即表示服务与两段视频均已就绪：

```json
{"ok":true,"introReady":true,"loopReady":true}
```
