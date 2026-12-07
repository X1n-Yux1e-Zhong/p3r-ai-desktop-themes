# P3R Reload Signature — AI Desktop Theme Suite

[![Bilibili 演示视频](https://img.shields.io/badge/Bilibili-%E5%AE%9E%E6%9C%BA%E6%BC%94%E7%A4%BA%E8%A7%86%E9%A2%91-00A1D6?style=for-the-badge&logo=bilibili&logoColor=white)](https://www.bilibili.com/video/BV15F1QzPErw/)

一套面向 Windows 11 的 **Persona 3 Reload (P3R) Reload Signature** 三端统一动态皮肤套件，覆盖以下三个桌面 AI 客户端：

1. **Google Antigravity**（`antigravity/`）— 基于 [`chuanban-antigravity-theme-patch`](https://github.com/Anarcadia/chuanban-antigravity-theme-patch) 自定义预设
2. **Codex Desktop**（`codex/`）— Windows Store 版非侵入式运行时皮肤
3. **Claude Desktop**（`claude-desktop/`）— 本地补丁构建与一键安装/回滚方案

三端共用同一套本地 4K60 动态壁纸服务（`media-server/`，监听 `http://127.0.0.1:47319`），并统一配备深海蓝毛玻璃卡片、白色斜切高亮侧边栏、可拖拽月相 HUD、可拖拽月光馆纯矢量校徽与 `TACTICS` 实时控制面板。

> **免责与版权声明**：本项目为非商用粉丝二创 UI 皮肤，与 ATLUS / SEGA、Google、OpenAI、Anthropic 均无官方关联。仓库**不包含**任何客户端安装包或官方二进制文件；随附的背景素材仅用于非商用个人桌面美化，版权归 ATLUS / SEGA 所有（如有版权方要求将立即下架）。修改桌面客户端存在随官方更新失效的风险，请务必保留备份并自行承担使用风险。

---

## 实机效果预览

### 完整动态演示视频（Bilibili）

> 🎬 **4K60 动态背景与三端实机效果**：点击前往 B 站观看 👉 [P3R 风格 AI Harness 主题：支持 Claude Desktop / Codex / Antigravity（4K60动态背景）](https://www.bilibili.com/video/BV15F1QzPErw/)

### Google Antigravity
![Antigravity P3R Reload Signature](docs/previews/preview-antigravity.jpg)

### Claude Desktop
![Claude Desktop P3R Reload Signature](docs/previews/preview-claude.jpg)

### Codex Desktop
![Codex Desktop P3R Reload Signature](docs/previews/preview-codex.jpg)

---

## 目录结构

```text
p3r-ai-desktop-themes/
├── README.md                 # 本说明文档
├── LICENSE                   # MIT 协议与粉丝二创声明
├── .gitignore                # 屏蔽登录态、客户端二进制、视频素材与日志
├── media-server/             # 公共本地 4K60 动态壁纸服务（三端共享）
├── antigravity/              # Google Antigravity 主题预设与安装/还原脚本
├── codex/                    # Codex Desktop 非侵入式运行时皮肤与自测套件
└── claude-desktop/           # Claude Desktop 自动备份/补丁构建与安装/还原脚本
```

---

## 环境要求

- **操作系统**：Windows 11（x64）
- **运行环境**：Node.js `>= 22.0.0`（可从 [nodejs.org](https://nodejs.org/) 安装）
- **外观模式（重要）**：**三个客户端（Antigravity / Codex Desktop / Claude Desktop）请全部切换为深色模式（Dark Mode）**，否则浅色配色会与深海蓝毛玻璃和动态壁纸冲突
- **视频素材**：仓库已内置 4K60 双段动态背景（`media-server/videos/p3_intro.webm` 与 `p3_loop.webm`），开箱即用，也可自行替换为其他 VP9 WebM 视频。

---

## 快速开始

### 第 1 步：启动公共壁纸服务

1. 双击运行 `media-server/Start-MediaServer.cmd`（或用 PowerShell 注册开机静默自启，见 [`media-server/README.md`](media-server/README.md)）。
2. 浏览器访问 `http://127.0.0.1:47319/health`，返回 `{"ok":true,"introReady":true,"loopReady":true}` 即就绪。

### 第 2 步：按需安装各客户端皮肤

| 客户端 | 目录 | 安装说明 | 还原/卸载 |
| :--- | :--- | :--- | :--- |
| **Google Antigravity** | [`antigravity/`](antigravity/README.md) | 先装前置框架 `chuanban-antigravity-theme-patch`，再运行 `Install-Antigravity-P3R.ps1` | 运行 `Install-Antigravity-P3R.ps1 -Restore` |
| **Codex Desktop** | [`codex/`](codex/README.md) | 双击 `codex/Start-P3R.cmd`（无需管理员权限，不改官方文件） | 双击 `codex/Restore-Codex.cmd` |
| **Claude Desktop** | [`claude-desktop/`](claude-desktop/README.md) | 关闭 CC 后以管理员身份运行 `claude-desktop/setup-p3r.ps1` | 双击 `claude-desktop/restore-official.bat` |

---

## 更新日志

### `v1.1.0`（2026-12-07）
- **三端统一 · 悬浮球隐身与召回**：新增 `TACTICS` 面板开关「隐藏校徽悬浮球」，隐藏后右缘常驻一枚极细的 P3R 斜切拉片（`#3cf2ff` 左亮边、竖排 `P3R`、悬停转 `#f4e818`），四角零圆角；`Alt+Shift+P` 随处召回浮动面板，开屏时自动校正位置并避开内置浏览器分屏区域。
- **Google Antigravity**：修复内置浏览器分屏时动态壁纸与月相 HUD 压盖网页视口的问题 —— 壁纸与月相改为按分屏边界动态避让，分屏关闭后自动恢复；月相与校徽在窄区自动移出或暂时隐藏，不再互相遮挡。
- **Google Antigravity**：思考中 / 正在工作条改为正宗 P3R 规格——零圆角 + 右侧凌厉斜切、轻透钴蓝毛玻璃、`1.5px` 青蓝描边、左侧 `3.5px` SP 黄强调条、亮白文字，与 Codex、Claude 三端统一。
- **Codex Desktop**：补齐命令执行摘要行、耗时折叠行与系统提示 / 限额行的深海蓝毛玻璃战术底条，解决这些行裸飘在壁纸上难以阅读的问题；提示行额外带琥珀色左侧强调条。
- **Codex Desktop**：新增 `open-uri.mjs` / `open-uri.vbs` 与 `Set-CodexUriHandler.ps1`，支持通过 `codex://` URI 直接跳转到指定会话线程，便于调试与外部联动。
- **Claude Desktop**：修复审批卡片 Primary 主按钮（含 `SplitDropdownButton`）被全局白字规则刷成白底白字不可见的问题，主按钮改为深藏蓝字 + 白底 + 电光青悬停，次按钮改深蓝青边，全部零圆角；审批卡外层多层套框与纯黑宽条清理干净，只保留 `[data-approval-card-root]` 一张 P3R 卡片。
- **Claude Desktop**：右侧分屏 / 侧栏由半透明改为实底深海蓝 + 左侧青色边线，修复分屏内容穿透到壁纸的问题。
- **Claude Desktop**：输入框统一为不对称斜切梯形，聚焦时整圈由青蓝扫向 SP 黄；正文字号全线收敛为 `14px / 20px`，消除与原生组件的大小断层。
- **Claude Desktop**：常驻右缘 P3R 拉片与 `Alt+Shift+P` 召回与前两端对齐，隐藏校徽后仍可随时唤回控制面板。

### `v1.0.3`（2026-12-06）
- **Codex / ChatGPT Desktop**：补齐 ChatGPT 聊天侧边栏行（`[data-sidebar-archive-chatgpt-id]`）的 P3R 白色斜切高亮名片、直角、悬停蓝光与最近列表分页兼容。
- **Codex / ChatGPT Desktop**：修复 ChatGPT 视图输入框右侧按钮组出现原生实心深灰底条的问题，并为 ChatGPT 与 Codex 原生主输入框（对话页与首页）统一补齐左右安全留白与浅底斜切，彻底避免按钮及文本贴边压框。
- **Codex / ChatGPT Desktop**：同步 ChatGPT 视图输入框字体（字重 `600`、字距 `0.015em`）与 P3R 亮黄光标，与 Codex 输入框保持一致。
- **Google Antigravity**：同步底部 Lexical 输入框与占位符字体为 P3R 正文粗细与字距，消除底层等距更纱 400 字重断层。

### `v1.0.2`（2026-12-05）
- **Codex / ChatGPT Desktop**：修复 ChatGPT 视图下宽表格（DIL Table 与 Markdown 宽表）因负外边距和全屏列宽外扩捅出 P3R 回复卡片右边框的问题，改为限制在卡片内宽并支持内部横向滚动。
- **Codex / ChatGPT Desktop**：补齐 ChatGPT 视图（对话页与首页）底部主输入框的 P3R 青蓝/亮黄斜切外框适配，解决退回原生灰条的问题。

### `v1.0.1`（2026-12-04）
- **Codex Desktop**：修复 New Chat / Home 首页视图下输入框叠加原生深灰圆角底框的问题，完整恢复 P3R 青蓝/亮黄斜切外框。
- **Codex Desktop**：适配 Home 页顶部工作区工具栏（Action Bar / Utility Rail），去除原生灰底与向下叠层遮挡，统一为 P3R 深蓝毛玻璃与青蓝描边风格。

### `v1.0.0`（2026-11-30）
- 首次发布 Antigravity、Codex Desktop、Claude Desktop 三端统一的 P3R Reload Signature 皮肤套件，内置 4K60 动态壁纸与 Codex 静态降级素材、三端实机截图及 Bilibili 演示视频。

---

## 致谢与说明

- Antigravity 皮肤运行于开源项目 [`Anarcadia/chuanban-antigravity-theme-patch`](https://github.com/Anarcadia/chuanban-antigravity-theme-patch) 之上，感谢原作者提供的插件化热重载底座。
- Codex 模块的第三方改编声明见 [`codex/THIRD-PARTY-NOTICES.md`](codex/THIRD-PARTY-NOTICES.md)。
- 本套三端皮肤由作者主导审美设计与验收，借助 Antigravity、Codex、Claude 协作开发并开源分享。
