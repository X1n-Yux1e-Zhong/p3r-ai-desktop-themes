import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { chooseRoute, classifyCodexProcesses } from "../src/open-uri.mjs";

const PROFILE = "C:\\Users\\Example\\Documents\\Codex\\codex-p3r-skin\\.runtime\\electron-profile";
const OLD_EXE = "C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1201.5006.0_x64__2p2nqsd0c76g0\\app\\ChatGPT.exe";
const NEW_EXE = "C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1209.2433.0_x64__2p2nqsd0c76g0\\app\\ChatGPT.exe";

test("open-uri.mjs contains no process termination commands", async () => {
  const source = await readFile(new URL("../src/open-uri.mjs", import.meta.url), "utf8");
  const destructive = /\b(?:Stop-Process|Restart-Process|taskkill(?:\.exe)?|shutdown(?:\.exe)?|(?:child|process)\.kill)\b/i;
  assert.doesNotMatch(source, destructive);
});

test("classifyCodexProcesses separates P3R, native, and ignores Electron child processes", () => {
  const { p3rProcs, nativeProcs } = classifyCodexProcesses(
    [
      { pid: 26200, executablePath: OLD_EXE, commandLine: `"${OLD_EXE}" --remote-debugging-port=0 --user-data-dir=${PROFILE}` },
      { pid: 26201, executablePath: OLD_EXE, commandLine: `"${OLD_EXE}" --type=renderer --user-data-dir=${PROFILE}` },
      { pid: 2748, executablePath: NEW_EXE, commandLine: `"${NEW_EXE}"` },
      { pid: 2749, executablePath: NEW_EXE, commandLine: `"${NEW_EXE}" --type=gpu-process` },
      { pid: 9999, executablePath: "C:\\Other\\ChatGPT.exe", commandLine: `"C:\\Other\\ChatGPT.exe"` },
    ],
    { profileDir: PROFILE, status: { phase: "active", codexPid: 26200 } }
  );
  assert.deepEqual(p3rProcs.map(p => p.pid), [26200]);
  assert.deepEqual(nativeProcs.map(p => p.pid), [2748]);
});

test("chooseRoute routes to whichever instance is running alone", () => {
  assert.deepEqual(
    chooseRoute({ p3rProcs: [{ pid: 26200 }], nativeProcs: [] }),
    { target: "p3r", mode: "p3r-running", reason: "only-p3r-running", topWindowPid: null }
  );
  assert.deepEqual(
    chooseRoute({ p3rProcs: [], nativeProcs: [{ pid: 2748 }] }),
    { target: "native", mode: "native-running", reason: "only-native-running", topWindowPid: null }
  );
  assert.deepEqual(
    chooseRoute({ p3rProcs: [], nativeProcs: [] }),
    { target: "p3r", mode: "cold-start", reason: "none-running", topWindowPid: null }
  );
});

test("chooseRoute picks the higher Z-order visible window when both P3R and native run", () => {
  const p3rProcs = [{ pid: 26200 }];
  const nativeProcs = [{ pid: 2748 }];

  assert.deepEqual(
    chooseRoute({
      p3rProcs,
      nativeProcs,
      windows: [
        { pid: 2748, zOrder: 3, visible: true, iconic: false },
        { pid: 26200, zOrder: 12, visible: true, iconic: false },
      ],
    }),
    { target: "native", mode: "native-running", reason: "both-running-zorder-native", topWindowPid: 2748 }
  );

  assert.deepEqual(
    chooseRoute({
      p3rProcs,
      nativeProcs,
      windows: [
        { pid: 26200, zOrder: 4, visible: true, iconic: false },
        { pid: 2748, zOrder: 9, visible: true, iconic: false },
      ],
    }),
    { target: "p3r", mode: "p3r-running", reason: "both-running-zorder-p3r", topWindowPid: 26200 }
  );

  // Non-minimized window beats minimized window even if minimized has lower zOrder
  assert.deepEqual(
    chooseRoute({
      p3rProcs,
      nativeProcs,
      windows: [
        { pid: 26200, zOrder: 2, visible: true, iconic: true },
        { pid: 2748, zOrder: 8, visible: true, iconic: false },
      ],
    }),
    { target: "native", mode: "native-running", reason: "both-running-zorder-native", topWindowPid: 2748 }
  );

  // Fallback to P3R if no window information is available
  assert.deepEqual(
    chooseRoute({ p3rProcs, nativeProcs, windows: [] }),
    { target: "p3r", mode: "p3r-running", reason: "both-running-fallback-p3r", topWindowPid: null }
  );
});
