# Claude Desktop — P3R Reload Signature Theme

A Persona 3 Reload–inspired skin for Claude Desktop on Windows 11.
Cobalt-blue frosted-glass sidebar, glassmorphism assistant cards, skewed input box, moon HUD, tactics panel, and a 4K60 video wallpaper.

![Claude Desktop P3R Reload Signature](../docs/previews/preview-claude.jpg)

---

## Two modes, one install

The online shell uses `https://claude.ai`. The bundled 3P gateway shell uses `app://localhost` and normally opens `/new` or `/epitaxy`. Both read the same `mode.json`:

| Mode | What it patches | Wallpaper / HUD | How to enter |
|---|---|---|---|
| **P3R 版** | Injects a tiny visual hook into `app.asar`; CSS/JS are hot-read from `%LOCALAPPDATA%\P3R\claude-desktop\web\` | Yes | Desktop shortcut, or `Start-Claude-P3R.ps1` |
| **原版干活** (vanilla) | `mode.json` → `{"enabled": false}`; no theme CSS or JS is injected in either shell | No | Desktop shortcut, or `Start-Claude-Vanilla.ps1` |

The online hook only touches the **main frame of `https://claude.ai`** when enabled: it appends `http://127.0.0.1:47319` to `media-src` and removes `upgrade-insecure-requests`, keeping every other CSP directive (including `script-src 'nonce-…' 'strict-dynamic'`) byte-for-byte. It chains onto Electron's original `onHeadersReceived` callback instead of registering a second listener. Auth, billing, checkout, upgrade pages, subframes, Artifacts and all requests/responses to Anthropic are left untouched.

The three-party gateway keeps the existing loopback media allowance. The packaged `index.html` has no static P3R assets. Styles are injected with `webContents.insertCSS` + `executeJavaScript`, so they are not subject to the page's `script-src` nonce. Edit the files under `%LOCALAPPDATA%\P3R\claude-desktop\web\` and press `Ctrl+R` — no rebuild, no reinstall.

---

To display a custom name in the lower-left 3P footer, add the optional `footerName` string to `mode.json`. It works in vanilla mode with the P3R skin disabled. Remove it or leave it blank to restore the default name.

```json
{"enabled": false, "footerName": "Local alias"}
```

## Requirements

| Item | Minimum |
|---|---|
| OS | Windows 11 (AppxPackage auto-detection requires Win 10 1809+) |
| Claude Desktop | A compatible Microsoft Store build |
| Node.js | 22 or later (LTS recommended) |
| Shell | PowerShell 5.1 or PowerShell 7+ |
| Privileges | **Administrator** (files live under `Program Files\WindowsApps`) |
| Media server | Optional — `../media-server/` on port 47319 for the video wallpaper |

> **Why admin?** Claude Desktop is an MSIX-packaged app. Its install folder is ACL-protected and requires elevation to write.

---

## First-time install (one command)

1. Start the media server in a separate terminal (see `../media-server/`).
2. **Close Claude Desktop completely** — quit from the tray icon too.
3. Open PowerShell **as Administrator**, `cd` to this folder, and run:

```powershell
powershell -ExecutionPolicy Bypass -File setup-p3r.ps1
```

`setup-p3r.ps1` will:
- Auto-detect your Claude install directory via `Get-AppxPackage`.
- Back up the original `app.asar`, `ion-dist.asar`, and `claude.exe` to `backup-official/` (only on first run; never overwrites a valid backup).
- Create `backup-current/` as the patch base.
- Run `node build.mjs` → `node patch.mjs` → `install-p3r.ps1`.
- Deploy the hot-load assets to `%LOCALAPPDATA%\P3R\claude-desktop\web\` and create `mode.json` (`{"enabled": true}`) **only if it does not already exist** — your existing choice is never overwritten.

After it finishes, start Claude normally. To get the two desktop entries:

```powershell
powershell -ExecutionPolicy Bypass -File Install-DesktopShortcuts.ps1 -DryRun   # preview
powershell -ExecutionPolicy Bypass -File Install-DesktopShortcuts.ps1           # create
```

The shortcuts point at `wscript.exe` + the VBS launchers, so no console window appears. They resolve `shell:AppsFolder\<PackageFamilyName>!<AppId>` dynamically — no version number or install path is hard-coded. Icons are extracted on this machine from the official `claude.exe` at install time; nothing trademarked is committed to the repo. Existing shortcuts are skipped unless `-Force` is passed.

### Hot reload while styling

Edit the appropriate asset pair in the hot-load directory and press `Ctrl+R`. The desktop shortcuts also switch the skin on already-open views. In the online shell, reload once if wallpaper was blocked while starting in vanilla mode.

```powershell
node build.mjs
Copy-Item -LiteralPath dist\p3r.css,dist\p3r.js,dist\p3r-web.css,dist\p3r-web.js -Destination "$env:LOCALAPPDATA\P3R\claude-desktop\web"
```

The in-page HUD has a **切回原版皮肤** switch that toggles the whole theme off without restarting.

### Manual AppDir override

If auto-detection fails (e.g. sideloaded or enterprise install):

```powershell
powershell -ExecutionPolicy Bypass -File setup-p3r.ps1 -AppDir "C:\path\to\Claude\app"
```

### Dry-run (rebuild and verify without installing)

```powershell
powershell -ExecutionPolicy Bypass -File setup-p3r.ps1 -DryRun
```

---

## Re-patching after a Claude Desktop update

After a Claude update, `setup-p3r.ps1` stops if the live files do not match the saved base or a known patch. Use a patch base for the new app version and retain the existing backups.

```powershell
# Close Claude first, then:
powershell -ExecutionPolicy Bypass -File setup-p3r.ps1
```

`patch.mjs` finds the main-process registration by **content signature**, not by the hashed `index.chunk-*.js` filename, so a renamed chunk still patches cleanly. If a future official build changes the registration shape or CSP directive layout, the patch aborts loudly instead of writing a half-patched ASAR.

---

## Tests

```powershell
node build.mjs
node patch.mjs      # generates out/ so the integration test runs too
node --test tests
```

Coverage:
- chained `onHeadersReceived`: enabled/disabled, `script-src 'nonce-…'` preserved, non-`claude.ai` / subframe / cancel pass-through, idempotent `media-src`;
- URL allow/deny list (login, oauth, signup, billing, checkout, upgrade, lookalike hosts);
- `mode.json` tolerance (missing, malformed, non-boolean values);
- content-scan patch core (single registration, multiple/absent refusal, already-patched refusal, ASAR syntax gate);
- PowerShell 5.1 parse of every script + UTF-8 BOM on Chinese scripts;
- VBS hidden-launch flags and dynamic `shell:AppsFolder` target;
- generated `out/` ASAR integrity, header-hash swap, hook/ion markers and re-parse.

`tests/out.test.mjs` skips itself when `out/` has not been generated yet.

---

## Restoring the original files

### Restore from backup-current (keeps any zh-CN localisation you may have applied)

Double-click `restore-p3r.bat`, or run:

```powershell
powershell -ExecutionPolicy Bypass -File restore-p3r.ps1
```

### Restore pristine official files from backup-official

Double-click `restore-official.bat`, or run:

```powershell
powershell -ExecutionPolicy Bypass -File restore-p3r.ps1 -Official
```

Restore only from a backup that matches the installed Claude version.

---

## Project layout

```
claude-desktop/
  src/
    p3r.css          3P hot-load stylesheet
    p3r.js           3P hot-load runtime (wallpaper, HUD, tactics panel, effects)
    p3r-web.css      Online hot-load stylesheet (scoped to html:not(.p3r-original))
    p3r-web.js       Online hot-load runtime (HUD, original-skin switch, wallpaper)
    p3r-main.js      Visual-only main-process hook injected into app.asar
  lib/
    asar.mjs         ASAR read/rebuild/hash-swap helpers
    css-scope.mjs    Dependency-free CSS scoper (guards selectors, keeps @rules)
    patch-core.mjs   Content-scan locators + hook injection + legacy CSP migration
  tools/
    build-web-theme.mjs  Generates p3r-web.* from p3r.* (scoped, titlebar-aware)
  build.mjs          Copies/validates src/ -> dist/
  patch.mjs          app.asar hook + CSP migration, ion-dist legacy theme removal, exe hash swap,
                     full ASAR/SHA256 self-checks -> out/
  setup-p3r.ps1      One-shot backup + build + patch + install + web-asset deploy
  install-p3r.ps1    Install out/ into the Claude app directory
  restore-p3r.ps1    Restore original files from backup-current or backup-official
  p3r-common.ps1     Shared helpers (paths, mode.json, shell:AppsFolder, web deploy)
  Start-Claude-P3R.ps1      Set enabled=true, launch the official app
  Start-Claude-Vanilla.ps1  Set enabled=false, launch the official app
  Install-DesktopShortcuts.ps1  Create both desktop shortcuts (icon extracted locally)
  launch/
    Claude-P3R.vbs        Hidden-window launcher for the P3R entry
    Claude-Vanilla.vbs    Hidden-window launcher for the vanilla entry
  tests/             node:test suites (hook, patch core, scripts, generated out/)
  restore-p3r.bat    Double-click shortcut for restore-p3r.ps1
  restore-official.bat  Double-click shortcut for restore-p3r.ps1 -Official
  README.md          This file

  backup-official/   Created on first run — pristine signed originals (git-ignored)
  backup-current/    Created on first run — patch base (git-ignored)
  dist/              Build output from build.mjs (git-ignored)
  out/               Patched files from patch.mjs, ready to install (git-ignored)
```

---

## Media server

The wallpaper is served from the companion media server on `http://127.0.0.1:47319`. Start it before opening Claude:

```powershell
node ../media-server/server.mjs
```
Or double-click `../media-server/Start-MediaServer.cmd` (see [`../media-server/README.md`](../media-server/README.md)).

Both editions play the local WebM streams directly. The HUD and theme become ready independently of video loading. If a stream fails, the card shows its load state and the replay button retries it.

Main-process hook changes require reinstalling the patch. CSS and JS updates for either shell support Ctrl+R.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Claude Desktop is not installed` | Pass `-AppDir` manually, or reinstall Claude from the Store |
| `Install folder is not in a known state` | Run `restore-p3r.ps1` first to get back to a clean base, then re-run `setup-p3r.ps1` |
| Claude will not start after patching | Run `restore-p3r.bat` to roll back; check Node.js version (`node --version`, need 22+) |
| Black input box / transparent tool rows | Make sure the CSS was rebuilt after the latest source edit (`node build.mjs`) |
| Wallpaper not showing | Verify the media server is running on port 47319 |
| Online theme does nothing | Check `%LOCALAPPDATA%\P3R\claude-desktop\mode.json` has `"enabled": true`, and `web\p3r-web.css` / `p3r-web.js` exist; then `Ctrl+R` |
| Theme flashes then disappears on reload | The hook re-injects on `did-finish-load`; if it persists, confirm no password/auth page is open (those are excluded) |
| `mode.json` got corrupted | Delete it or set `{"enabled": true}`; a missing/malformed file safely defaults to enabled |
| Desktop shortcuts missing | Run `Install-DesktopShortcuts.ps1` (use `-DryRun` to preview) |
| Shortcut opens vanilla unexpectedly | It reads the live `mode.json`; the P3R shortcut rewrites it to `{"enabled": true}` before launch |

---

## Safety notes

- This tool modifies **local app files only**. It does not touch the network stack, registry, or system files outside the Claude install directory.
- The online hook never registers `onBeforeSendHeaders`, never reads or edits cookies, OAuth tokens, request bodies, or business IPC, and never registers a second `onHeadersReceived`. It chains onto the existing official handler and only edits the main-frame CSP of `https://claude.ai`.
- In vanilla mode (`mode.json` → `{"enabled": false}`) the hook returns every response unchanged and injects no CSS/JS.
- `backup-official/` is intentionally never overwritten once created. It is your safety net.
- Never run `git clean` or delete `backup-official/` while Claude is patched.
- No Claude trademark icon is stored in this repository; shortcuts extract it locally from the installed official `claude.exe`.
