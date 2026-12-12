import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const requireCjs = createRequire(import.meta.url);

export function loadHookSource() {
  const code = fs.readFileSync(path.join(root, 'src', 'p3r-main.js'), 'utf8');
  const sandbox = {
    require: requireCjs,
    process,
    console: { log() {}, warn() {}, error() {} },
    URL,
    WeakMap,
    WeakSet,
    setTimeout,
    clearTimeout
  };
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: 'p3r-main.js' });
  return sandbox;
}

export function tick() {
  return new Promise((resolve) => setImmediate(resolve));
}

const { EventEmitter } = requireCjs('node:events');

export class FakeContents extends EventEmitter {
  constructor(type, url) {
    super();
    this.type = type;
    this.url = url;
    this.destroyed = false;
    this.insertCalls = 0;
    this.inserted = [];
    this.removed = [];
    this.jsCalls = [];
  }
  getType() { return this.type; }
  getURL() { return this.url; }
  isDestroyed() { return this.destroyed; }
  insertCSS(css, options) {
    this.insertCalls += 1;
    const key = `css-${this.insertCalls}`;
    this.inserted.push(key);
    this.lastCss = css;
    this.lastOptions = options;
    return Promise.resolve(key);
  }
  removeInsertedCSS(key) {
    this.removed.push(key);
    this.inserted = this.inserted.filter((item) => item !== key);
    return Promise.resolve();
  }
  executeJavaScript(code, world) {
    this.jsCalls.push({ code, world });
    return Promise.resolve();
  }
}

export function fakeElectron() {
  class FakeWebRequest {
    constructor() { this.registered = []; }
    onHeadersReceived(filter, handler) { this.registered.push({ filter, handler }); }
  }
  const app = new EventEmitter();
  const session = { defaultSession: new (class { constructor() { this.webRequest = new FakeWebRequest(); } })() };
  const electron = {
    app,
    session,
    webContents: { getAllWebContents: () => [] }
  };
  return electron;
}
