import { request } from "node:http";

export const mediaBindingName = "__codexP3rReadMedia";
export const mediaServiceUrl = "http://127.0.0.1:47319";
const receiverName = "__codexP3rMediaReceiver";
const filenames = new Set(["p3_intro.webm", "p3_loop.webm"]);
const maximumBytes = 96 * 1024 * 1024;
const blockSize = 512 * 1024;

function openLocalVideo(filename, signal) {
  return new Promise((resolve, reject) => {
    const mediaRequest = request(new URL("/" + filename, mediaServiceUrl), {
      method: "GET",
      headers: { Range: "bytes=0-" },
      agent: false,
      timeout: 4500,
      signal,
    }, resolve);
    mediaRequest.once("error", reject);
    mediaRequest.once("timeout", () => mediaRequest.destroy(new Error("The local P3R media service timed out.")));
    mediaRequest.end();
  });
}

export class P3rMediaBridge {
  #cdp;
  #world;
  #starting;
  #unsubscribe;
  #jobs = new Map();

  constructor(cdp, worldName = "codex-p3r-theme") {
    this.#cdp = cdp;
    this.#world = worldName;
  }

  start() {
    if (!this.#starting) {
      this.#unsubscribe = this.#cdp.on("Runtime.bindingCalled", event => { void this.#receive(event); });
      this.#starting = (async () => {
        try {
          await this.#cdp.call("Runtime.enable");
          await this.#cdp.call("Runtime.addBinding", { name: mediaBindingName, executionContextName: this.#world });
        } catch (error) {
          this.#unsubscribe();
          this.#unsubscribe = undefined;
          await this.#cdp.call("Runtime.disable").catch(() => {});
          this.#starting = undefined;
          throw error;
        }
      })();
    }
    return this.#starting;
  }

  async cleanup() {
    await this.#starting?.catch(() => {});
    if (!this.#unsubscribe) return;
    this.#unsubscribe();
    this.#unsubscribe = undefined;
    for (const controller of this.#jobs.values()) controller.abort();
    this.#jobs.clear();
    await this.#cdp.call("Runtime.removeBinding", { name: mediaBindingName }).catch(() => {});
    await this.#cdp.call("Runtime.disable").catch(() => {});
    this.#starting = undefined;
  }

  async #send(executionContextId, id, state, value = null) {
    const expression = 'window.top === window && location.href.split(/[?#]/, 1)[0] === "app://-/index.html" && ' +
      'Boolean(globalThis.' + receiverName + '?.(' +
      [id, state, value].map(element => JSON.stringify(element)).join(",") + "))";
    const { result } = await this.#cdp.call("Runtime.evaluate", { expression, contextId: executionContextId, returnByValue: true }, 5000);
    return result?.value === true;
  }

  async #receive(event) {
    if (event?.name !== mediaBindingName || !Number.isInteger(event.executionContextId) || event.executionContextId <= 0 ||
      typeof event.payload !== "string" || event.payload.length > 180) return;
    let message;
    try { message = JSON.parse(event.payload); } catch { return; }
    if (!message || typeof message.id !== "string" || !/^[0-9a-f]{32}$/.test(message.id)) return;
    const { id, filename, operation } = message;
    const context = event.executionContextId;
    const key = context + ":" + id;
    if (operation === "cancel") { this.#jobs.get(key)?.abort(); return; }
    if (operation !== "open" || !filenames.has(filename) || this.#jobs.has(key)) return;
    if (this.#jobs.size >= 4) {
      await this.#send(context, id, "error", "Too many pending P3R media transfers.").catch(() => {});
      return;
    }

    const controller = new AbortController();
    this.#jobs.set(key, controller);
    let response;
    try {
      if (!await this.#send(context, id, "start") || controller.signal.aborted) return;
      response = await openLocalVideo(filename, AbortSignal.any([controller.signal, AbortSignal.timeout(18000)]));
      const expected = Number(response.headers["content-length"]);
      if (response.statusCode !== 206 || response.headers["content-type"] !== "video/webm" ||
        !Number.isSafeInteger(expected) || expected <= 0 || expected > maximumBytes ||
        response.headers["content-range"] !== "bytes 0-" + (expected - 1) + "/" + expected) {
        throw new Error("The local P3R media service returned an invalid video range.");
      }
      let size = 0;
      let blockBytes = 0;
      let chunks = [];
      let firstBlock = true;
      const sendBlock = () => {
        const block = Buffer.concat(chunks, blockBytes);
        if (firstBlock && (block.length < 4 || block.readUInt32BE() !== 0x1a45dfa3)) {
          throw new Error("The local P3R video lacks an EBML header.");
        }
        firstBlock = false;
        return this.#send(context, id, "data", block.toString("base64"));
      };
      for await (const chunk of response) {
        size += chunk.length;
        if (size > expected) throw new Error("The local P3R video exceeded its advertised length.");
        chunks.push(chunk);
        blockBytes += chunk.length;
        if (blockBytes < blockSize) continue;
        if (controller.signal.aborted || !await sendBlock()) return;
        chunks = [];
        blockBytes = 0;
      }
      if (size !== expected) throw new Error("The local P3R video was incomplete.");
      if (controller.signal.aborted || (blockBytes && !await sendBlock())) return;
      if (!controller.signal.aborted) await this.#send(context, id, "end");
    } catch (error) {
      if (!controller.signal.aborted) await this.#send(context, id, "error", error.message).catch(() => {});
    } finally {
      response?.destroy();
      this.#jobs.delete(key);
    }
  }
}

// This function is serialized into the isolated renderer world, so it owns all of its dependencies.
export function createP3rMediaLoader(win = window) {
  const binding = "__codexP3rReadMedia";
  const receiver = "__codexP3rMediaReceiver";
  const requests = new Map();
  const urls = new Set();
  let closed = false;
  let shared = win[receiver];
  if (!shared) {
    shared = (id, state, value) => {
      const transfer = shared.pending.get(id);
      if (!transfer) return false;
      if (state === "data") {
        try {
          if (typeof Uint8Array.fromBase64 === "function") transfer.chunks.push(Uint8Array.fromBase64(value));
          else {
            const decoded = win.atob(value);
            transfer.chunks.push(Uint8Array.from(decoded, char => char.charCodeAt(0)));
          }
        } catch (error) {
          transfer.complete(error);
          return false;
        }
      } else if (state === "end") {
        transfer.complete();
      } else if (state === "error") {
        transfer.complete(new Error(value));
      }
      return true;
    };
    shared.pending = new Map();
    shared.users = 0;
    win[receiver] = shared;
  }
  shared.users++;

  function open(filename) {
    if (closed || !["p3_intro.webm", "p3_loop.webm"].includes(filename) || typeof win[binding] !== "function") {
      return Promise.reject(new Error("The local P3R media bridge is not available."));
    }
    if (requests.has(filename)) return requests.get(filename).promise;
    const id = Array.from(win.crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, "0")).join("");
    const transfer = { id, chunks: [] };
    transfer.promise = new Promise((resolve, reject) => {
      transfer.complete = error => {
        if (!shared.pending.delete(id)) return;
        win.clearTimeout(transfer.timer);
        if (error) {
          requests.delete(filename);
          transfer.chunks = [];
          reject(error);
          return;
        }
        try {
          const url = win.URL.createObjectURL(new win.Blob(transfer.chunks, { type: "video/webm" }));
          urls.add(url);
          resolve(url);
        } catch (failure) {
          requests.delete(filename);
          reject(failure);
        } finally {
          transfer.chunks = [];
        }
      };
      shared.pending.set(id, transfer);
      transfer.timer = win.setTimeout(() => {
        transfer.complete(new Error("The local P3R video transfer timed out."));
        try { win[binding](JSON.stringify({ id, operation: "cancel" })); } catch {}
      }, 20000);
    });
    requests.set(filename, transfer);
    try { win[binding](JSON.stringify({ id, filename, operation: "open" })); }
    catch (error) { transfer.complete(error); }
    return transfer.promise;
  }

  function cleanup() {
    if (closed) return;
    closed = true;
    for (const transfer of requests.values()) {
      if (!shared.pending.has(transfer.id)) continue;
      transfer.complete(new Error("The P3R media loader was closed."));
      try { win[binding](JSON.stringify({ id: transfer.id, operation: "cancel" })); } catch {}
    }
    for (const url of urls) win.URL.revokeObjectURL(url);
    requests.clear();
    urls.clear();
    if (--shared.users === 0 && win[receiver] === shared) delete win[receiver];
  }

  return { open, cleanup };
}
