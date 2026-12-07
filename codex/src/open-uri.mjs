import { execFile, spawn } from "node:child_process";
import { access, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";

const exec = promisify(execFile);
const scriptDir = dirname(fileURLToPath(import.meta.url));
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

async function livePid(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    const { stdout } = await exec(
      "tasklist.exe",
      ["/FI", "PID eq " + pid, "/FO", "CSV", "/NH"],
      { windowsHide: true, timeout: 5000 }
    );
    return stdout.split(/\r?\n/).some(line => line.split(",")[1] === '"' + pid + '"');
  } catch {
    return false;
  }
}

async function resolveCodexExecutable(status) {
  if (await fileExists(status?.executable)) {
    return status.executable;
  }
  const ps =
    "$p = Get-AppxPackage -Name 'OpenAI.Codex' -ErrorAction SilentlyContinue | " +
    "Where-Object PackageFamilyName -EQ 'OpenAI.Codex_2p2nqsd0c76g0' | " +
    "Sort-Object Version -Descending | Select-Object -First 1; " +
    "if ($p) { Join-Path $p.InstallLocation 'app\\ChatGPT.exe' }";
  const { stdout } = await exec(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", ps],
    { windowsHide: true, timeout: 8000 }
  );
  const resolved = stdout.trim();
  if (await fileExists(resolved)) return resolved;
  throw new Error("Could not resolve official OpenAI.Codex executable.");
}

async function sendUriToP3r(executable, uri) {
  return new Promise((resolveDone, rejectDone) => {
    const child = spawn(
      executable,
      ["--user-data-dir=" + profile, "--single-argument", uri],
      {
        env: { ...process.env, CODEX_ELECTRON_USER_DATA_PATH: profile },
        windowsHide: true,
        stdio: "ignore",
      }
    );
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
    child.on("exit", code => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolveDone({ code });
      }
    });
  });
}

async function main() {
  const uri = (process.argv[2] || "").trim();
  if (!/^codex:\/\/[^\s"'\r\n\0]+$/i.test(uri)) {
    return;
  }
  let status = await readJson(statusFile);
  let mode = "running";
  const running = status?.phase !== "closed" && (await livePid(status?.codexPid));

  if (!running) {
    mode = "cold-start";
    await exec(
      "powershell.exe",
      ["-NoProfile", "-ExecutionPolicy", "RemoteSigned", "-WindowStyle", "Hidden", "-File", p3rScript, "-Action", "Start"],
      { windowsHide: true, timeout: 55000 }
    );
    await delay(600);
    status = await readJson(statusFile);
  }

  const executable = await resolveCodexExecutable(status);
  const result = await sendUriToP3r(executable, uri);
  await writeFile(
    lastUriFile,
    JSON.stringify({ at: new Date().toISOString(), uri, mode, result }, null, 2),
    "utf8"
  ).catch(() => {});
}

main().catch(async err => {
  await writeFile(
    lastUriFile,
    JSON.stringify({ at: new Date().toISOString(), uri: process.argv[2] || "", error: err.message }, null, 2),
    "utf8"
  ).catch(() => {});
  process.exitCode = 1;
});
