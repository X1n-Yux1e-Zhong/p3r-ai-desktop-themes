import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Readable } from "node:stream";
import { assertListener, buildPayload, Cdp, localJson } from "../src/codex.mjs";

const assets = process.argv[2] || process.env.P3R_ASSETS || "../assets/p3r";
const screenshot = process.argv[3];
const withVideo = process.env.P3R_TEST_REAL_VIDEO === "1";
const edge = process.env.P3R_TEST_EDGE || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const markup = `<!doctype html>
<html lang="zh-CN" data-theme="${withVideo ? "dark" : "light"}" class="fixture-ui">
<meta charset="utf-8"><title>P3R Signature 自测</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'self'; img-src data: blob:; media-src blob:; style-src 'unsafe-inline'">
<style>
  *{box-sizing:border-box}
  html,body,#root{height:100%;margin:0;font:15px/1.55 "Segoe UI",sans-serif}
  body{background:#faf9f7}
  #root{display:grid;grid-template:30px 44px minmax(0,1fr)/238px minmax(0,1fr);background:#faf9f7;color:var(--color-text,#292c31)}
  [data-app-shell-frame]{background-image:linear-gradient(#18181880,#18181880)}
  .native-title{grid-column:1/-1;padding:4px 18px;color:#fff;background:#08142a}
  [data-app-shell-surface-backing]{position:fixed;inset:74px 0 0 238px;background:#071b42;pointer-events:none;z-index:-1}
  header{grid-area:2/2;display:flex;align-items:center;gap:12px;padding:0 20px;color:var(--color-text,#292c31)}
  .title-actions{margin-inline-start:auto;display:flex;gap:8px}
  .title-actions button{width:27px;height:27px;padding:0}
  aside{grid-area:2/1/4;min-height:0;padding:18px;background:#e9eff5}
  button{font:inherit;cursor:pointer}
  aside button{width:100%;background:transparent;color:inherit;border:0;text-align:left;padding:6px 9px}
  aside p{margin:18px 6px 6px;font-size:12px}
  [data-app-action-sidebar-thread-row]{position:relative}
  [data-interactive-row-button]::before{content:"";position:absolute;inset:0}
  main{grid-area:3/2;display:grid;grid-template-rows:minmax(0,1fr) auto;overflow:hidden;background:#faf9f7}
  [data-app-action-timeline-scroll]{overflow-y:auto;min-width:0}
  [data-rail-chat-transcript]{width:min(670px,calc(100% - 64px));margin:32px 0 36px 36px}
  [data-markdown-text-style="assistant-message"] p{margin:.4em 0}
  [data-user-message-bubble]{width:fit-content;margin:0 0 32px auto;padding:9px 13px;border-radius:16px;background:#ecf0f8}
  pre{margin:11px 0;padding:10px 13px;background:#0c1731;color:#e0ebfa;border:1px solid #3b5071;border-radius:4px;overflow:auto;font:14px "Cascadia Mono",monospace}
  pre code{font:inherit}.keyword{color:rgb(197,149,255)}.comment{color:rgb(126,172,148)}
  footer{padding:12px 28px 24px}
  [data-composer-surface-variant]{position:relative;width:min(720px,100%);margin:0;padding:15px 20px;background:#fbfcff;border:1px solid #b6c6e1;border-radius:18px}
  [contenteditable]{min-height:28px;outline-offset:2px}
  .tools{display:flex;align-items:center;gap:10px;margin-top:6px}.tools button{padding:4px 10px}
  .portal{position:fixed;z-index:20;bottom:94px;left:260px;background:#122b58;color:#fff;padding:8px 14px}
  @keyframes spin{to{transform:rotate(360deg)}}
</style>
<body style="--fixture-body-marker: native">
<div id="root" data-app-shell-frame>
  <div class="native-title">Codex</div>
  <div data-app-shell-surface-backing></div>
  <aside data-app-shell-left-panel-appearance>
    <div data-appearance="plain"><div data-codex-tab-conversation-drop-target><button>＋ 新聊天</button></div></div>
    <p>项目</p>
    <button>主题工作区</button>
    <p>最近</p>
    <div data-app-action-sidebar-thread-row aria-current="page"><button data-interactive-row-button>对话与代码</button></div>
    <section data-app-action-sidebar-section-heading="Recents">
      <div role="list" data-appearance="plain">
        <div role="listitem"><div data-app-action-sidebar-thread-row><button data-interactive-row-button>布局测试</button></div></div>
        <div role="listitem" id="recent-page"><div class="min-h-px w-full"></div></div>
      </div>
    </section>
    <svg id="sidebar-busy" data-loading-indicator width="15" height="15" viewBox="0 0 15 15" style="animation:spin 1s linear infinite"><path d="M8 2a6 6 0 1 0 5 8" fill="none" stroke="currentColor"/></svg>
  </aside>
  <header data-app-shell-titlebar><strong>对话与代码</strong><div class="title-actions">
    <div data-control-group><button aria-label="详情" data-thread-summary-panel-toggle>☷</button></div>
    <div data-control-group><button aria-label="工作区" data-app-shell-workspace-layout-toggle>▤</button></div>
    <div data-control-group><button aria-label="更多操作">⋯</button></div>
  </div></header>
  <main data-app-shell-main-surface>
    <div data-app-action-timeline-scroll><div data-rail-chat-transcript>
      <div data-virtualized-turn>
        <div data-user-message-bubble>能一起检查正文和代码的对比度吗？</div>
        <article id="settled" data-markdown-text-style="assistant-message">
          <p>可以。这里是第一段正常回复，<strong>保留编辑器高亮。</strong></p>
          <pre><code><span class="comment">// 合成测试消息</span>
<span class="keyword">const</span> nextFrame = scene.advance();</code></pre>
        </article>
      </div>
      <div data-virtualized-turn>
        <article id="latest" data-markdown-text-style="assistant-message"><p>现在核对生成状态和控制面板。</p></article>
        <article id="empty" data-markdown-text-style="assistant-message"><p> </p></article>
      </div>
    </div></div>
    <footer data-codex-composer-root>
      <div data-composer-surface-variant="default">
        <div data-codex-composer contenteditable="true" role="textbox" aria-label="消息">继续验证 Signature</div>
        <div class="tools"><button>＋</button><button aria-label="停止生成" id="stop" hidden>■</button><button>发送 ↑</button></div>
      </div>
    </footer>
  </main>
</div>
<div class="portal" role="menu" id="native-menu" hidden><button role="menuitem">菜单项</button></div>
</body></html>`;

const temporaryRoot = resolve(tmpdir());
const profile = await mkdtemp(join(temporaryRoot, "codex-p3r-signature-"));
const server = createServer(async (request, response) => {
  if (withVideo && ["/p3_intro.webm", "/p3_loop.webm"].includes(request.url)) {
    try {
      const video = await fetch("http://127.0.0.1:47319" + request.url);
      if (!video.ok || !video.body) throw new Error("Missing test video");
      response.writeHead(200, { "Content-Type": "video/webm" });
      const stream = Readable.fromWeb(video.body);
      stream.on("error", () => response.destroy());
      stream.pipe(response);
    } catch { response.writeHead(502).end(); }
    return;
  }
  response.writeHead(request.url === "/" ? 200 : 404, { "Content-Type": "text/html; charset=utf-8" });
  response.end(request.url === "/" ? markup : "");
});
let browser, browserError, cdp;

async function waitFor(read, description, timeout = 8000) {
  const deadline = Date.now() + timeout;
  do {
    const value = await read();
    if (value) return value;
    await delay(125);
  } while (Date.now() < deadline);
  assert.fail(description);
}

async function run(expression) {
  const response = await cdp.call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
  if (response.exceptionDetails) throw new Error(response.result.description || "Fixture evaluation failed.");
  return response.result.value;
}

function runPage(callback) {
  return run(`(${callback})()`);
}

try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const page = `http://127.0.0.1:${server.address().port}/`;
  browser = spawn(edge, [
    "--headless=new", "--no-first-run", "--disable-background-networking",
    "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0", "--user-data-dir=" + profile,
    "--window-size=1430,880", page,
  ], { windowsHide: true, stdio: "ignore" });
  browser.on("error", error => { browserError = error; });

  const target = await waitFor(async () => {
    if (browserError || browser.exitCode !== null) throw browserError || new Error("The fixture browser exited.");
    const marker = await readFile(join(profile, "DevToolsActivePort"), "utf8").catch(() => "");
    const port = Number(marker.split(/\r?\n/, 1)[0]);
    if (!port) return undefined;
    try {
      await assertListener(port, browser.pid);
      return (await localJson(port, "/json/list")).find(target => target.type === "page" && target.url === page &&
        target.webSocketDebuggerUrl?.startsWith(`ws://127.0.0.1:${port}/devtools/page/`));
    } catch {
      return undefined;
    }
  }, "The verified loopback fixture renderer did not start.", 12000);
  cdp = new Cdp(target.webSocketDebuggerUrl);
  await waitFor(() => run("document.readyState === 'complete' && Boolean(document.querySelector('.keyword'))"), "The fixture page did not load.");
  const readNativeState = () => runPage(() => {
    const syntax = getComputedStyle(document.querySelector(".keyword"));
    return {
      syntax: [syntax.color, syntax.fontFamily, syntax.fontSize, syntax.fontWeight],
      bodyStyle: document.body.getAttribute("style"),
      nativeTheme: document.documentElement.dataset.theme,
      mainBackground: getComputedStyle(document.querySelector("main")).backgroundColor,
      shellVeil: getComputedStyle(document.querySelector("[data-app-shell-frame]")).backgroundImage,
      backing: getComputedStyle(document.querySelector("[data-app-shell-surface-backing]")).backgroundColor,
      loader: getComputedStyle(document.querySelector("#sidebar-busy")).animationName,
    };
  });
  const baseline = await readNativeState();
  let payload = await buildPayload(assets, { mode: "signature" });
  if (withVideo) {
    const fixtureLoader = () => {
      const urls = [];
      return {
        async open(name) {
          const response = await fetch("/" + name);
          if (!response.ok) throw Error("Fixture could not reach P3R media.");
          const url = URL.createObjectURL(await response.blob());
          urls.push(url);
          return url;
        },
        cleanup() { urls.forEach(url => URL.revokeObjectURL(url)); },
      };
    };
    payload = payload.replace("media: createP3rMediaLoader()", "media: (" + fixtureLoader.toString() + ")()");
  }
  const installed = await run(payload);
  await waitFor(() => run("document.documentElement.classList.contains('p3r-ready')"), "Signature did not reveal its controls.");
  assert.ok(installed.signature && installed.active && installed.mounted, "the Signature payload mounted its own stage and controls");
  assert.equal((await run("window.__codexP3r.info()")).styles, 1);

  const readBadges = () => runPage(() => ["settled", "latest", "empty"].map(id => {
    const element = document.getElementById(id);
    return [element.hasAttribute("data-p3r-response"), getComputedStyle(element, "::after").content];
  }));
  assert.deepEqual(await readBadges(), [[true, '"CODEX // TALK"'], [true, '"CODEX // TALK"'], [false, "none"]]);
  const themed = await readNativeState();
  assert.deepEqual(themed.syntax, baseline.syntax, "syntax token color, weight, size and font remain native");
  assert.equal(themed.bodyStyle, baseline.bodyStyle, "native body retains its inline style");
  assert.equal(themed.nativeTheme, baseline.nativeTheme, "the selected native appearance remains in effect");
  assert.equal(themed.mainBackground, "rgba(0, 0, 0, 0)");
  assert.equal(themed.shellVeil, "none", "the native shell veil is replaced by the reference video scrim");
  assert.equal(themed.backing, "rgba(0, 0, 0, 0)", "the native backing plate does not cover the video");
  assert.equal(themed.loader, "none", "the native sidebar spinner keeps its glyph without rotating");
  const typography = await runPage(() => ["body", "[data-user-message-bubble]", "article p",
    "article strong", "[data-interactive-row-button]", "[data-codex-composer]"].map(selector => {
    const css = getComputedStyle(document.querySelector(selector));
    return [css.fontFamily, css.fontWeight, css.fontVariationSettings];
  }));
  for (const [family] of typography) assert.match(family, /^Bahnschrift, "Noto Sans SC", "Noto Sans JP", "Microsoft YaHei UI"/);
  assert.equal(typography[1][1], "600");
  assert.equal(typography[2][1], "600");
  assert.equal(typography[3][1], "700");
  assert.equal(typography[5][1], "600");

  await runPage(async () => {
    const page = document.querySelector("#recent-page");
    for (let attempt = 0; attempt < 4; attempt++) {
      page.innerHTML = '<div class="flex w-full justify-center py-3"><span data-loading-indicator></span></div>';
      await new Promise(resolve => setTimeout(resolve, 35));
      page.innerHTML = '<div class="min-h-px w-full"></div>';
      await new Promise(resolve => setTimeout(resolve, 35));
    }
  });
  assert.equal(await run("getComputedStyle(document.querySelector('#recent-page > div')).display"), "none",
    "repeated pagination with no new rows stops observing the sentinel");
  await runPage(() => {
    const row = document.createElement("div");
    row.setAttribute("role", "listitem");
    row.innerHTML = '<div data-app-action-sidebar-thread-row>下一页新增项</div>';
    document.querySelector("#recent-page").before(row);
  });
  await waitFor(() => run("getComputedStyle(document.querySelector('#recent-page > div')).display !== 'none'"),
    "progress should allow automatic pagination again");

  const geometry = await runPage(() => {
    const byId = id => document.getElementById(id);
    const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
    const main = document.querySelector("main").getBoundingClientRect();
    const watermark = byId("ag-p3r-watermark");
    const word = watermark.querySelector(".ag-p3r-wm-word");
    const bounds = watermark.getBoundingClientRect();
    const hud = byId("ag-p3r-moon").getBoundingClientRect();
    const dock = byId("ag-p3r-dock").getBoundingClientRect();
    const actions = [...document.querySelectorAll("[data-control-group]")].map(element => element.getBoundingClientRect());
    const surface = document.querySelector("[data-composer-surface-variant]");
    const row = document.querySelector('[data-app-action-sidebar-thread-row][aria-current="page"]');
    const rowBounds = row.getBoundingClientRect();
    const hit = document.elementFromPoint(rowBounds.right - 12, rowBounds.top + rowBounds.height / 2);
    return {
      watermarkContent: getComputedStyle(word, "::before").content,
      watermarkText: word.textContent,
      watermarkClipped: getComputedStyle(watermark).overflow === "hidden" &&
        Math.abs(bounds.left - main.left) <= 1 && Math.abs(bounds.top - main.top) <= 1 &&
        bounds.right <= innerWidth + 1 && bounds.bottom <= innerHeight + 1,
      visible: hud.width > 0 && dock.width > 0 && getComputedStyle(byId("ag-p3r-moon")).visibility === "visible",
      overlap: actions.some(box => overlaps(box, hud) || overlaps(box, dock)),
      composerClipped: getComputedStyle(surface).clipPath !== "none",
      composerPolygons: ["::before", "::after"].map(pseudo => getComputedStyle(surface, pseudo).clipPath.startsWith("polygon(")),
      sidebarClickable: Boolean(hit?.closest("[data-interactive-row-button]")),
    };
  });
  assert.deepEqual(geometry, {
    watermarkContent: '"RELOAD"', watermarkText: "", watermarkClipped: true, visible: true, overlap: false,
    composerClipped: false, composerPolygons: [true, true], sidebarClickable: true,
  });

  await runPage(() => { document.getElementById("stop").hidden = false; });
  await waitFor(() => run("document.querySelector('#latest').getAttribute('data-p3r-live') === 'true'"), "A visible stop button did not activate the latest reply.");
  assert.deepEqual(await readBadges(), [[true, '"CODEX // TALK"'], [true, '"CODEX // LIVE SYNC"'], [false, "none"]]);

  const point = await runPage(() => {
    const box = document.getElementById("ag-p3r-pill").getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  await cdp.call("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, ...point });
  await cdp.call("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, ...point });
  const panel = await runPage(() => {
    const panel = document.getElementById("ag-p3r-card");
    return {
      open: getComputedStyle(panel).display === "flex",
      switches: panel.querySelectorAll('input[type="checkbox"]').length,
      sliders: panel.querySelectorAll('input[type="range"]').length,
      buttons: panel.querySelectorAll("button").length,
    };
  });
  assert.deepEqual(panel, { open: true, switches: 8, sliders: 2, buttons: 4 });
  const recallState = () => runPage(() => {
    const byId = id => document.getElementById("ag-p3r-" + id);
    const edge = byId("recall");
    const bounds = edge.getBoundingClientRect();
    const edgeStyle = getComputedStyle(edge);
    const visible = edgeStyle.display !== "none";
    return {
      moon: getComputedStyle(byId("moon")).display !== "none",
      pill: getComputedStyle(byId("pill")).display !== "none",
      panel: edge.getAttribute("aria-expanded") === "true",
      edge: visible,
      opacity: visible ? Number(edgeStyle.opacity) : 0,
      width: bounds.width,
      height: bounds.height,
    };
  });
  assert.deepEqual(await recallState(), {
    moon: true, pill: true, panel: true, edge: false, opacity: 0, width: 0, height: 0,
  });
  await runPage(() => {
    document.getElementById("ag-p3r-chk-moon").click();
    document.getElementById("ag-p3r-chk-hide-pill").click();
    document.getElementById("ag-p3r-btn-close").click();
  });
  assert.deepEqual(await recallState(), {
    moon: false, pill: false, panel: false, edge: true, opacity: 0.92, width: 24, height: 64,
  });
  assert.deepEqual(await runPage(() => {
    const { moonHud, hidePill } = JSON.parse(localStorage.getItem("ag_p3r_reload_cfg_v1"));
    return { moonHud, hidePill };
  }), { moonHud: false, hidePill: true });
  const pressRecall = async (modifiers = 9) => {
    const key = { modifiers, code: "KeyP", key: "P", windowsVirtualKeyCode: 80 };
    await cdp.call("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key });
    await cdp.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
  };
  await pressRecall(11);
  assert.equal((await recallState()).panel, false, "Ctrl+Alt+Shift+P is not a recall shortcut.");
  await pressRecall();
  assert.equal((await recallState()).panel, true);
  await pressRecall();
  assert.equal((await recallState()).panel, false);
  const edgePoint = await runPage(() => {
    const box = document.getElementById("ag-p3r-recall").getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  await cdp.call("Input.dispatchMouseEvent", { type: "mouseMoved", ...edgePoint });
  await waitFor(async () => (await recallState()).opacity === 1, "Hover must brighten the edge tab.");
  assert.equal(await runPage(() => getComputedStyle(document.querySelector("#ag-p3r-recall > span")).borderLeftColor),
    "rgb(244, 232, 24)");
  await cdp.call("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", clickCount: 1, ...edgePoint });
  await cdp.call("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", clickCount: 1, ...edgePoint });
  assert.equal((await recallState()).panel, true, "Clicking the edge tab must open TACTICS.");
  await cdp.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: 30, y: 45 });
  assert.equal((await recallState()).opacity, 1, "The edge tab stays bright while TACTICS is open.");
  const togglePreview = () => runPage(() => document.getElementById("ag-p3r-btn-peek").click());
  await togglePreview();
  assert.equal((await recallState()).edge, false, "Panoramic preview must hide the tab.");
  await togglePreview();
  assert.equal((await recallState()).edge, true, "Exiting preview must restore the tab.");
  await runPage(() => document.getElementById("ag-p3r-btn-close").click());
  await waitFor(async () => (await recallState()).opacity === 0.92, "A closed tab stays visible at rest.");
  await pressRecall();
  await runPage(() => {
    document.getElementById("ag-p3r-chk-moon").click();
    document.getElementById("ag-p3r-chk-hide-pill").click();
  });
  assert.deepEqual(await recallState(), {
    moon: true, pill: true, panel: true, edge: false, opacity: 0, width: 0, height: 0,
  });
  if (withVideo) {
    const media = await waitFor(async () => {
      const frame = await run("window.__codexP3r.info()");
      return frame.mode === "video-loop" && frame.loop.playing && frame.loop.time > 0.2 && frame;
    }, "4K intro did not hand off to a playing 4K loop.", 15000);
    assert.equal(media.intro.width, 3840);
    assert.equal(media.intro.height, 2160);
    assert.equal(media.loop.width, 3840);
    assert.equal(media.loop.height, 2160);
    assert.equal(media.error, "");
    await runPage(() => { document.querySelector("main").hidden = true; });
    await waitFor(() => run("document.querySelector('#ag-p3r-live-wallpaper video[loop]').paused"), "the loop pauses when its view disappears");
    await runPage(() => {
      const main = document.querySelector("main");
      const alternate = document.createElement("main");
      alternate.setAttribute("data-app-shell-main-surface", "");
      alternate.id = "alternate-view";
      alternate.innerHTML = '<div data-rail-chat-transcript>备用会话</div>';
      main.after(alternate);
    });
    await waitFor(() => run("(() => {const el=document.querySelector('#ag-p3r-live-wallpaper'); const css=getComputedStyle(el);return css.visibility==='visible' && css.opacity==='1' && !el.querySelector('video[loop]').paused})()"),
      "the handed-off loop must become visible again after the view is restored");
    await runPage(() => {
      document.querySelector("main").hidden = false;
      document.querySelector("#alternate-view").remove();
    });
  }
  if (screenshot) {
    await runPage(async () => {
      await Promise.allSettled(document.getElementById("ag-p3r-card").getAnimations().map(animation => animation.finished));
    });
    const capture = await cdp.call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    await writeFile(screenshot, Buffer.from(capture.data, "base64"));
  }
  await runPage(() => {
    document.getElementById("ag-p3r-btn-close").click();
    document.getElementById("stop").hidden = true;
    const menu = document.getElementById("native-menu");
    menu.hidden = false;
    menu.querySelector("button").focus();
  });
  await waitFor(() => run("!document.querySelector('#latest').hasAttribute('data-p3r-live')"), "The live badge remained after generation stopped.");
  assert.equal(await run("document.activeElement.getAttribute('role')"), "menuitem");
  assert.equal(await run("getComputedStyle(document.getElementById('native-menu')).clipPath"), "none");

  await run("window.__codexP3r.cleanup()");
  const ownedNodes = "[data-codex-p3r],[data-codex-p3r-wallpaper],style[data-codex-p3r-style],[data-p3r-response],[data-p3r-live],[id^='ag-p3r-']";
  assert.equal(await run(`document.querySelectorAll(${JSON.stringify(ownedNodes)}).length`), 0);
  assert.deepEqual(await readNativeState(), baseline, "cleanup restores the native CSS and spinner");
  assert.equal(await run("document.documentElement.className"), "fixture-ui");
  console.log("Signature smoke passed: response badges, control panel, clipping, native syntax and cleanup.");
} finally {
  cdp?.close();
  if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
    const exited = once(browser, "exit");
    browser.kill();
    await Promise.race([exited, delay(2500)]);
  }
  if (server.listening) await new Promise(resolve => server.close(resolve));
  assert.equal(dirname(profile), temporaryRoot);
  await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}
