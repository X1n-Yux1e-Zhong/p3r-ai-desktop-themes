import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { get } from "node:http";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { join } from "node:path";
import { createP3rMediaLoader, mediaBindingName, P3rMediaBridge } from "./media.mjs";

const exec = promisify(execFile);
const origin = "app://-/index.html";
const world = "codex-p3r-theme";
const isMainDocument = "window.top === window && location.protocol === 'app:' && location.hostname === '-' && location.pathname === '/index.html'";
const fileNames = { body: "shenti_1080p.webp", tie: "lingdai.webp", eye: "yanjing.webp" };
const removeActive = "(() => {" +
  "window.__codexP3rPending?.abort(); window.__codexP3r?.cleanup();" +
  "window.__codexP3rFallbackPending?.abort(); window.__codexP3rFallback?.cleanup();" +
  "return !document.querySelector('[data-codex-p3r-wallpaper], [data-codex-p3r-style], [data-codex-p3r], " +
  "[data-codex-p3r-fallback], [data-p3r-response], [data-p3r-live], #ag-p3r-dock, #ag-p3r-moon, #ag-p3r-watermark, #ag-p3r-fx-layer') && " +
  "![...document.documentElement.classList].some(name => name.startsWith('p3r-'));" +
  "})()";

async function readStaticAssets(directory) {
  if (!directory) return {};
  const pairs = await Promise.all(Object.entries(fileNames).map(async ([key, file]) => {
    const asset = await readFile(join(directory, file)).catch(error => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    if (!asset) return undefined;
    if (asset.length < 20 || asset.length > 2_000_000 ||
        asset.toString("ascii", 0, 4) !== "RIFF" || asset.toString("ascii", 8, 12) !== "WEBP") {
      throw new Error("Invalid WebP: " + file);
    }
    return [key, "data:image/webp;base64," + asset.toString("base64")];
  }));
  return pairs.every(Boolean) ? Object.fromEntries(pairs) : {};
}

export async function buildPayload(assetDirectory, { mode = "signature" } = {}) {
  const [raw, css, rawSignature, assets] = await Promise.all([
    readFile(new URL("./renderer.mjs", import.meta.url), "utf8"),
    readFile(new URL("./theme.css", import.meta.url), "utf8"),
    mode === "signature" ? readFile(new URL("./signature.mjs", import.meta.url), "utf8") : "",
    readStaticAssets(assetDirectory),
  ]);
  const hasStaticAssets = Boolean(assets.body);
  if (mode === "canvas" && !hasStaticAssets) throw new Error("Canvas mode requires the three WebP files.");
  const source = raw.replace(/^export function createRenderer\(/m, "function createRenderer(");
  if (source === raw || !css.includes("__P3R_TOKEN__")) throw new Error("The renderer or CSS is malformed.");
  const signature = rawSignature.replace(/^export async function installSignature\(/m, "async function installSignature(");
  const loaderSource = mode === "signature" ? createP3rMediaLoader.toString() : "";
  if (mode === "signature" && rawSignature === signature) throw new Error("The Signature renderer is malformed.");
  const token = createHash("sha256").update(source).update(css).update(signature)
    .update(loaderSource).update(JSON.stringify(assets)).digest("hex").slice(0, 16);
  const config = JSON.stringify({ css, assets, token });
  const mountFallback = hasStaticAssets
    ? ", mountFallback: (parent, signal) => createRenderer().install({ ...options, parent, signal })"
    : "";
  const install = mode === "signature"
    ? "const options = " + config + ";\n" +
      "return installSignature({ ...options, media: createP3rMediaLoader()" + mountFallback + " });"
    : "return createRenderer().install(" + config + ");";
  const payload = "(function() {\n" + [source, signature, loaderSource, install].join("\n") + "\n})()";
  // Compile the locally authored payload before touching the running desktop.
  new Function("return " + payload);
  return payload;
}

export function ownsListener(output, port, pid) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !Number.isInteger(pid) || pid < 1) return false;
  const sockets = output.split(/\r?\n/).map(line => line.trim().split(/\s+/)).filter(
    row => row[0] === "TCP" && row[1]?.endsWith(":" + port) &&
      (row[2] === "0.0.0.0:0" || row[2] === "[::]:0")
  );
  return sockets.length === 1 && sockets[0][1] === "127.0.0.1:" + port && sockets[0].at(-1) === String(pid);
}

export function selectRenderer(targets, port) {
  return targets.find(target => {
    if (target.type !== "page" || target.url?.split(/[?#]/, 1)[0] !== origin) return false;
    try {
      const socket = new URL(target.webSocketDebuggerUrl);
      return socket.origin === "ws://127.0.0.1:" + port &&
        socket.pathname === "/devtools/page/" + target.id && !socket.search && !socket.hash;
    } catch {
      return false;
    }
  });
}

export async function assertListener(port, pid) {
  const { stdout } = await exec("netstat.exe", ["-ano", "-p", "tcp"], { windowsHide: true, timeout: 5000 });
  if (!ownsListener(stdout, port, pid)) throw new Error("The debugger is not owned by the managed loopback process.");
}

export function localJson(port, path) {
  return new Promise((resolve, reject) => {
    const request = get({ hostname: "127.0.0.1", port, path, agent: false, timeout: 2500 }, response => {
      if (response.statusCode !== 200) {
        response.resume();
        reject(new Error("Debugger returned HTTP " + response.statusCode));
        return;
      }
      let body = "";
      response.setEncoding("utf8");
      response.on("data", chunk => {
        body += chunk;
        if (body.length > 2_000_000) request.destroy(new Error("Debugger response is too large."));
      });
      response.on("error", reject);
      response.on("end", () => {
        try { resolve(JSON.parse(body)); } catch (error) { reject(error); }
      });
    });
    request.on("error", reject);
    request.on("timeout", () => request.destroy(new Error("Debugger request timed out.")));
  });
}

export class Cdp {
  #socket;
  #requests = new Map();
  #listeners = new Map();
  #sequence = 0;
  #opened;

  constructor(url) {
    this.#socket = new WebSocket(url);
    this.#opened = this.#open();
    this.#socket.addEventListener("message", event => {
      if (typeof event.data !== "string") return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      if (typeof message.method === "string") {
        for (const listener of this.#listeners.get(message.method) || []) listener(message.params);
        return;
      }
      const answer = this.#requests.get(message.id);
      if (!answer) return;
      if (message.error) answer.reject(new Error(message.error.message));
      else answer.resolve(message.result);
    });
    this.#socket.addEventListener("close", () => this.#failPending());
    this.#socket.addEventListener("error", () => this.#failPending());
  }

  get alive() { return this.#socket.readyState === WebSocket.OPEN; }

  on(method, listener) {
    if (!this.#listeners.has(method)) this.#listeners.set(method, new Set());
    const listeners = this.#listeners.get(method);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0) this.#listeners.delete(method);
    };
  }

  #open() {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.close();
        reject(new Error("Debugger WebSocket open timed out."));
      }, 4000);
      this.#socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
      const fail = () => { clearTimeout(timer); reject(new Error("Debugger WebSocket did not open.")); };
      this.#socket.addEventListener("error", fail, { once: true });
      this.#socket.addEventListener("close", fail, { once: true });
    });
  }

  #failPending() {
    for (const request of this.#requests.values()) request.reject(new Error("Debugger connection closed."));
  }

  async call(method, params = {}, timeout = 16000) {
    await this.#opened;
    const id = ++this.#sequence;
    return new Promise((resolve, reject) => {
      const settle = (done, result) => {
        clearTimeout(timer);
        this.#requests.delete(id);
        done(result);
      };
      const timer = setTimeout(() => settle(reject, new Error(method + " timed out.")), timeout);
      this.#requests.set(id, { resolve: value => settle(resolve, value), reject: error => settle(reject, error) });
      try { this.#socket.send(JSON.stringify({ id, method, params })); } catch (error) { settle(reject, error); }
    });
  }

  close() { this.#socket.close(); }
}

export class RendererSession {
  #cdp;
  #media;
  #script;
  #payload;

  constructor(target) {
    this.#cdp = new Cdp(target.webSocketDebuggerUrl);
    this.#media = new P3rMediaBridge(this.#cdp, world);
  }
  get alive() { return this.#cdp.alive; }

  async run(expression) {
    const { frameTree } = await this.#cdp.call("Page.getFrameTree");
    if (frameTree.frame.url.split(/[?#]/, 1)[0] !== origin) throw new Error("The Codex document has changed.");
    const { executionContextId } = await this.#cdp.call("Page.createIsolatedWorld", {
      frameId: frameTree.frame.id, worldName: world,
    });
    const reply = await this.#cdp.call("Runtime.evaluate", {
      expression: "(" + isMainDocument + ") ? (" + expression + ") : {p3rBlockedByNavigation:true}",
      contextId: executionContextId, returnByValue: true, awaitPromise: true,
    });
    if (reply.exceptionDetails) throw new Error(reply.result.description?.split("\n", 1)[0] || "Renderer rejected the theme.");
    if (reply.result.value?.p3rBlockedByNavigation) throw new Error("The Codex document has changed.");
    return reply.result.value;
  }

  async apply(payload) {
    await this.#media.start();
    if (this.#payload === payload) return this.run(payload);
    const guard = "(" + isMainDocument + ") ? ";
    const injection = guard + payload + ".catch(error => console.warn('P3R wallpaper:', error.message)) : undefined";
    const { identifier } = await this.#cdp.call("Page.addScriptToEvaluateOnNewDocument", {
      source: injection, worldName: world,
    });
    try {
      const state = await this.run(payload);
      if (!state?.active || !state?.mounted || state.layers !== 1) throw new Error("The wallpaper did not become active.");
      if (this.#script) await this.#cdp.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: this.#script });
      this.#payload = payload;
      this.#script = identifier;
      return state;
    } catch (error) {
      await this.#cdp.call("Page.removeScriptToEvaluateOnNewDocument", { identifier }).catch(() => {});
      if (this.#payload) await this.run(this.#payload).catch(() => {});
      else await this.run(removeActive).catch(() => {});
      throw error;
    }
  }

  status() { return this.run("window.__codexP3r?.info() ?? null"); }

  async restore({ preserveBinding = false } = {}) {
    if (this.#script) await this.#cdp.call("Page.removeScriptToEvaluateOnNewDocument", { identifier: this.#script });
    this.#script = undefined;
    this.#payload = undefined;
    if (!await this.run(removeActive)) throw new Error("Renderer still has a theme layer after cleanup.");
    await this.#media.cleanup();
    if (!preserveBinding) await this.run("delete globalThis[" + JSON.stringify(mediaBindingName) + "]");
  }

  close() {
    void this.#media.cleanup().finally(() => this.#cdp.close());
  }
}
