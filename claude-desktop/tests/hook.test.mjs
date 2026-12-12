import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { loadHookSource, fakeElectron, FakeContents, tick } from './_helpers.mjs';

const sandbox = loadHookSource();
const install = sandbox.__p3rMainInstall;
const api = install.__test;

function tempHome(value) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p3r-hook-'));
  process.env.P3R_CLAUDE_HOME = dir;
  if (value !== undefined) writeMode(dir, value);
  return dir;
}

function writeMode(home, value) {
  const file = path.join(home, 'mode.json');
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value), 'utf8');
  const stamp = new Date(Date.now() + Math.random() * 5000);
  fs.utimesSync(file, stamp, stamp);
}

const CSP = "default-src 'self'; script-src 'nonce-TestNonce123' 'strict-dynamic' https:; " +
  "style-src 'self' 'unsafe-inline'; media-src 'self' blob:; object-src 'none'; " +
  "frame-ancestors 'self'; block-all-mixed-content; upgrade-insecure-requests";

const DETAILS = { resourceType: 'mainFrame', url: 'https://claude.ai/epitaxy' };
const response = () => ({
  statusLine: 'HTTP/1.1 200',
  responseHeaders: {
    'Content-Security-Policy': [CSP],
    'Content-Type': ['text/html; charset=utf-8']
  }
});

test('tweakCsp keeps nonce/strict-dynamic and only touches media-src + UIR', () => {
  const out = api.tweakCsp(CSP);
  assert.match(out, /script-src 'nonce-TestNonce123' 'strict-dynamic' https:/);
  assert.match(out, /style-src 'self' 'unsafe-inline'/);
  assert.match(out, /media-src 'self' blob: http:\/\/127\.0\.0\.1:47319/);
  assert.match(out, /object-src 'none'/);
  assert.match(out, /frame-ancestors 'self'/);
  assert.doesNotMatch(out, /upgrade-insecure-requests/);
});

test('tweakCsp is idempotent and does not duplicate the media origin', () => {
  const once = api.tweakCsp(CSP);
  const twice = api.tweakCsp(once);
  assert.equal(twice, once);
  assert.equal((once.match(/http:\/\/127\.0\.0\.1:47319/g) || []).length, 1);
});

test('default-src fallback adds only a local media exception and keeps mixed-content protection', () => {
  const csp = "default-src 'self'; connect-src 'none'; script-src 'nonce-preserve'; block-all-mixed-content";
  const out = api.tweakCsp(csp);
  assert.equal(out, csp + "; media-src 'self' http://127.0.0.1:47319");
  assert.equal(api.tweakCsp("media-src 'none'"), 'media-src http://127.0.0.1:47319');
  assert.equal(api.tweakCsp("script-src 'nonce-preserve'"), "script-src 'nonce-preserve'");
});

test('adjustHeaders returns an untouched response for disabled/subFrame/other host/no CSP/cancel', () => {
  const base = response();
  assert.equal(api.adjustHeaders(DETAILS, base, false), base);
  assert.equal(api.adjustHeaders({ ...DETAILS, resourceType: 'subFrame' }, base, true), base);
  assert.equal(api.adjustHeaders({ ...DETAILS, url: 'https://claude.ai.evil.com/' }, base, true), base);
  assert.equal(api.adjustHeaders({ ...DETAILS, url: 'https://example.com/' }, base, true), base);
  assert.equal(api.adjustHeaders(DETAILS, { cancel: true }, true).cancel, true);
  const noCsp = { responseHeaders: { 'Content-Type': ['text/html'] } };
  assert.equal(api.adjustHeaders(DETAILS, noCsp, true), noCsp);
});

test('adjustHeaders edits a lowercase header key and all CSP array values', () => {
  const resp = {
    responseHeaders: {
      'content-security-policy': [CSP, CSP.replace('media-src', 'media-src')],
      'Content-Type': ['text/html; charset=utf-8']
    }
  };
  const out = api.adjustHeaders(DETAILS, resp, true);
  const values = out.responseHeaders['content-security-policy'];
  assert.equal(values.length, 2);
  for (const value of values) {
    assert.match(value, /http:\/\/127\.0\.0\.1:47319/);
    assert.doesNotMatch(value, /upgrade-insecure-requests/);
    assert.match(value, /'nonce-TestNonce123'/);
  }
  assert.equal(out.responseHeaders['Content-Type'][0], 'text/html; charset=utf-8');
});

test('chained onHeadersReceived callback sees the adjusted response when enabled', () => {
  const home = tempHome({ enabled: true });
  assert.ok(fs.existsSync(path.join(home, 'mode.json')));
  const electron = fakeElectron();
  install(electron);
  let seen;
  const original = (details, callback) => callback(response());
  electron.session.defaultSession.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, original);
  const registered = electron.session.defaultSession.webRequest.registered.pop();
  registered.handler(DETAILS, (value) => { seen = value; });
  const csp = seen.responseHeaders['Content-Security-Policy'][0];
  assert.match(csp, /http:\/\/127\.0\.0\.1:47319/);
  assert.doesNotMatch(csp, /upgrade-insecure-requests/);
  assert.equal(seen.statusLine, 'HTTP/1.1 200');
});

test('official callback({}) falls back to the original CSP of a themeable main frame', () => {
  tempHome({ enabled: true });
  const electron = fakeElectron();
  install(electron);
  const webRequest = electron.session.defaultSession.webRequest;
  webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => callback({}));
  const { handler } = webRequest.registered.pop();
  const original = response().responseHeaders;
  let seen;
  handler({ ...DETAILS, responseHeaders: original }, (value) => { seen = value; });
  assert.match(seen.responseHeaders['Content-Security-Policy'][0], /media-src 'self' blob: http:\/\/127\.0\.0\.1:47319/);
  assert.equal(seen.responseHeaders['Content-Type'], original['Content-Type']);
  assert.equal(original['Content-Security-Policy'][0], CSP);
  for (const page of ['login', 'oauth/callback', 'settings/billing', 'checkout']) {
    handler({ ...DETAILS, url: 'https://claude.ai/' + page, responseHeaders: original },
      (value) => { assert.equal(Object.keys(value).length, 0); });
  }
});

test('chained callback passes the very same object through when disabled', () => {
  tempHome({ enabled: false });
  const electron = fakeElectron();
  install(electron);
  const base = response();
  let seen;
  const original = (details, callback) => callback(base);
  electron.session.defaultSession.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, original);
  const registered = electron.session.defaultSession.webRequest.registered.pop();
  registered.handler(DETAILS, (value) => { seen = value; });
  assert.equal(seen, base);
});

test('chained callback leaves non-claude.ai main frames untouched', () => {
  tempHome({ enabled: true });
  const electron = fakeElectron();
  install(electron);
  const base = response();
  let seen;
  const original = (details, callback) => callback(base);
  electron.session.defaultSession.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, original);
  const registered = electron.session.defaultSession.webRequest.registered.pop();
  registered.handler({ resourceType: 'mainFrame', url: 'https://example.com/' }, (value) => { seen = value; });
  assert.equal(seen, base);
});

test('page URL allowlist blocks auth/billing/checkout/upgrade and lookalike hosts', () => {
  for (const url of [
    'https://claude.ai/', 'https://claude.ai/epitaxy', 'https://claude.ai/code',
    'https://claude.ai/new', 'https://claude.ai/settings', 'https://claude.ai/project/abc'
  ]) assert.equal(api.allowedPageUrl(url), true, url);
  for (const url of [
    'https://claude.ai/login', 'https://claude.ai/login/foo', 'https://claude.ai/oauth',
    'https://claude.ai/oauth/callback', 'https://claude.ai/signup',
    'https://claude.ai/settings/billing', 'https://claude.ai/settings/billing/plans',
    'https://claude.ai/checkout', 'https://claude.ai/upgrade',
    'http://claude.ai/', 'https://www.claude.ai/', 'https://claude.ai.evil.com/',
    'https://evil.com/https://claude.ai/', 'not a url'
  ]) assert.equal(api.allowedPageUrl(url), false, url);
  assert.equal(api.allowedPageUrl('https://claude.ai/login-ish'), true);
});

test('mode.json defaults to enabled and only strict false disables', () => {
  const cases = [
    ['missing', undefined, true],
    ['empty object', {}, true],
    ['enabled false', { enabled: false }, false],
    ['enabled true', { enabled: true }, true],
    ['enabled zero', { enabled: 0 }, true],
    ['enabled string false', { enabled: 'false' }, true],
    ['null', 'null', true],
    ['malformed', '{oops', true]
  ];
  for (const [label, value, expected] of cases) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p3r-mode-'));
    process.env.P3R_CLAUDE_HOME = dir;
    if (value !== undefined) writeMode(dir, value);
    assert.equal(api.modeEnabled(), expected, label);
  }
});

test('source never mentions request-header interception', () => {
  const src = fs.readFileSync(new URL('../src/p3r-main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /onBeforeSendHeaders/);
  assert.doesNotMatch(src, /onBeforeRequest/);
  assert.doesNotMatch(src, /session\.cookies/);
});

function assetHome() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p3r-spa-'));
  process.env.P3R_CLAUDE_HOME = dir;
  fs.mkdirSync(path.join(dir, 'web'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'web', 'p3r-web.css'), 'html:not(.p3r-original) body{color:red}', 'utf8');
  fs.writeFileSync(path.join(dir, 'web', 'p3r-web.js'), 'window.__p3rTest=true;', 'utf8');
  fs.writeFileSync(path.join(dir, 'web', 'p3r.css'), 'html body{color:blue}', 'utf8');
  fs.writeFileSync(path.join(dir, 'web', 'p3r.js'), 'window.__p3rLocal=true;', 'utf8');
  writeMode(dir, { enabled: true });
  return dir;
}

test('3P cold-launch and SPA routes select bundled assets while auxiliary pages stay untouched', () => {
  for (const page of ['', '/', '/index.html', '/new?coldLaunch=1', '/epitaxy?coldLaunch=1', '/code/session', '/chat/abc']) {
    assert.equal(api.assetStem('app://localhost' + page), 'p3r', page);
  }
  for (const url of ['app://localhost/login', 'app://localhost/logout', 'app://localhost/setup-desktop-3p',
    'app://localhost/gateway-admin-3p', 'app://localhost/settings/billing', 'app://localhost/client-shell-v1.html',
    'app://localhost/assets/app.js', 'app://localhost/api/session', 'app://localhost:8080/new', 'app://other/new']) {
    assert.equal(api.assetStem(url), null, url);
  }
  assert.equal(api.assetStem('https://claude.ai/epitaxy'), 'p3r-web');
});

test('3P selects the local asset pair, reloads it and never injects on a vanilla document', async () => {
  const contents = wireContents('webContentsView', 'app://localhost/new?coldLaunch=1');
  const home = process.env.P3R_CLAUDE_HOME;
  contents.emit('did-finish-load');
  await tick();
  assert.equal(contents.lastCss, 'html body{color:blue}');
  assert.equal(contents.jsCalls[0].code, 'window.__p3rLocal=true;');
  contents.url = 'app://localhost/epitaxy/session';
  contents.emit('did-navigate-in-page', {}, contents.url, true);
  assert.equal(contents.insertCalls, 1);
  contents.emit('did-start-navigation', {}, contents.url, false, true);
  fs.writeFileSync(path.join(home, 'web', 'p3r.js'), 'window.__p3rLocal="updated";');
  contents.emit('did-finish-load');
  assert.equal(contents.jsCalls[1].code, 'window.__p3rLocal="updated";');
  await tick();
  contents.emit('did-start-navigation', {}, contents.url, false, true);
  writeMode(home, { enabled: false });
  contents.emit('did-finish-load');
  contents.url = 'app://localhost/login';
  contents.emit('did-navigate-in-page', {}, contents.url, true);
  assert.equal(contents.insertCalls, 2);
  assert.equal(contents.jsCalls.length, 2);
  assert.deepEqual(contents.inserted, []);
});

test('mode changes on an open 3P view clean up and restore without reloading', async () => {
  const home = assetHome();
  const electron = fakeElectron();
  const contents = new FakeContents('webContentsView', 'app://localhost/epitaxy');
  electron.webContents.getAllWebContents = () => [contents];
  const waitFor = async (predicate) => {
    const deadline = Date.now() + 2500;
    while (!predicate() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
    assert.ok(predicate());
  };
  try {
    install(electron);
    await tick();
    writeMode(home, { enabled: false });
    await waitFor(() => contents.removed.length === 1);
    assert.match(contents.jsCalls[1].code, /__ag_p3r_wp_cleanup/);
    assert.equal(contents.insertCalls, 1);
    writeMode(home, { enabled: true });
    await waitFor(() => contents.insertCalls === 2);
    assert.equal(contents.jsCalls[2].code, 'window.__p3rLocal=true;');
  } finally {
    electron.app.emit('before-quit');
  }
});

function wireContents(type, url, mutate) {
  assetHome();
  const electron = fakeElectron();
  install(electron);
  const contents = new FakeContents(type, url);
  if (mutate) mutate(contents);
  electron.app.emit('web-contents-created', {}, contents);
  return contents;
}

test('footerName changes the 3P name and hides the suffix until cleared or deleted', async () => {
  const home = assetHome();
  const name = '本地别名 <b>literal</b> "quoted"';
  writeMode(home, '\uFEFF' + JSON.stringify({ enabled: false, footerName: '  ' + name + '  ' }));
  const electron = fakeElectron();
  const local = new FakeContents('webContentsView', 'app://localhost/new');
  const online = new FakeContents('webContentsView', 'https://claude.ai/epitaxy');
  const login = new FakeContents('webContentsView', 'app://localhost/login');
  electron.webContents.getAllWebContents = () => [local, online, login];
  try {
    install(electron);
    assert.equal(api.modeSettings().footerName, name);
    assert.equal(local.insertCalls, 0);
    assert.equal(local.jsCalls.length, 1);
    assert.deepEqual(online.jsCalls, []);
    assert.deepEqual(login.jsCalls, []);
    local.emit('did-finish-load');
    assert.equal(local.jsCalls.length, 1);

    const parts = [{ data: 'default' }, { data: '-name' }];
    const attrs = new Map();
    function makeSuffix(textContent, display = '', priority = '') {
      return {
        textContent,
        style: {
          getPropertyValue() { return display; },
          getPropertyPriority() { return priority; },
          setProperty(property, value, importance) {
            assert.equal(property, 'display');
            display = value;
            priority = importance;
          },
          removeProperty(property) {
            assert.equal(property, 'display');
            display = '';
            priority = '';
          }
        }
      };
    }
    const separator = makeSuffix('·', 'inline-flex', 'important');
    const originalLabel = makeSuffix('网关');
    let label = originalLabel;
    const footer = {
      querySelector(selector) {
        if (selector === '.df-footer-name') return {};
        return null;
      },
      querySelectorAll(selector) {
        assert.equal(selector, '.df-footer-suffix-text');
        return [separator, label];
      },
      setAttribute(key, value) { attrs.set(key, value); },
      getAttribute(key) { return attrs.get(key); },
      removeAttribute(key) { attrs.delete(key); }
    };
    let onMutation;
    const window = {};
    window.top = window;
    const renderer = vm.createContext({
      window, location: { protocol: 'app:', host: 'localhost' },
      NodeFilter: { SHOW_TEXT: 4 },
      MutationObserver: class {
        constructor(sync) { onMutation = sync; }
        observe() {}
        disconnect() { onMutation = null; }
      },
      document: {
        documentElement: {},
        querySelector: (selector) => selector === '.dframe-sidebar .df-footer-suffix' ? footer : null,
        createTreeWalker() { let i = 0; return { nextNode: () => parts[i++] }; }
      }
    });
    vm.runInContext(local.jsCalls[0].code, renderer);
    assert.deepEqual(parts.map(n => n.data), [name, '']);
    assert.equal(attrs.get('data-p3r-footer-name'), name);
    function assertSuffixHidden() {
      for (const suffix of [separator, label]) {
        assert.equal(suffix.style.getPropertyValue('display'), 'none');
        assert.equal(suffix.style.getPropertyPriority('display'), 'important');
      }
      assert.deepEqual([separator.textContent, label.textContent], ['·', '网关']);
    }
    assertSuffixHidden();
    parts[0].data = 'new-native';
    label = makeSuffix('网关');
    onMutation();
    assert.equal(parts[0].data, name);
    assert.equal(originalLabel.style.getPropertyValue('display'), '');
    assertSuffixHidden();

    async function updateFooter(settings) {
      const index = local.jsCalls.length;
      writeMode(home, settings);
      const deadline = Date.now() + 2500;
      while (local.jsCalls.length === index && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      assert.equal(local.jsCalls.length, index + 1);
      vm.runInContext(local.jsCalls[index].code, renderer);
    }

    for (const settings of [{ enabled: false, footerName: '   ' }, { enabled: false }]) {
      await updateFooter(settings);
      assert.deepEqual(parts.map(n => n.data), ['new-native', '-name']);
      assert.equal(attrs.has('data-p3r-footer-name'), false);
      assert.equal(separator.style.getPropertyValue('display'), 'inline-flex');
      assert.equal(separator.style.getPropertyPriority('display'), 'important');
      assert.equal(label.style.getPropertyValue('display'), '');
      assert.deepEqual([separator.textContent, label.textContent], ['·', '网关']);
      assert.equal(onMutation, null);
      if ('footerName' in settings) {
        await updateFooter({ enabled: false, footerName: name });
        assert.deepEqual(parts.map(n => n.data), [name, '']);
        assertSuffixHidden();
      }
    }
    assert.equal(local.insertCalls, 0);
  } finally {
    electron.app.emit('before-quit');
  }
});

test('wires BrowserWindow, WebContentsView and BrowserView, skips other content types', async () => {
  for (const type of ['window', 'webContentsView', 'browserView']) {
    const contents = wireContents(type, 'https://claude.ai/epitaxy');
    contents.url = 'https://claude.ai/chat/1';
    contents.emit('did-navigate-in-page', {}, contents.url, true);
    await tick();
    assert.equal(contents.insertCalls, 1, `${type} should be wired`);
  }
  for (const type of ['backgroundPage', 'devtools', 'offscreen']) {
    const contents = wireContents(type, 'https://claude.ai/epitaxy');
    contents.url = 'https://claude.ai/chat/1';
    contents.emit('did-navigate-in-page', {}, contents.url, true);
    await tick();
    assert.equal(contents.insertCalls, 0, `${type} should be ignored`);
  }
});

test('popups and hosted guest contents stay unwired', async () => {
  const cases = [
    ['opener', (c) => { c.opener = {}; }],
    ['hostWebContents', (c) => { c.hostWebContents = {}; }]
  ];
  for (const [label, mutate] of cases) {
    const contents = wireContents('window', 'https://claude.ai/epitaxy', mutate);
    contents.emit('did-finish-load');
    await tick();
    assert.equal(contents.insertCalls, 0, label);
  }
});

test('same-document SPA switch keeps CSS/JS and never restarts the wallpaper', async () => {
  const contents = wireContents('window', 'https://claude.ai/epitaxy');
  contents.emit('did-finish-load');
  await tick();
  assert.equal(contents.insertCalls, 1);
  const jsRuns = contents.jsCalls.length;
  contents.url = 'https://claude.ai/chat/abc';
  contents.emit('did-navigate-in-page', {}, contents.url, true);
  await tick();
  assert.equal(contents.insertCalls, 1, 'no second insertCSS');
  assert.equal(contents.jsCalls.length, jsRuns, 'no second executeJavaScript');
  assert.deepEqual(contents.removed, [], 'nothing removed');
});

test('SPA navigation into a blocked route drops CSS and stops the wallpaper', async () => {
  const contents = wireContents('window', 'https://claude.ai/epitaxy');
  contents.emit('did-finish-load');
  await tick();
  contents.url = 'https://claude.ai/settings/billing';
  contents.emit('did-navigate-in-page', {}, contents.url, true);
  await tick();
  assert.deepEqual(contents.removed, ['css-1']);
  assert.ok(contents.jsCalls.some((run) => run.code.includes('window.__ag_p3r_wp_cleanup')));

  contents.url = 'https://claude.ai/settings';
  contents.emit('did-navigate-in-page', {}, contents.url, true);
  await tick();
  assert.equal(contents.insertCalls, 2, 'theme comes back after leaving the blocked route');
});

test('full navigation drops CSS once and re-injects after did-finish-load', async () => {
  const contents = wireContents('window', 'https://claude.ai/epitaxy');
  contents.emit('did-finish-load');
  await tick();
  contents.emit('did-start-navigation', {}, contents.url, true, true);
  assert.deepEqual(contents.removed, [], 'in-place start does not drop');
  contents.emit('did-start-navigation', {}, contents.url, false, true);
  assert.deepEqual(contents.removed, ['css-1']);
  contents.emit('did-finish-load');
  await tick();
  assert.equal(contents.insertCalls, 2);
  contents.emit('did-finish-load');
  await tick();
  assert.equal(contents.insertCalls, 2, 'duplicate finish stays idempotent');
});

test('subframe in-page navigation is ignored', async () => {
  const contents = wireContents('window', 'https://claude.ai/epitaxy');
  contents.emit('did-finish-load');
  await tick();
  contents.emit('did-navigate-in-page', {}, 'https://claude.ai/upgrade', false);
  await tick();
  assert.deepEqual(contents.removed, []);
  assert.equal(contents.insertCalls, 1);
});
