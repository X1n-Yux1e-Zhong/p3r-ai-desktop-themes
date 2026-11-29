# Claude Desktop — P3R Reload Signature Theme

A Persona 3 Reload–inspired skin for Claude Desktop on Windows 11.
Cobalt-blue frosted-glass sidebar, glassmorphism assistant cards, skewed input box, moon HUD, tactics panel, and a 4K60 video wallpaper.

![Claude Desktop P3R Reload Signature](../docs/previews/preview-claude.jpg)

---

## Requirements

| Item | Minimum |
|---|---|
| OS | Windows 11 (AppxPackage auto-detection requires Win 10 1809+) |
| Claude Desktop | Any current release from the Microsoft Store (**Dark Mode required**) |
| Node.js | 22 or later (LTS recommended) |
| Shell | PowerShell 5.1 or PowerShell 7+ |
| Privileges | **Administrator** (files live under `Program Files\WindowsApps`) |
| Media server | `../media-server/` must be running on port 47319 before you open Claude |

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

After it finishes, start Claude normally.

### Manual AppDir override

If auto-detection fails (e.g. sideloaded or enterprise install):

```powershell
powershell -ExecutionPolicy Bypass -File setup-p3r.ps1 -AppDir "C:\path\to\Claude\app"
```

### Dry-run (check without writing)

```powershell
powershell -ExecutionPolicy Bypass -File setup-p3r.ps1 -DryRun
```

---

## Re-patching after a Claude Desktop update

Every time Anthropic ships a Claude Desktop update, the MSIX installer overwrites the patched files with fresh originals. Just run `setup-p3r.ps1` again — it detects the new version, refreshes `backup-current/`, rebuilds, and re-patches.

```powershell
# Close Claude first, then:
powershell -ExecutionPolicy Bypass -File setup-p3r.ps1
```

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

> **Risk notice:** `backup-official/` is written once on first setup and never updated automatically. If you need to restore after a Claude update, run `setup-p3r.ps1` first (which refreshes `backup-current/`), then restore from `backup-current/`.

---

## Project layout

```
claude-desktop/
  src/
    p3r.css          Theme stylesheet (~54 KB)
    p3r.js           Runtime JS (wallpaper, HUD, tactics panel, effects)
  lib/
    asar.mjs         ASAR read/rebuild/hash-swap helpers
  build.mjs          Copies src/ -> dist/, runs basic sanity checks
  patch.mjs          Injects CSS/JS into ion-dist.asar, patches CSP in app.asar,
                     swaps SHA-256 headers in claude.exe
  setup-p3r.ps1      One-shot first-run + re-patch script (backup + build + patch + install)
  install-p3r.ps1    Install out/ into the Claude app directory
  restore-p3r.ps1    Restore original files from backup-current or backup-official
  p3r-common.ps1     Shared PowerShell helpers (dot-sourced by other scripts)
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

The theme falls back to a `fetch → blob:` URL automatically if the direct HTTP stream is not available within 2 seconds.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Claude Desktop is not installed` | Pass `-AppDir` manually, or reinstall Claude from the Store |
| `Install folder is not in a known state` | Run `restore-p3r.ps1` first to get back to a clean base, then re-run `setup-p3r.ps1` |
| Claude will not start after patching | Run `restore-p3r.bat` to roll back; check Node.js version (`node --version`, need 22+) |
| Black input box / transparent tool rows | Make sure the CSS was rebuilt after the latest source edit (`node build.mjs`) |
| Wallpaper not showing | Verify the media server is running on port 47319 |

---

## Safety notes

- This tool modifies **local app files only**. It does not touch the network, registry, or system files outside the Claude install directory.
- `backup-official/` is intentionally never overwritten once created. It is your safety net.
- Never run `git clean` or delete `backup-official/` while Claude is patched.
