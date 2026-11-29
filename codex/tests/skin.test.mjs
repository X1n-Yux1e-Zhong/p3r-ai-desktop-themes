import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createRenderer } from "../src/renderer.mjs";
import { buildPayload, ownsListener, selectRenderer } from "../src/codex.mjs";
import { writeFixtureAssets } from "./fixtures.mjs";

const renderer = createRenderer();

test("the two overlays stay registered to their 4K source boxes at 1080p", () => {
  const scene = renderer.layout(1920, 1080);
  assert.deepEqual(scene.tie, [1059.5, 418.5, 274.5, 178]);
  assert.deepEqual(scene.eye, [1409.5, 620.5, 136.5, 146]);
});

test("the eye closes briefly near the end of each 5.8-second cycle", () => {
  assert.equal(renderer.blink(1), 0);
  assert.ok(renderer.blink(5.68) > 0.99);
  assert.ok(renderer.blink(11.48) > 0.99);
  assert.equal(renderer.blink(11.6), 0);
});

test("the drawing cadence stays at 30 fps across different display rates", () => {
  for (const hz of [60, 120, 144]) {
    const shouldDraw = renderer.clock();
    let frames = 0;
    for (let index = 0; index < hz; index++) {
      if (shouldDraw(index * 1000 / hz)) frames++;
    }
    assert.equal(frames, 30, "display refresh: " + hz);
  }
});

test("failed WebGL compilation uses a different canvas for the 2D context", () => {
  const canvases = [];
  const makeCanvas = () => {
    const canvas = {};
    canvases.push(canvas);
    return canvas;
  };
  const result = renderer.createBackend(makeCanvas, canvas => {
    canvas.webglWasCreated = true;
    throw new Error("shader compilation failed");
  }, canvas => {
    assert.equal(canvas.webglWasCreated, undefined);
    return { draw() {}, dispose() {} };
  });
  assert.equal(result.mode, "canvas2d");
  assert.equal(result.canvas, canvases[1]);
});

test("only the installed app page on the verified port is selected", () => {
  const target = (id, url, socket) => ({
    id, type: "page", url, webSocketDebuggerUrl: "ws://" + socket + "/devtools/page/" + id,
  });
  const trusted = target("main", "app://-/index.html", "127.0.0.1:23001");
  const foreign = target("foreign", "app://-/index.html", "127.0.0.1:23002");
  const detached = target("detached", "app://-/detached-window.html", "127.0.0.1:23001");
  assert.equal(selectRenderer([detached, foreign, trusted], 23001), trusted);
  assert.equal(selectRenderer([foreign, detached], 23001), undefined);
});

test("a PID and an exact loopback listener are both required", () => {
  const row = "  TCP   127.0.0.1:23001   0.0.0.0:0   LISTENING   4002\r\n";
  assert.equal(ownsListener(row, 23001, 4002), true);
  assert.equal(ownsListener(row, 23001, 4001), false);
  assert.equal(ownsListener(row.replace("127.0.0.1:", "0.0.0.0:"), 23001, 4002), false);
  assert.equal(ownsListener(row + row.replace("127.0.0.1:", "0.0.0.0:"), 23001, 4002), false);
});

async function assetFixture(t) {
  const root = await mkdtemp(join(tmpdir(), "codex-p3r-assets-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return join(root, "assets");
}

test("the payload contains the exact three WebPs as data URLs", async t => {
  const folder = await assetFixture(t);
  const originals = await writeFixtureAssets(folder);
  const payload = await buildPayload(folder);
  for (const original of originals) {
    assert.ok(payload.includes("data:image/webp;base64," + original.toString("base64")));
  }
  assert.ok(!payload.includes("file:///"));
});

test("Signature builds with no static asset directory", async t => {
  const folder = await assetFixture(t);
  assert.doesNotMatch(await buildPayload(folder), /data:image\/webp;base64,/);
});

test("Signature skips an incomplete static asset set", async t => {
  const folder = await assetFixture(t);
  await writeFixtureAssets(folder, 1);
  assert.doesNotMatch(await buildPayload(folder), /data:image\/webp;base64,/);
});
