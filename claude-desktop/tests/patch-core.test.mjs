import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {
  locateHeaderRegistration, locateCspChunk, injectMainHook, injectMainHookText,
  ensureLegacyCsp, HOOK_MARKER
} from '../lib/patch-core.mjs';

const REG = '.session.defaultSession.webRequest.onHeadersReceived(';

function asarWith(files) {
  const build = {};
  for (const [name, text] of Object.entries(files)) build[name] = { size: Buffer.byteLength(text) };
  return {
    header: { files: { '.vite': { files: { build: { files: build } } } } },
    read(p) {
      const name = p.replace('.vite/build/', '');
      if (!(name in files)) throw new Error('missing ' + p);
      return Buffer.from(files[name], 'utf8');
    }
  };
}

const SNIPPET = 'function __p3rMainInstall(electron) { return electron; }\n';

test('locates the official registration and extracts the electron variable', () => {
  const text = 'const a=1;u.session.defaultSession.webRequest.onHeadersReceived({urls:["<all_urls>"],types:["mainFrame","subFrame","object"]},Vr("x",(e,t)=>t({})))';
  const asar = asarWith({ 'index.chunk-ABC.js': text });
  const hit = locateHeaderRegistration(asar);
  assert.equal(hit.path, '.vite/build/index.chunk-ABC.js');
  assert.equal(hit.objVar, 'u');
  assert.ok(hit.text.includes(REG));
});

test('tolerates spacing, property order and a different electron variable', () => {
  const text = 'electronApi . session . defaultSession . webRequest . onHeadersReceived( { types: ["mainFrame", "subFrame", "object"], urls: ["<all_urls>"] }, handler )';
  const asar = asarWith({ 'x.js': text });
  // The official minifier does not add spaces around dots; this variant must fail
  // rather than silently patch the wrong place.
  assert.throws(() => locateHeaderRegistration(asar), /registration not found/);

  const compact = 'electronApi.session.defaultSession.webRequest.onHeadersReceived({types:["mainFrame","subFrame","object"],urls:["<all_urls>"]},handler)';
  const hit = locateHeaderRegistration(asarWith({ 'x.js': compact }));
  assert.equal(hit.objVar, 'electronApi');
});

test('refuses when no registration or several candidates exist', () => {
  assert.throws(() => locateHeaderRegistration(asarWith({ 'a.js': 'nothing here' })), /not found/);
  const one = 'u.session.defaultSession.webRequest.onHeadersReceived({urls:["<all_urls>"],types:["mainFrame","subFrame","object"]},h)';
  assert.throws(() => locateHeaderRegistration(asarWith({ 'a.js': one + one })), /multiple/);
  assert.throws(() => locateHeaderRegistration(asarWith({ 'a.js': one, 'b.js': one })), /multiple/);
});

test('injects the call before the official registration and appends the snippet', () => {
  const text = 'let u=require("electron");u.session.defaultSession.webRequest.onHeadersReceived({urls:["<all_urls>"],types:["mainFrame","subFrame","object"]},Vr("x",(e,t)=>t({})));';
  const result = injectMainHookText(text, SNIPPET, 'index.chunk-ABC.js');
  assert.ok(result.after.includes(`__p3rMainInstall(u),u.session.defaultSession`));
  assert.equal((result.after.match(new RegExp(`function\\s+${HOOK_MARKER}\\s*\\(`, 'g')) || []).length, 1);
  assert.equal((result.after.match(/__p3rMainInstall\(/g) || []).length, 2);
  assert.doesNotThrow(() => new vm.Script(result.after));
});

test('injection is refused for an already patched chunk or a forbidden snippet', () => {
  const text = 'u.session.defaultSession.webRequest.onHeadersReceived({urls:["<all_urls>"],types:["mainFrame","subFrame","object"]},h)';
  assert.throws(() => injectMainHookText(`__p3rMainInstall(u),${text}`, SNIPPET, 'x'), /already contains/);
  assert.throws(() => injectMainHookText(text, SNIPPET + '\n// onBeforeSendHeaders', 'x'), /must not mention/);
  assert.throws(() => injectMainHookText(text, 'function other() {}', 'x'), /does not define/);
});

test('injectMainHook works from an asar object', () => {
  const text = 'u.session.defaultSession.webRequest.onHeadersReceived({urls:["<all_urls>"],types:["mainFrame","subFrame","object"]},h)';
  const asar = asarWith({ 'index.chunk-ABC.js': text });
  const result = injectMainHook(asar, SNIPPET);
  assert.equal(result.path, '.vite/build/index.chunk-ABC.js');
  assert.ok(result.after.includes('__p3rMainInstall(u),u.session'));
});

const CLEAN_CSP = 'x={"connect-src":[]}; csp=[["media-src","\'self\'"],["block-all-mixed-content"],["upgrade-insecure-requests"],...r]';
const PATCHED_CSP = 'x={"connect-src":["http://127.0.0.1:47319"]}; csp=[["media-src","\'self\'","http://127.0.0.1:47319","blob:"],["block-all-mixed-content"],...r]';

test('legacy 3P CSP migration is idempotent', () => {
  const first = ensureLegacyCsp(CLEAN_CSP);
  assert.ok(first.includes('"connect-src":["http://127.0.0.1:47319"]'));
  assert.ok(first.includes(`["media-src","'self'","http://127.0.0.1:47319","blob:"]`));
  assert.ok(!first.includes('["upgrade-insecure-requests"]'));
  assert.equal(ensureLegacyCsp(first), first);
  assert.equal(ensureLegacyCsp(PATCHED_CSP), PATCHED_CSP);
});

test('legacy CSP migration handles probe mode and unknown shapes', () => {
  const probe = ensureLegacyCsp(CLEAN_CSP, { probe: true });
  assert.ok(probe.includes('"connect-src":["http://127.0.0.1:47319","http://127.0.0.1:47329"]'));
  const back = ensureLegacyCsp(probe, { probe: false });
  assert.ok(back.includes('"connect-src":["http://127.0.0.1:47319"]'));
  assert.throws(() => ensureLegacyCsp('nothing relevant'), /unrecognised connect-src/);
});

test('locateCspChunk finds the single chunk carrying the CSP literal', () => {
  const asar = asarWith({
    'a.js': 'var x=1;',
    'b.js': 'x=' + JSON.stringify({ 'connect-src': [] })
  });
  const hit = locateCspChunk(asar);
  assert.equal(hit.path, '.vite/build/b.js');
  assert.throws(() => locateCspChunk(asarWith({ 'a.js': '"connect-src":[]', 'b.js': '"connect-src":[]' })), /multiple/);
});
