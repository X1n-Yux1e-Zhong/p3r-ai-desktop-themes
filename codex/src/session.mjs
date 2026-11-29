import { spawn, execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { link, mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { assertListener, buildPayload, localJson, RendererSession, selectRenderer } from "./codex.mjs";

const exec = promisify(execFile);
const self = fileURLToPath(import.meta.url);
const [action, executable, stateDirectory, assetDirectory] = process.argv.slice(2);
const root = stateDirectory && resolve(stateDirectory);
const profile = root && join(root, "electron-profile");
const mailbox = root && join(root, "mailbox");
const statusFile = root && join(root, "status.json");
const lockFile = root && join(root, "controller.lock");
const marker = profile && join(profile, "DevToolsActivePort");
const controllerVersion = 3;
const themeEnabledKey = "codex-p3r-signature-enabled";
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;

async function readJson(path) {
  try { return JSON.parse(await readFile(path, "utf8")); }
  catch (error) { if (error.code !== "ENOENT") throw error; return undefined; }
}

async function removeFile(path) {
  await unlink(path).catch(error => { if (error.code !== "ENOENT") throw error; });
}

async function writeJson(path, value) {
  const pending = path + "." + randomUUID() + ".tmp";
  await writeFile(pending, JSON.stringify(value), { flag: "wx" });
  try { await rename(pending, path); }
  finally { await removeFile(pending); }
}

async function livePid(pid) {
  if (!positiveInteger(pid)) return false;
  const { stdout } = await exec("tasklist.exe", ["/FI", "PID eq " + pid, "/FO", "CSV", "/NH"],
    { windowsHide: true, timeout: 5000 });
  return stdout.split(/\r?\n/).some(line => line.split(",")[1] === '"' + pid + '"');
}

async function inspectProcess(pid) {
  if (!positiveInteger(pid)) return null;
  const script = "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); " +
    "$p=Get-CimInstance Win32_Process -Filter 'ProcessId=" + pid +
    "'; if($p){[pscustomobject]@{path=$p.ExecutablePath;args=$p.CommandLine}|ConvertTo-Json -Compress}";
  const { stdout } = await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script],
    { windowsHide: true, timeout: 6000 });
  return JSON.parse(stdout.trim() || "null");
}

function hasArgument(command, value) {
  const tokens = command?.match(/"[^"]*"|[^\s"]+/g) ?? [];
  return tokens.some(token => token.replace(/^"|"$/g, "").toLowerCase() === value.toLowerCase());
}

async function ownedPort(state) {
  const found = await inspectProcess(state?.codexPid);
  const profileArg = "--user-data-dir=" + profile;
  if (!found?.path || found.path.toLowerCase() !== state.executable?.toLowerCase() ||
      !hasArgument(found.args, profileArg)) {
    throw new Error("The running Codex process does not match this theme profile.");
  }
  const port = state.port || Number((await readFile(marker, "utf8")).split(/\r?\n/, 1)[0]);
  await assertListener(port, state.codexPid);
  return port;
}

async function selectOwnedRenderer(port, pid) {
  await assertListener(port, pid);
  const target = selectRenderer(await localJson(port, "/json/list"), port);
  if (!target) throw new Error("No official Codex main window is ready.");
  return target;
}

async function setThemeEnabled(renderer, enabled) {
  const key = JSON.stringify(themeEnabledKey);
  await renderer.run(enabled
    ? "localStorage.removeItem(" + key + ")"
    : "localStorage.setItem(" + key + ", 'off')");
}

async function worker() {
  const id = randomUUID();
  const candidate = lockFile + "." + id;
  await writeFile(candidate, JSON.stringify({ id, workerPid: process.pid, controllerVersion }), { flag: "wx" });
  try { await link(candidate, lockFile); }
  finally { await removeFile(candidate); }
  const state = { id, workerPid: process.pid, controllerVersion, executable, phase: "starting" };
  let child, childError, renderer, targetId, payload;
  let ready = false, restored = false, enableOnAttach = true;
  const publish = () => writeJson(statusFile, { ...state, updatedAt: Date.now() });

  async function connect(port) {
    const target = await selectOwnedRenderer(port, state.codexPid);
    state.port = port;
    if (!renderer?.alive || target.id !== targetId) {
      renderer?.close();
      renderer = new RendererSession(target);
      targetId = target.id;
    }
    return renderer;
  }

  async function attach(port) {
    const priorConnection = renderer;
    await connect(port);
    if (enableOnAttach) {
      await setThemeEnabled(renderer, true);
      enableOnAttach = false;
    }
    const current = await renderer.status();
    return ready && priorConnection === renderer && current?.active && current?.mounted
      ? current : renderer.apply(payload);
  }
  try {
    const prior = await readJson(statusFile);
    const reuse = prior?.phase !== "closed" && await livePid(prior?.codexPid);
    if (reuse) {
      state.codexPid = prior.codexPid;
      state.port = prior.port;
      state.executable = prior.executable;
    }
    await publish();
    payload = await buildPayload(assetDirectory);
    if (reuse) {
      state.port = await ownedPort(prior);
    } else {
      await mkdir(profile, { recursive: true });
      child = spawn(executable, [
        "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0", "--user-data-dir=" + profile,
      ], {
        env: { ...process.env, CODEX_ELECTRON_USER_DATA_PATH: profile },
        // Windows libuv attaches ordinary children to a job that ends with this controller.
        detached: true, stdio: "ignore",
      });
      child.on("error", error => { childError = error; });
      state.codexPid = child.pid;
      await publish();
    }
    let startupError;
    const deadline = Date.now() + 25000;
    while (Date.now() < deadline && (!child || child.exitCode === null) && !childError) {
      try {
        const port = state.port || Number((await readFile(marker, "utf8")).split(/\r?\n/, 1)[0]);
        if (!positiveInteger(port)) throw new Error("Waiting for the application debugger.");
        state.renderer = await attach(port);
        ready = true;
        break;
      } catch (error) {
        startupError = error;
        state.detail = error.code === "ENOENT" ? "Waiting for the application debugger." : error.message;
        await publish();
        await delay(400);
      }
    }
    if (!ready) throw childError || startupError || new Error("The isolated Codex process exited during startup.");
    state.phase = "active";
    delete state.detail;
    await publish();
    let nextHealth = 0;
    while ((!child || child.exitCode === null) && !restored) {
      for (const name of await readdir(mailbox)) {
        if (!/^request-[0-9a-f-]+\.json$/.test(name)) continue;
        const path = join(mailbox, name);
        const message = await readJson(path);
        if (!message || message.session !== id) continue;
        const response = { ok: false };
        try {
          if (message.action === "reload") {
            const updated = await buildPayload(assetDirectory);
            await connect(state.port);
            await setThemeEnabled(renderer, true);
            state.renderer = await renderer.apply(updated);
            payload = updated;
            state.phase = "active";
            delete state.detail;
          } else if (message.action === "detach") {
            await connect(state.port);
            await setThemeEnabled(renderer, false);
            await renderer.restore();
            state.phase = "restored";
            delete state.renderer;
            delete state.detail;
            restored = true;
          } else {
            throw new Error("Unknown control request.");
          }
          response.ok = true;
          response.renderer = state.renderer;
        } catch (error) {
          response.error = error.message;
          if (message.action === "detach") {
            state.phase = "restore-pending";
            state.detail = error.message;
          }
        }
        await publish();
        await writeJson(join(mailbox, name.replace("request-", "reply-")), response);
        await removeFile(path);
        if (restored) break;
      }
      if (!restored && Date.now() >= nextHealth) {
        if (!child && !await livePid(state.codexPid)) break;
        if (state.phase !== "restore-pending") {
          try {
            state.renderer = await attach(state.port);
            state.phase = "active";
            delete state.detail;
          } catch (error) {
            state.phase = "reconnecting";
            state.detail = error.message;
          }
        }
        await publish();
        nextHealth = Date.now() + 3500;
      }
      if (!restored) await delay(325);
    }
    if (!restored) {
      state.phase = "closed";
      delete state.renderer;
      await publish();
    }
  } catch (error) {
    state.phase = "error";
    state.detail = error.message;
    await publish();
  } finally {
    renderer?.close();
    if ((await readJson(lockFile))?.id === id) await removeFile(lockFile);
    child?.unref();
  }
}

async function sendRequest(session, requested) {
  const nonce = randomUUID();
  const request = join(mailbox, "request-" + nonce + ".json");
  const reply = join(mailbox, "reply-" + nonce + ".json");
  await writeJson(request, { session: session.id, action: requested });
  for (let attempt = 0; attempt < 180; attempt++) {
    const response = await readJson(reply);
    if (response) {
      await removeFile(reply);
      if (!response.ok) throw new Error(response.error);
      return response.renderer;
    }
    if (attempt % 4 === 3 && !await livePid(session.workerPid)) break;
    await delay(250);
  }
  const final = await readJson(reply);
  if (final) {
    await removeFile(reply);
    if (!final.ok) throw new Error(final.error);
    return final.renderer;
  }
  await removeFile(request);
  throw new Error("The P3R controller did not complete the requested operation.");
}

async function waitForRelease(id) {
  for (let attempt = 0; attempt < 30; attempt++) {
    if ((await readJson(lockFile))?.id !== id) return;
    await delay(100);
  }
  throw new Error("The theme was removed, but its controller did not release its lock.");
}

async function restoreFromAttachedController(state) {
  // v2 owns the window through a Windows job. Keep it alive and gate its registered payload.
  if (!state.renderer?.signature) {
    const registered = await sendRequest(state, "reload");
    if (!registered?.signature) throw new Error("The previous controller did not register the Signature gate.");
  }
  const port = await ownedPort(state);
  const renderer = new RendererSession(await selectOwnedRenderer(port, state.codexPid));
  try {
    await setThemeEnabled(renderer, false);
    await renderer.restore({ preserveBinding: true });
  } finally { renderer.close(); }
}

function announce(message, renderer) {
  console.log(JSON.stringify(renderer ? { message, renderer } : { message }));
}

async function main() {
  if (!root || !executable || !assetDirectory || !["start", "reload", "restore", "status", "worker"].includes(action)) {
    throw new Error("Use the P3R PowerShell launcher.");
  }
  if (action === "worker") return worker();
  const state = await readJson(statusFile);
  const lock = await readJson(lockFile);
  if (action === "status") {
    const status = state?.renderer?.disabled ? { ...state, phase: "restored" } : state;
    console.log(JSON.stringify(status || { phase: "idle" }));
    return;
  }
  const current = state && lock?.id === state.id && await livePid(lock.workerPid);
  await mkdir(mailbox, { recursive: true });
  if (current) {
    if (lock.controllerVersion !== state.controllerVersion ||
        (lock.controllerVersion !== controllerVersion && lock.controllerVersion !== 2)) {
      throw new Error("The previous theme window is still open. Close it normally before starting Signature.");
    }
    if (state.phase === "starting" || Date.now() - state.updatedAt > 20000) {
      throw new Error("A P3R controller is already starting or busy.");
    }
    if (action === "restore" && lock.controllerVersion === 2) {
      await restoreFromAttachedController(state);
      announce("Official appearance restored in the open window.");
      return;
    }
    const operation = action === "restore" ? "detach" : "reload";
    const info = await sendRequest(state, operation);
    if (operation === "detach") await waitForRelease(state.id);
    announce(operation === "detach" ? "Official appearance restored in the open window." : "P3R theme applied.", info);
    return;
  }
  if (lock && await livePid(lock.workerPid)) throw new Error("Another P3R controller holds the launch lock.");
  if (lock) await removeFile(lockFile);
  const reusable = state?.phase !== "closed" && await livePid(state?.codexPid);
  if (action === "restore") {
    if (reusable && state.phase !== "restored") {
      const port = await ownedPort(state);
      const renderer = new RendererSession(await selectOwnedRenderer(port, state.codexPid));
      try {
        await setThemeEnabled(renderer, false);
        await renderer.restore();
      } finally { renderer.close(); }
      await writeJson(statusFile, {
        controllerVersion, phase: "restored", executable: state.executable,
        codexPid: state.codexPid, port, updatedAt: Date.now(),
      });
    }
    announce("Official appearance restored in the open window.");
    return;
  }
  if (action === "reload" && (!reusable || state.phase === "restored")) {
    throw new Error("Start the P3R desktop session before reloading.");
  }
  await buildPayload(assetDirectory);
  const service = spawn(process.execPath, [self, "worker", executable, root, assetDirectory],
    { detached: true, stdio: "ignore", windowsHide: true });
  let spawnError;
  service.on("error", error => { spawnError = error; });
  service.unref();
  for (let attempt = 0; attempt < 145; attempt++) {
    if (spawnError) throw spawnError;
    const next = await readJson(statusFile);
    if (next?.workerPid === service.pid) {
      if (next.phase === "active") { announce("P3R theme applied.", next.renderer); return; }
      if (next.phase === "error") throw new Error(next.detail);
    }
    if (service.exitCode !== null) throw new Error("The P3R controller stopped before startup completed.");
    await delay(300);
  }
  throw new Error("The P3R desktop session did not become ready within 45 seconds.");
}

main().catch(error => {
  console.error("P3R: " + error.message);
  process.exitCode = 1;
});
