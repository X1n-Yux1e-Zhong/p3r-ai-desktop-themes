import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { assertListener, buildPayload, Cdp, localJson } from "../src/codex.mjs";
import { findEdge, writeFixtureAssets } from "./fixtures.mjs";

const customAssets = process.argv[2];
const screenshot = process.argv[3];
const edge = findEdge();
const profile = await mkdtemp(join(tmpdir(), "codex-p3r-edge-"));
const markup = [
  '<!doctype html><html lang="zh-CN" data-theme="light"><meta charset="utf-8"><title>P3R 样式自测</title>',
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'">',
  '<style>',
  'html,body,#root{margin:0;height:100%;font:15px/1.55 "Segoe UI",sans-serif}',
  'html[data-theme=light]{--color-surface:#f9f9f7;--color-text:#2d2d2b;--color-background-composer-surface:#fafaf9}',
  '#root{display:grid;grid-template-columns:238px 1fr;grid-template-rows:52px 1fr;color:var(--color-token-text-primary,#eee);background:var(--color-token-main-surface-primary,#161b24)}',
  'header{grid-column:1/-1;padding:14px 24px;border-bottom:1px solid #51eefc42;background:#031130db;font-size:17px;font-weight:650}',
  'nav{background:var(--color-token-sidebar-surface-primary,#111823);padding:25px 17px;border-right:1px solid #51eefc38;min-height:0}',
  'nav button{display:block;text-align:left;width:100%;padding:9px 12px;margin:4px 0;border:0;border-radius:2px;background:transparent;color:inherit;font:inherit}',
  'nav p{color:#9ebad3;font-size:12px;margin:23px 12px 6px} nav .new{border:1px solid #51eefc58;background:#0b2650;margin-bottom:18px}',
  'main{min-width:0;min-height:0;overflow:auto;display:grid;grid-template-rows:1fr auto;background:var(--color-surface);color:var(--color-text)}',
  '.work{width:min(780px,calc(100% - 64px));margin:42px auto 22px;min-width:0}',
  '.heading{font-size:16px;margin:0 0 20px}.question{width:fit-content;margin:0 0 19px auto;padding:9px 14px;border:1px solid #51eefc67;background:#10335eed}',
  'article{max-width:88%;margin-bottom:22px} article p{margin:0 0 12px} code{font-family:"Cascadia Mono",monospace}',
  'pre{margin:8px 0 11px;padding:13px 16px;background:#07152c;color:#dae9f5;overflow:auto;border:1px solid #577aa34d;border-radius:4px;font-size:14px}',
  '.keyword{color:rgb(121,180,255)}.comment{color:rgb(145,167,194)}',
  'footer{position:sticky;bottom:0;padding:8px 20px 22px}',
  'form{display:grid;gap:6px;width:min(780px,calc(100% - 24px));margin:auto;padding:12px 15px 9px;box-sizing:border-box}',
  '[data-composer-surface-variant]{position:relative;background:var(--color-background-composer-surface);border-radius:22px;padding:12px 15px 9px}',
  '[contenteditable]{outline:none;min-height:34px;color:var(--color-text)}[contenteditable]:focus{outline:1px solid #51eefc}',
  '.tools{display:flex;justify-content:space-between;align-items:center;font-size:13px;color:#a8cfe7}',
  '.send{background:#1269cc;color:#eaf6ff;border:1px solid #51eefc7a;border-radius:3px;padding:5px 12px;font:inherit}',
  '</style><div id="root">',
  '<header>Codex <span style="margin-left:20px;font-size:13px;font-weight:400;color:#a9cde9">P3R 外观预览</span></header>',
  '<nav aria-label="会话"><button class="new">＋ 新聊天</button><p>项目</p>',
  '<button>Codex 主题</button><p>最近</p>',
  '<button aria-current="page">玻璃卡片与代码</button><button>渲染性能检查</button><button>窗口尺寸适配</button></nav>',
  '<main data-app-shell-main-surface><div class="work" data-rail-chat-transcript><h1 class="heading">玻璃卡片与代码</h1>',
  '<p class="question">切到 Canvas2D 后，三张图还能对齐吗？</p>',
  '<article data-markdown-text-style="assistant-message"><p>可以。两种渲染方式共用同一套图层坐标。窗口缩放时，领带和眼睛会跟着主体同步移动。</p>',
  '<pre><code><span class="comment">// 三层共用原画坐标</span>\n<span class="keyword">const</span> frame = layout(width, height);\npaint(layer.body, frame.body);\npaint(layer.tie, frame.tie);\npaint(layer.eye, frame.eye);</code></pre>',
  '<p style="margin:0">降级后继续保留领带轻摆和眨眼，代码样式由原来的高亮规则负责。</p></article>',
  '<article data-message-author-role="assistant"><p style="margin:0">刷新或切换页面后，壁纸会等界面就绪再挂载。</p></article></div>',
  '<footer data-composer-placement="thread" data-codex-composer-root><div data-composer-surface-variant="default"><div contenteditable="true" role="textbox" data-codex-composer aria-label="消息">继续验证热重载</div>',
  '<div class="tools"><span>＋　项目目录</span><button type="button" class="send">发送 ↑</button></div></div></footer>',
  '</main></div></html>',
].join("\n");

const server = createServer((req, res) => {
  res.writeHead(req.url === "/" ? 200 : 404, { "Content-Type": "text/html; charset=utf-8" });
  res.end(req.url === "/" ? markup : "");
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
const page = "http://127.0.0.1:" + server.address().port + "/";
const child = spawn(edge, [
  "--headless=new", "--no-first-run", "--disable-background-networking",
  "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0", "--user-data-dir=" + profile,
  "--window-size=1430,880", page,
], { windowsHide: true, stdio: "ignore" });
let browserError, cdp;
child.on("error", error => { browserError = error; });

try {
  let target;
  for (let attempt = 0; attempt < 50 && !target; attempt++) {
    if (browserError || child.exitCode !== null) throw browserError || new Error("Test browser exited.");
    try {
      const marker = await readFile(join(profile, "DevToolsActivePort"), "utf8");
      const port = Number(marker.split(/\r?\n/)[0]);
      await assertListener(port, child.pid);
      target = (await localJson(port, "/json/list")).find(t => t.type === "page" && t.url === page &&
        t.webSocketDebuggerUrl?.startsWith("ws://127.0.0.1:" + port + "/devtools/page/"));
    } catch {
      await delay(200);
    }
  }
  assert.ok(target, "test renderer is available");
  cdp = new Cdp(target.webSocketDebuggerUrl);
  async function run(expression) {
    const response = await cdp.call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (response.exceptionDetails) throw new Error(response.result.description || "Evaluation failed.");
    return response.result.value;
  }
  const info = () => run("window.__codexP3r?.info()");
  let fixtureReady = false;
  for (let attempt = 0; attempt < 35 && !fixtureReady; attempt++) {
    fixtureReady = await run("Boolean(document.querySelector('.keyword'))").catch(() => false);
    if (!fixtureReady) await delay(150);
  }
  assert.ok(fixtureReady, "the local test page rendered");
  const assets = customAssets || join(profile, "assets");
  if (!customAssets) await writeFixtureAssets(assets);
  const payload = await buildPayload(assets, { mode: "canvas" });
  const color = "getComputedStyle(document.querySelector('.keyword')).color";
  const initialColor = await run(color);
  const codeFont = "getComputedStyle(document.querySelector('pre code')).fontFamily";
  const initialCodeFont = await run(codeFont);
  const first = await run(payload);
  assert.equal(first.layers, 1);
  assert.equal(first.styles, 1);
  assert.equal(await run(color), initialColor);
  assert.ok(first.active && first.mounted);
  assert.equal(await run(codeFont), initialCodeFont);
  const clickable = await run("(() => {const b=document.querySelector('.send'); const r=b.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===b})()");
  assert.equal(clickable, true);
  await run("document.querySelector('[contenteditable]').focus()");
  assert.equal(await run("document.activeElement.isContentEditable"), true);
  if (screenshot) {
    await delay(2350);
    const capture = await cdp.call("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
    await writeFile(screenshot, Buffer.from(capture.data, "base64"));
  }
  const scrolling = await run("(() => {const main=document.querySelector('main'); const work=main.querySelector('.work'); const card=work.querySelector('article'); for(let i=0;i<16;i++)work.append(card.cloneNode(true)); main.scrollTop=main.scrollHeight; return main.scrollHeight>main.clientHeight && main.scrollTop>0 && document.querySelector('[data-codex-p3r-wallpaper]').isConnected;})()");
  assert.equal(scrolling, true);
  await run("document.querySelector('[data-codex-p3r-wallpaper]').remove()");
  assert.equal((await info()).mounted, true);
  if (first.mode === "webgl") {
    const lost = await run("(() => {const ext=document.querySelector('[data-codex-p3r-wallpaper]').getContext('webgl').getExtension('WEBGL_lose_context'); if(!ext) return false; ext.loseContext(); return true;})()");
    if (lost) {
      await delay(300);
      const fallback = await info();
      assert.equal(fallback.mode, "canvas2d");
      assert.equal(fallback.layers, 1);
    }
  }
  const changed = payload.replace(/"token":"[a-f\d]{16}"/, '"token":"bbbbbbbbbbbbbbbb"')
    .replace("--p3r-base: #040d22", "--p3r-base: #040d23");
  const second = await run(changed);
  assert.notEqual(second.token, first.token);
  assert.equal(second.layers, 1);
  assert.equal(second.styles, 1);
  const broken = changed.replace("bbbbbbbbbbbbbbbb", "cccccccccccccccc")
    .replace(/data:image\/webp;base64,[a-z0-9+/=]+/i, "data:image/webp;base64,eA==");
  await assert.rejects(run(broken));
  assert.equal((await info()).token, second.token, "failed candidate preserves the previous skin");
  assert.equal((await info()).layers, 1);
  assert.equal(await run(color), initialColor);
  await run("window.__codexP3r.cleanup()");
  assert.equal(await run("document.querySelectorAll('[data-codex-p3r],[data-codex-p3r-wallpaper],style[data-codex-p3r-style]').length"), 0);
  assert.equal(await run("getComputedStyle(document.querySelector('main')).backgroundColor"), "rgb(249, 249, 247)");
  assert.equal(await run(color), initialColor);
  console.log("Canvas checks passed: assets, syntax colors, input focus, long conversation, self-heal, reload rollback, and cleanup.");
} finally {
  cdp?.close();
  if (child.pid && child.exitCode === null && child.signalCode === null) {
    const exited = once(child, "exit");
    child.kill();
    await Promise.race([exited, delay(2500)]);
  }
  await new Promise(resolve => server.close(resolve));
  await rm(profile, { recursive: true, force: true, maxRetries: 3 });
}
