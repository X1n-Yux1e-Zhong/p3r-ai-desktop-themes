import { execFile, spawn } from "node:child_process";
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";

const exec = promisify(execFile);
const selfPath = fileURLToPath(import.meta.url);
const scriptDir = dirname(selfPath);
const skinRoot = resolve(scriptDir, "..");
const runtimeRoot = join(skinRoot, ".runtime");
const profile = join(runtimeRoot, "electron-profile");
const statusFile = join(runtimeRoot, "status.json");
const lastUriFile = join(runtimeRoot, "last-uri.json");
const p3rScript = join(skinRoot, "P3R.ps1");

async function readJson(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch {
    return null;
  }
}

async function fileExists(path) {
  if (!path) return false;
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

function normalizePathKey(value) {
  return typeof value === "string" ? resolve(value).replace(/[\\/]+$/, "").toLowerCase() : "";
}

function hasProfileArg(commandLine, profileDir) {
  if (typeof commandLine !== "string" || !profileDir) return false;
  const expected = normalizePathKey(profileDir);
  const tokens = commandLine.match(/"[^"]*"|[^\s"]+/g) ?? [];
  for (let i = 0; i < tokens.length; i++) {
    const clean = tokens[i].replace(/^"|"$/g, "");
    if (clean.toLowerCase().startsWith("--user-data-dir=")) {
      const value = clean.slice("--user-data-dir=".length).replace(/^"|"$/g, "");
      if (normalizePathKey(value) === expected) return true;
    } else if (clean.toLowerCase() === "--user-data-dir" && i + 1 < tokens.length) {
      const value = tokens[i + 1].replace(/^"|"$/g, "");
      if (normalizePathKey(value) === expected) return true;
    }
  }
  return false;
}

function isCodexPackageExe(executablePath) {
  return typeof executablePath === "string" &&
    /\\windowsapps\\openai\.codex_[^\\]+\\app\\chatgpt\.exe$/i.test(executablePath);
}

export function classifyCodexProcesses(processes, { profileDir = profile, status = null } = {}) {
  const p3rProcs = [];
  const nativeProcs = [];
  const activeStatusPid =
    status?.phase !== "closed" && Number.isSafeInteger(status?.codexPid) && status.codexPid > 0
      ? status.codexPid
      : null;

  for (const proc of Array.isArray(processes) ? processes : []) {
    const pid = Number(proc?.pid);
    if (!Number.isSafeInteger(pid) || pid <= 0) continue;
    const cmd = typeof proc?.commandLine === "string" ? proc.commandLine : "";
    const exe = typeof proc?.executablePath === "string" ? proc.executablePath : "";
    if (/(?:^|\s)--type=/i.test(cmd)) continue;
    if (!isCodexPackageExe(exe) && pid !== activeStatusPid) continue;

    const entry = { pid, executablePath: exe || null, commandLine: cmd };
    if (pid === activeStatusPid || hasProfileArg(cmd, profileDir)) {
      p3rProcs.push(entry);
    } else {
      nativeProcs.push(entry);
    }
  }
  return { p3rProcs, nativeProcs };
}

export function chooseRoute({ p3rProcs = [], nativeProcs = [], windows = [] } = {}) {
  const hasP3r = p3rProcs.length > 0;
  const hasNative = nativeProcs.length > 0;

  if (hasP3r && !hasNative) {
    return { target: "p3r", mode: "p3r-running", reason: "only-p3r-running", topWindowPid: null };
  }
  if (!hasP3r && hasNative) {
    return { target: "native", mode: "native-running", reason: "only-native-running", topWindowPid: null };
  }
  if (!hasP3r && !hasNative) {
    return { target: "p3r", mode: "cold-start", reason: "none-running", topWindowPid: null };
  }

  // Both P3R and native Store Codex are running: route to whichever window is higher in Z-order.
  const p3rPidSet = new Set(p3rProcs.map(p => p.pid));
  const nativePidSet = new Set(nativeProcs.map(p => p.pid));
  const ranked = (Array.isArray(windows) ? windows : [])
    .filter(w => w && w.visible && (p3rPidSet.has(Number(w.pid)) || nativePidSet.has(Number(w.pid))))
    .sort((a, b) => Number(a.zOrder) - Number(b.zOrder));

  const topVisible = ranked.find(w => !w.iconic) ?? ranked[0] ?? null;
  if (topVisible) {
    const topPid = Number(topVisible.pid);
    const target = p3rPidSet.has(topPid) ? "p3r" : "native";
    return {
      target,
      mode: target === "p3r" ? "p3r-running" : "native-running",
      reason: "both-running-zorder-" + target,
      topWindowPid: topPid,
    };
  }

  return { target: "p3r", mode: "p3r-running", reason: "both-running-fallback-p3r", topWindowPid: null };
}

async function inspectRunningCodex() {
  const ps = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)",
    "$procs = @(Get-CimInstance Win32_Process -Filter \"Name='ChatGPT.exe'\" | ForEach-Object {",
    "  [pscustomobject]@{ pid = [int]$_.ProcessId; executablePath = $_.ExecutablePath; commandLine = $_.CommandLine }",
    "})",
    "$wins = @()",
    "if ($procs.Count -gt 0) {",
    "  try {",
    "    Add-Type @'",
    "using System;",
    "using System.Collections.Generic;",
    "using System.Runtime.InteropServices;",
    "public class CodexUriZOrder {",
    "  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);",
    "  [DllImport(\"user32.dll\")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);",
    "  [DllImport(\"user32.dll\")] public static extern bool IsWindowVisible(IntPtr hWnd);",
    "  [DllImport(\"user32.dll\")] public static extern bool IsIconic(IntPtr hWnd);",
    "  [DllImport(\"user32.dll\")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);",
    "  [DllImport(\"user32.dll\")] public static extern int GetWindowTextLength(IntPtr hWnd);",
    "  public static List<object> Probe(uint[] pids) {",
    "    var set = new HashSet<uint>(pids);",
    "    var list = new List<object>();",
    "    int z = 0;",
    "    EnumWindows((hWnd, lParam) => {",
    "      z++;",
    "      if (!IsWindowVisible(hWnd)) return true;",
    "      uint pid;",
    "      GetWindowThreadProcessId(hWnd, out pid);",
    "      if (!set.Contains(pid)) return true;",
    "      if (GetWindowTextLength(hWnd) <= 0) return true;",
    "      list.Add(new { pid = (int)pid, zOrder = z, visible = true, iconic = IsIconic(hWnd) });",
    "      return true;",
    "    }, IntPtr.Zero);",
    "    return list;",
    "  }",
    "}",
    "'@",
    "    $pidArr = [uint32[]]@($procs | ForEach-Object { [uint32]$_.pid })",
    "    $wins = @([CodexUriZOrder]::Probe($pidArr))",
    "  } catch {}",
    "}",
    "[pscustomobject]@{ processes = $procs; windows = $wins } | ConvertTo-Json -Depth 4 -Compress",
  ].join("\n");

  try {
    const { stdout } = await exec(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", ps],
      { windowsHide: true, timeout: 8000 }
    );
    const parsed = JSON.parse(stdout.trim() || "{}");
    return {
      processes: Array.isArray(parsed.processes) ? parsed.processes : (parsed.processes ? [parsed.processes] : []),
      windows: Array.isArray(parsed.windows) ? parsed.windows : (parsed.windows ? [parsed.windows] : []),
    };
  } catch {
    return { processes: [], windows: [] };
  }
}

async function resolveCodexExecutable(attempt) {
  const ps =
    "$ErrorActionPreference = 'Stop'; " +
    "$p = Get-AppxPackage -Name 'OpenAI.Codex' | " +
    "Where-Object PackageFamilyName -EQ 'OpenAI.Codex_2p2nqsd0c76g0' | " +
    "Sort-Object Version -Descending | Select-Object -First 1; " +
    "if ($p) { Join-Path $p.InstallLocation 'app\\ChatGPT.exe' }";
  const { stdout } = await exec(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", ps],
    { windowsHide: true, timeout: 8000 }
  );
  attempt.executable = stdout.trim() || null;
  if (!await fileExists(attempt.executable)) {
    throw new Error("The currently registered OpenAI.Codex package has no accessible desktop executable.");
  }
  return attempt.executable;
}

function getNativeStoreAliasPath() {
  return process.env.LOCALAPPDATA
    ? join(process.env.LOCALAPPDATA, "Microsoft", "WindowsApps", "chatgpt-desktop.exe")
    : null;
}

function describeError(error) {
  const details = { name: error.name, message: error.message, stack: error.stack };
  for (const key of ["code", "errno", "syscall", "path", "spawnargs", "signal", "killed", "stdout", "stderr"]) {
    if (error[key] !== undefined) details[key] = error[key];
  }
  return details;
}

function spawnUriLauncher(executable, args, env) {
  return new Promise((resolveDone, rejectDone) => {
    const child = spawn(executable, args, {
      env,
      windowsHide: true,
      stdio: "ignore",
    });
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.unref();
        resolveDone({ timedOut: true });
      }
    }, 8000);
    child.on("error", err => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        rejectDone(err);
      }
    });
    child.on("exit", (code, signal) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolveDone({ code, signal });
      }
    });
  });
}

async function sendUriToP3r(executable, uri) {
  return spawnUriLauncher(
    executable,
    ["--user-data-dir=" + profile, "--single-argument", uri],
    { ...process.env, CODEX_ELECTRON_USER_DATA_PATH: profile }
  );
}

async function sendUriToNative(executable, uri) {
  const cleanEnv = { ...process.env };
  delete cleanEnv.CODEX_ELECTRON_USER_DATA_PATH;
  return spawnUriLauncher(executable, ["--single-argument", uri], cleanEnv);
}

async function forwardToP3rCodex(uri, report) {
  for (const reason of ["initial", "refresh-after-launch-failure"]) {
    const attempt = { reason, source: "Get-AppxPackage", target: "p3r", executable: null, stage: "resolve" };
    report.attempts.push(attempt);
    try {
      const executable = await resolveCodexExecutable(attempt);
      report.executable = executable;
      attempt.crossVersion = Boolean(
        report.runningExecutable && resolve(report.runningExecutable).toLowerCase() !== resolve(executable).toLowerCase()
      );
      attempt.stage = "spawn";
      const result = await sendUriToP3r(executable, uri);
      attempt.result = result;
      report.result = result;
      if (result.code === 0) {
        report.outcome = "launcher-exited-zero";
        return;
      }
      report.outcome = result.timedOut ? "handoff-unconfirmed" : "launcher-exited-with-error";
      const detail = result.timedOut ? "launcher did not exit within 8 seconds" : ("launcher exited with " + (result.signal || result.code));
      const hint = attempt.crossVersion ? " The running P3R session belongs to an older package. If the link did not open, reopen P3R manually when convenient." : "";
      report.error = "P3R URI handoff unconfirmed: " + detail + "." + hint;
      process.exitCode = 1;
      return;
    } catch (error) {
      attempt.error = describeError(error);
      if (reason !== "initial") throw error;
      // No child accepted the URI. Resolve the package again in case the Store updated it.
    }
  }
}

async function forwardToNativeCodex(uri, report) {
  const candidates = [
    { reason: "native-store-alias", source: "AppExecutionAlias" },
    { reason: "native-package-fallback", source: "Get-AppxPackage" },
  ];
  let lastError = null;
  for (const spec of candidates) {
    const attempt = { reason: spec.reason, source: spec.source, target: "native", executable: null, stage: "resolve" };
    report.attempts.push(attempt);
    try {
      let executable;
      if (spec.source === "AppExecutionAlias") {
        const aliasPath = getNativeStoreAliasPath();
        attempt.executable = aliasPath;
        if (!await fileExists(aliasPath)) {
          throw new Error("Official Store alias chatgpt-desktop.exe is not available.");
        }
        executable = aliasPath;
      } else {
        executable = await resolveCodexExecutable(attempt);
      }
      report.executable = executable;
      attempt.stage = "spawn";
      const result = await sendUriToNative(executable, uri);
      attempt.result = result;
      report.result = result;
      if (result.code === 0) {
        report.outcome = "native-launcher-exited-zero";
        return;
      }
      report.outcome = result.timedOut ? "native-handoff-unconfirmed" : "native-launcher-exited-with-error";
      const detail = result.timedOut ? "launcher did not exit within 8 seconds" : ("launcher exited with " + (result.signal || result.code));
      report.error = "Native Codex URI handoff unconfirmed: " + detail + ".";
      process.exitCode = 1;
      return;
    } catch (error) {
      attempt.error = describeError(error);
      lastError = error;
    }
  }
  throw lastError || new Error("Failed to forward codex:// URI to running native Codex.");
}

async function main() {
  const uri = (process.argv[2] || "").trim();
  if (!/^codex:\/\/[^\s"'\r\n\0]+$/i.test(uri)) return;

  const report = { at: new Date().toISOString(), uri, target: null, mode: null, routeReason: null, profile, attempts: [] };
  try {
    let status = await readJson(statusFile);
    const snapshot = await inspectRunningCodex();
    const { p3rProcs, nativeProcs } = classifyCodexProcesses(snapshot.processes, { profileDir: profile, status });
    const route = chooseRoute({ p3rProcs, nativeProcs, windows: snapshot.windows });

    report.target = route.target;
    report.mode = route.mode;
    report.routeReason = route.reason;
    report.detected = {
      p3rPids: p3rProcs.map(p => p.pid),
      nativePids: nativeProcs.map(p => p.pid),
      topWindowPid: route.topWindowPid,
    };

    if (route.target === "native") {
      report.runningPid = route.topWindowPid ?? nativeProcs[0]?.pid ?? null;
      report.runningExecutable = nativeProcs[0]?.executablePath ?? null;
      await forwardToNativeCodex(uri, report);
    } else {
      if (route.mode === "cold-start") {
        await exec(
          "powershell.exe",
          ["-NoProfile", "-ExecutionPolicy", "RemoteSigned", "-WindowStyle", "Hidden", "-File", p3rScript, "-Action", "Start"],
          { windowsHide: true, timeout: 55000 }
        );
        await delay(600);
        status = await readJson(statusFile);
      }
      report.runningPid = p3rProcs[0]?.pid ?? status?.codexPid ?? null;
      report.runningExecutable = p3rProcs[0]?.executablePath ?? status?.executable ?? null;
      await forwardToP3rCodex(uri, report);
    }
  } catch (error) {
    report.outcome = "launch-failed";
    report.error = error.message;
    report.errorDetails = describeError(error);
    process.exitCode = 1;
  }

  const tempFile = lastUriFile + "." + process.pid + ".tmp";
  try {
    await mkdir(runtimeRoot, { recursive: true });
    await writeFile(tempFile, JSON.stringify(report, null, 2), "utf8");
    await rename(tempFile, lastUriFile);
  } finally {
    await rm(tempFile, { force: true });
  }
}

const isDirectRun = Boolean(
  process.argv[1] && resolve(process.argv[1]).toLowerCase() === resolve(selfPath).toLowerCase()
);

if (isDirectRun) {
  main().catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
