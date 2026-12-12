// Content-signature helpers for app.asar patching.
// The official main chunk changes its hash on every release, so we never hard-
// code a filename: we scan .vite/build/*.js for the official
// onHeadersReceived({ urls:["<all_urls>"], types:["mainFrame","subFrame","object"] })
// registration and chain onto it.
import vm from 'node:vm';

export const HOOK_MARKER = '__p3rMainInstall';
const REG_SUFFIX = '.session.defaultSession.webRequest.onHeadersReceived(';
const LEGACY_CONNECT_PATCHED = '"connect-src":["http://127.0.0.1:47319"]';
const LEGACY_CONNECT_CLEAN = '"connect-src":[]';
const LEGACY_MEDIA_PATCHED = `["media-src","'self'","http://127.0.0.1:47319","blob:"]`;
const LEGACY_MEDIA_CLEAN = `["media-src","'self'"]`;
const LEGACY_UIR = '["upgrade-insecure-requests"]';

export function stripLegacyTheme(html) {
  const asset = String.raw`(?:\.?\/)?p3r\.`;
  return html
    .replace(/<!--\s*p3r-inject\s*-->/gi, '')
    .replace(/<link\b[^>]*>/gi, (tag) => {
      const href = themeAttribute(tag, 'href');
      return new RegExp(`^${asset}css(?:[?#].*)?$`, 'i').test(href) ? '' : tag;
    })
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, (tag) => {
      const src = themeAttribute(tag.slice(0, tag.indexOf('>')), 'src');
      return new RegExp(`^${asset}js(?:[?#].*)?$`, 'i').test(src) ? '' : tag;
    });
}

function themeAttribute(tag, name) {
  const attributes = /\s+([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  for (const [, key, doubleQuoted, singleQuoted, bare] of tag.matchAll(attributes)) {
    if (key.toLowerCase() === name) return doubleQuoted ?? singleQuoted ?? bare ?? '';
  }
  return '';
}

function count(text, needle) {
  let n = 0, at = 0;
  while ((at = text.indexOf(needle, at)) >= 0) { n++; at += needle.length; }
  return n;
}

export function listBuildJs(asar) {
  const build = asar?.header?.files?.['.vite']?.files?.build?.files;
  if (!build) throw new Error('app.asar has no .vite/build directory');
  return Object.keys(build).filter((name) => name.endsWith('.js') && !build[name].files);
}

// Returns { path, text, index, objVar } for the single matching registration.
export function locateHeaderRegistration(asar) {
  const hits = [];
  for (const name of listBuildJs(asar)) {
    let text;
    try { text = asar.read('.vite/build/' + name).toString('utf8'); } catch { continue; }
    const hit = locateInText(text, name);
    if (hit) hits.push({ ...hit, path: '.vite/build/' + name });
  }
  if (hits.length === 0) throw new Error('official onHeadersReceived registration not found (mainFrame/subFrame/object)');
  if (hits.length > 1) {
    throw new Error('multiple onHeadersReceived candidates, refusing to chain: ' +
      hits.map((h) => `${h.path}@${h.index}`).join(', '));
  }
  return hits[0];
}

function locateInText(text, name) {
  const hits = [];
  let at = 0;
  while ((at = text.indexOf(REG_SUFFIX, at)) >= 0) {
    const after = text.slice(at + REG_SUFFIX.length, at + REG_SUFFIX.length + 460);
    if (after.includes('"<all_urls>"') && after.includes('"mainFrame"') &&
        after.includes('"subFrame"') && after.includes('"object"')) {
      const before = text.slice(0, at);
      const m = /([A-Za-z_$][A-Za-z0-9_$]*)$/.exec(before);
      if (!m) throw new Error(`cannot resolve electron module variable before registration in ${name}`);
      if (/[A-Za-z0-9_$.]/.test(before.charAt(at - m[1].length - 1))) {
        throw new Error(`registration prefix is not a plain identifier in ${name}`);
      }
      hits.push({ text, index: at, objVar: m[1] });
    }
    at += REG_SUFFIX.length;
  }
  if (hits.length > 1) {
    throw new Error(`multiple onHeadersReceived candidates inside ${name}, refusing to chain`);
  }
  return hits[0] || null;
}

function assertSnippet(snippet) {
  if (!snippet.includes(`function ${HOOK_MARKER}(`)) {
    throw new Error(`hook snippet does not define function ${HOOK_MARKER}()`);
  }
  if (snippet.includes('onBeforeSendHeaders')) {
    throw new Error('hook snippet must not mention onBeforeSendHeaders');
  }
}

// Injects `__p3rMainInstall(<electron>),` immediately before the official call,
// then appends the hook snippet (function declarations are hoisted, so the call
// still resolves when it executes before the appended lines).
export function injectMainHook(asar, snippet) {
  assertSnippet(snippet);
  const hit = locateHeaderRegistration(asar);
  const result = injectMainHookText(hit.text, snippet, hit.path);
  return { path: hit.path, ...result };
}

export function injectMainHookText(text, snippet, label = 'chunk') {
  assertSnippet(snippet);
  const hit = locateInText(text, label);
  if (!hit) throw new Error(`official onHeadersReceived registration not found in ${label}`);
  if (text.includes(HOOK_MARKER)) {
    throw new Error('app.asar already contains the P3R main-process hook; rebuild from a clean backup');
  }
  const insertAt = hit.index - hit.objVar.length;
  const call = `${HOOK_MARKER}(${hit.objVar}),`;
  const code = text.slice(0, insertAt) + call + text.slice(insertAt);
  const out = code + '\n' + snippet.replace(/\s+$/, '') + '\n';
  if (count(out, `${HOOK_MARKER}(`) !== 2) throw new Error('hook marker is not unique after injection');
  if ((out.match(new RegExp(`function\\s+${HOOK_MARKER}\\s*\\(`, 'g')) || []).length !== 1) {
    throw new Error('hook definition is not unique after injection');
  }
  if (count(out, REG_SUFFIX) !== 1) throw new Error('registration count changed after injection');
  new vm.Script(out, { filename: label }); // syntax gate
  return { before: text, after: out, index: insertAt };
}

// Finds the single chunk that carries the app-level CSP literal.
export function locateCspChunk(asar) {
  const hits = [];
  for (const name of listBuildJs(asar)) {
    let text;
    try { text = asar.read('.vite/build/' + name).toString('utf8'); } catch { continue; }
    if (text.includes(LEGACY_CONNECT_CLEAN) || text.includes(LEGACY_CONNECT_PATCHED) ||
        text.includes('"connect-src":["http://127.0.0.1:47319","http://127.0.0.1:47329"]')) {
      hits.push({ path: '.vite/build/' + name, text });
    }
  }
  if (hits.length === 0) throw new Error('app-level CSP literal not found in app.asar');
  if (hits.length > 1) throw new Error('app-level CSP literal found in multiple chunks: ' + hits.map((h) => h.path).join(', '));
  return hits[0];
}

// The old 3P patch edited the app-level CSP so the local media server works.
// Keep that behaviour for 3P mode, but make it idempotent so a freshly updated
// (clean) install and an already-patched install both build to the same content.
export function ensureLegacyCsp(text, { probe = false } = {}) {
  let out = text;
  const connectPatched = count(out, LEGACY_CONNECT_PATCHED);
  const connectClean = count(out, LEGACY_CONNECT_CLEAN);
  if (connectPatched === 1 && connectClean === 0) {
    if (probe) {
      const withProbe = '"connect-src":["http://127.0.0.1:47319","http://127.0.0.1:47329"]';
      if (count(out, withProbe) === 0) out = out.replace(LEGACY_CONNECT_PATCHED, withProbe);
    }
  } else if (connectPatched === 0 && connectClean === 1) {
    const next = probe
      ? '"connect-src":["http://127.0.0.1:47319","http://127.0.0.1:47329"]'
      : LEGACY_CONNECT_PATCHED;
    out = out.replace(LEGACY_CONNECT_CLEAN, next);
  } else if (count(out, '"connect-src":["http://127.0.0.1:47319","http://127.0.0.1:47329"]') === 1) {
    if (!probe) out = out.replace('"connect-src":["http://127.0.0.1:47319","http://127.0.0.1:47329"]', LEGACY_CONNECT_PATCHED);
  } else {
    throw new Error('unrecognised connect-src shape in app.asar CSP');
  }

  const mediaPatched = count(out, LEGACY_MEDIA_PATCHED);
  const mediaClean = count(out, LEGACY_MEDIA_CLEAN);
  if (mediaPatched === 1 && mediaClean === 0) {
    // already patched
  } else if (mediaPatched === 0 && mediaClean === 1) {
    out = out.replace(LEGACY_MEDIA_CLEAN, LEGACY_MEDIA_PATCHED);
  } else {
    throw new Error('unrecognised media-src shape in app.asar CSP');
  }

  const uir = count(out, LEGACY_UIR);
  if (uir === 1) out = out.replace(`,${LEGACY_UIR}`, '');
  else if (uir !== 0) throw new Error('unrecognised upgrade-insecure-requests shape in app.asar CSP');
  return out;
}
