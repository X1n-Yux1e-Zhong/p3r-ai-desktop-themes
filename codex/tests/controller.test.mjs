import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFile, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { test } from "node:test";

const execute = promisify(execFile);
const controller = new URL("../src/session.mjs", import.meta.url);

test("the launcher and its controller contain no automatic Codex process stop or relaunch", async () => {
  const session = await readFile(controller, "utf8");
  const launcher = await readFile(new URL("../P3R.ps1", import.meta.url), "utf8");
  const restore = await readFile(new URL("../Restore-Codex.cmd", import.meta.url), "utf8");
  const destructive = /\b(?:Browser\.close|Target\.closeTarget|Stop-Process|Restart-Process|taskkill(?:\.exe)?|shutdown(?:\.exe)?|(?:child|process)\.kill)\b/i;
  for (const source of [session, launcher, restore]) assert.doesNotMatch(source, destructive);
  assert.doesNotMatch(launcher, /\b(?:NoReopen|Start-Process|shell:AppsFolder)\b/i);
  assert.match(restore, /-Action Restore\b/);
});

const oldWorker = String.raw`
import { readFile, readdir, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
const directory = process.argv[4];
const lock = join(directory, "controller.lock");
const status = join(directory, "status.json");
const state = JSON.parse(await readFile(status, "utf8"));
state.workerPid = process.pid;
await writeFile(status, JSON.stringify(state));
await writeFile(lock, JSON.stringify({ id: state.id, workerPid: process.pid, controllerVersion: state.controllerVersion }));
process.stdin.resume();
try {
  while (!process.stdin.readableEnded) {
    await readdir(join(directory, "mailbox"));
    await delay(50);
  }
} catch (error) {
  if (error.code !== "ENOENT") throw error;
  state.phase = "error";
  await writeFile(status, JSON.stringify(state));
} finally {
  await unlink(lock);
  process.stdin.pause();
}
`;

const rendererStub = String.raw`
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
const fixture = process.env.P3R_CONTROLLER_TEST_DIRECTORY;
const marker = join(fixture, "renderer.json");
const snapshot = () => readFile(marker, "utf8").then(JSON.parse);
const update = state => writeFile(marker, JSON.stringify(state));
export async function assertListener(port, pid) {
  const state = await snapshot();
  assert.equal(port, state.port);
  assert.equal(pid, state.browserPid);
}
export const buildPayload = async () => "fixture";
export const selectRenderer = targets => targets[0];
export const localJson = async () => [{ id: "same-renderer" }];
export class RendererSession {
  alive = true;
  async run(text) {
    const state = await snapshot();
    if (text.includes("setItem") || text.includes("removeItem")) {
      state.enabled = text.includes("removeItem");
      await update(state);
    } else if (text.includes("getItem")) {
      return !state.enabled;
    }
  }
  async status() {
    const state = await snapshot();
    return state.active ? { active: true, mounted: true } : null;
  }
  async apply(payload) {
    assert.equal(payload, "fixture");
    const state = await snapshot();
    assert.equal(state.enabled, true);
    state.active = true;
    state.applied++;
    await update(state);
    return this.status();
  }
  async restore(options) {
    const state = await snapshot();
    assert.equal(state.enabled, false);
    state.active = false;
    state.restored++;
    if (options?.preserveBinding) state.bindingPreserved = true;
    await update(state);
  }
  close() { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500); }
}
`;

async function until(predicate) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await predicate()) return;
    await delay(100);
  }
  assert.fail("The fixture did not reach the expected state.");
}

const windowsOnly = { skip: process.platform !== "win32" };
const snapshot = path => readFile(path, "utf8").then(JSON.parse);
const canRead = path => readFile(path).then(() => true, error => {
  if (error.code === "ENOENT") return false;
  throw error;
});

async function withControllerFixture(version, check) {
  const temp = await realpath(tmpdir());
  const fixture = await mkdtemp(join(temp, "codex controller offline "));
  const directory = join(fixture, "state");
  const profile = join(directory, "electron-profile");
  const mailbox = join(directory, "mailbox");
  const lock = join(directory, "controller.lock");
  const stateFile = join(directory, "status.json");
  const modulePath = join(fixture, "session.mjs");
  const marker = join(fixture, "renderer.json");
  const env = { ...process.env, P3R_CONTROLLER_TEST_DIRECTORY: fixture };
  const makeArgs = action => [modulePath, action, process.execPath, directory, fixture];
  const call = async action => {
    const { stdout } = await execute(process.execPath, makeArgs(action), { env, windowsHide: true });
    return JSON.parse(stdout);
  };
  const getState = () => snapshot(stateFile);
  const getRenderer = () => snapshot(marker);
  let browser, browserExit, legacy, legacyExit;
  try {
    await mkdir(mailbox, { recursive: true });
    await mkdir(profile);
    await writeFile(join(fixture, "codex.mjs"), rendererStub);
    await writeFile(join(mailbox, "retained.txt"), "owned fixture data");
    browser = spawn(process.execPath, [
      "--eval", "process.stdin.resume()", "--", "--user-data-dir=" + profile,
    ], { stdio: ["pipe", "ignore", "ignore"], windowsHide: true });
    browserExit = once(browser, "exit");
    await once(browser, "spawn");
    const isLegacy = version < 3;
    const identity = {
      id: "fixture-owner", controllerVersion: version === 1 ? undefined : version,
      phase: isLegacy ? "active" : "restored",
      executable: process.execPath, codexPid: browser.pid, port: 55600,
      renderer: isLegacy ? { active: true, mounted: true, signature: version === 2 } : undefined,
      updatedAt: Date.now(),
    };
    await writeFile(marker, JSON.stringify({
      browserPid: browser.pid, port: identity.port, enabled: isLegacy, active: isLegacy, applied: 0, restored: 0,
    }));
    await writeFile(stateFile, JSON.stringify(identity));
    if (isLegacy) {
      await writeFile(modulePath, oldWorker);
      legacy = spawn(process.execPath, makeArgs("worker"), {
        env, stdio: ["pipe", "ignore", "ignore"], windowsHide: true,
      });
      legacyExit = once(legacy, "exit");
      await once(legacy, "spawn");
      await until(() => canRead(lock));
    }
    await copyFile(controller, modulePath);
    await check({
      call, browser, legacy, lock, mailbox, directory, identity, stateFile, getState, getRenderer,
    });
  } finally {
    legacy?.stdin.end();
    browser?.stdin.end();
    await Promise.allSettled([legacyExit, browserExit].filter(Boolean));
    await until(async () => !await canRead(lock));
    assert.equal(dirname(await realpath(fixture)), temp);
    await rm(fixture, { recursive: true, force: true });
  }
}

test("a running v1 worker is left alone by start, reload, and restore", windowsOnly, async () => {
  await withControllerFixture(1, async ({ call, browser, legacy, lock, mailbox, directory, getState, getRenderer }) => {
    const before = await getState();
    const beforeRender = await getRenderer();
    for (const action of ["start", "reload", "restore"]) await assert.rejects(call(action));
    assert.deepEqual(await getState(), before);
    assert.deepEqual(await getRenderer(), beforeRender);
    assert.deepEqual(await snapshot(lock), { id: before.id, workerPid: legacy.pid });
    assert.deepEqual(await readdir(mailbox), ["retained.txt"]);
    assert.equal(await readFile(join(mailbox, "retained.txt"), "utf8"), "owned fixture data");
    assert.equal((await readdir(directory)).some(name => name.startsWith("mailbox.retiring-")), false);
    assert.equal(legacy.exitCode, null);
    assert.equal(browser.exitCode, null);
  });
});

test("v2 restore disables the theme while leaving the worker and its window open", windowsOnly, async () => {
  await withControllerFixture(2, async ({ call, browser, legacy, lock, mailbox, identity, getRenderer }) => {
    await call("restore");
    assert.deepEqual(await snapshot(lock), { id: identity.id, workerPid: legacy.pid, controllerVersion: 2 });
    assert.deepEqual(await readdir(mailbox), ["retained.txt"]);
    assert.deepEqual(await getRenderer(), {
      browserPid: browser.pid, port: identity.port, enabled: false, active: false, applied: 0, restored: 1,
      bindingPreserved: true,
    });
    assert.equal(legacy.exitCode, null);
    assert.equal(browser.exitCode, null);
  });
});

test("v3 restore releases its lock before Start and preserves the same open window", windowsOnly, async () => {
  await withControllerFixture(3, async ({ call, browser, lock, identity, stateFile, getState, getRenderer }) => {
    const started = await call("start");
    assert.equal(started.renderer.active, true);
    const first = await getState();
    assert.equal(first.controllerVersion, 3);
    assert.equal(first.codexPid, browser.pid);
    assert.equal(first.port, identity.port);
    await call("restore");
    assert.equal(await canRead(lock), false);
    const restored = await getState();
    assert.equal(restored.phase, "restored");
    assert.equal(restored.codexPid, browser.pid);
    assert.equal(browser.exitCode, null);
    assert.deepEqual(await getRenderer(), {
      browserPid: browser.pid, port: identity.port, enabled: false, active: false, applied: 1, restored: 1,
    });
    await call("start");
    const restarted = await getState();
    assert.equal(restarted.codexPid, browser.pid);
    assert.equal(restarted.port, identity.port);
    assert.equal(browser.exitCode, null);
    assert.notEqual(restarted.workerPid, first.workerPid);
    await call("restore");
    assert.equal(await canRead(lock), false);
    // A closed profile can retain a PID that Windows has since assigned elsewhere.
    await writeFile(stateFile, JSON.stringify({ ...await getState(), phase: "closed" }));
    const afterSecondRestore = await getRenderer();
    await call("restore");
    assert.deepEqual(await getRenderer(), afterSecondRestore);
    assert.equal(browser.exitCode, null);
  });
});

test("the real Windows child spawn survives its controller's normal exit", windowsOnly, async () => {
  const session = await readFile(controller, "utf8");
  const applicationSpawn = session.match(/\bchild\s*=\s*spawn\(executable,\s*\[[^\]]+\],\s*(\{[\s\S]*?\})\s*\);/);
  assert.ok(applicationSpawn, "locate the production Codex spawn options");
  const detached = /\bdetached:\s*true\b/.test(applicationSpawn[1]);
  assert.equal(detached, true, "the Windows application must not belong to the worker's libuv job");

  const temp = await realpath(tmpdir());
  const fixture = await mkdtemp(join(temp, "codex detached spawn "));
  const parent = join(fixture, "parent.mjs");
  const child = join(fixture, "window.mjs");
  const heartbeat = join(fixture, "heartbeat");
  const release = join(fixture, "release");
  const ended = join(fixture, "ended");
  try {
    await writeFile(parent, [
      'import { spawn } from "node:child_process";',
      'import { once } from "node:events";',
      'const [entry, directory, mode] = process.argv.slice(2);',
      'const worker = spawn(process.execPath, [entry, directory], {',
      '  detached: mode === "detached", windowsHide: true, stdio: "ignore",',
      '});',
      'await once(worker, "spawn");',
      'worker.unref();',
    ].join("\n"));
    await writeFile(child, [
      'import { access, writeFile } from "node:fs/promises";',
      'import { join } from "node:path";',
      'import { setTimeout as delay } from "node:timers/promises";',
      'const directory = process.argv[2];',
      'for (let tick = 0; tick < 320; tick++) {',
      '  if (await access(join(directory, "release")).then(() => true, () => false)) break;',
      '  await writeFile(join(directory, "heartbeat"), String(tick));',
      '  await delay(50);',
      '}',
      'await writeFile(join(directory, "ended"), String(process.pid));',
    ].join("\n"));
    await execute(process.execPath, [parent, child, fixture, detached ? "detached" : "attached"], { windowsHide: true });
    await until(() => canRead(heartbeat));
    const firstTick = Number(await readFile(heartbeat, "utf8"));
    await until(async () => Number(await readFile(heartbeat, "utf8")) >= firstTick + 2);
  } finally {
    await writeFile(release, "");
    if (await canRead(heartbeat)) await until(() => canRead(ended));
    assert.equal(dirname(await realpath(fixture)), temp);
    await rm(fixture, { recursive: true, force: true });
  }
});
