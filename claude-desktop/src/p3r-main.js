/* ==========================================================================
   P3R // RELOAD - Claude Desktop main-process visual hook
   --------------------------------------------------------------------------
   This file is injected verbatim into the official .vite/build/index.chunk-*.js
   by patch.mjs. It MUST NOT:
     - register a second session.webRequest.onHeadersReceived listener
     - install request-header hooks, or touch request bodies / cookies / OAuth / IPC
     - read or write anything outside %LOCALAPPDATA%\P3R\claude-desktop\
   It only:
     1. chain-wraps the official onHeadersReceived callback (before callback)
     2. for an enabled P3R main frame on https://claude.ai, appends
        http://127.0.0.1:47319 to media-src (or derives media-src from
        default-src) and drops
        upgrade-insecure-requests, leaving every other directive byte-identical
   3. hot-loads the asset pair for the current top-level Claude renderer
        (online claude.ai or bundled app://localhost) according to mode.json;
        optionally replaces the visible 3P footer name independently of the skin
   The snippet is appended to the chunk, so only function declarations and a
   single property assignment live at top level (no top-level let/const: they
   would be in TDZ when the injected call runs before the appended lines).
   ========================================================================== */

function __p3rMainHome() {
  var path = require('node:path');
  if (process.env.P3R_CLAUDE_HOME) return process.env.P3R_CLAUDE_HOME;
  var local = process.env.LOCALAPPDATA;
  if (!local) {
    try { local = path.join(require('node:os').homedir(), 'AppData', 'Local'); }
    catch (_) { local = process.cwd(); }
  }
  return path.join(local, 'P3R', 'claude-desktop');
}

function __p3rModeSettings() {
  var fs = require('node:fs');
  var path = require('node:path');
  var cache = __p3rModeSettings.__cache || (__p3rModeSettings.__cache = { key: null, settings: null });
  var file = path.join(__p3rMainHome(), 'mode.json');
  var key = '';
  try {
    var st = fs.statSync(file);
    key = file + '|' + st.mtimeMs + ':' + st.ctimeMs + ':' + st.size;
  } catch (_) {
    /* Missing mode.json -> default on (a safe, visible default). */
    cache.key = null;
    cache.settings = null;
    return { enabled: true, footerName: '' };
  }
  if (cache.key === key) return cache.settings;
  var settings = { enabled: true, footerName: '' };
  try {
    var parsed = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    if (parsed && typeof parsed === 'object') {
      settings.enabled = parsed.enabled !== false;
      if (typeof parsed.footerName === 'string') settings.footerName = parsed.footerName.trim();
    }
  } catch (_) {
    /* Malformed JSON -> keep the theme on instead of killing the app. */
    enabled = true;
  }
  cache.key = key;
  cache.settings = settings;
  return settings;
}

function __p3rModeEnabled() {
  return __p3rModeSettings().enabled;
}

/* Serialized into the 3P renderer. Update name text nodes and hide the native
   suffix with a scoped style so React keeps its footer elements. */
function __p3rApplyFooterName(name) {
  if (window !== window.top || location.protocol !== 'app:' || location.host !== 'localhost') return;
  if (window.__p3rFooterCleanup) window.__p3rFooterCleanup();
  if (!name) return;
  const marker = 'data-p3r-footer-name';
  let footer = null;
  const suffixDisplays = new Map();
  let names = new Map();

  function restore(node, entry) {
    if (node.data === entry.replacement) node.data = entry.original;
  }

  function suffixIsHidden(suffix) {
    return suffix.style.getPropertyValue('display') === 'none' &&
      suffix.style.getPropertyPriority('display') === 'important';
  }

  function syncSuffixes(next) {
    for (const [suffix, { value, priority }] of suffixDisplays) {
      if (next.has(suffix)) continue;
      if (suffixIsHidden(suffix)) {
        if (value) suffix.style.setProperty('display', value, priority);
        else suffix.style.removeProperty('display');
      }
      suffixDisplays.delete(suffix);
    }
    for (const suffix of next) {
      if (suffixIsHidden(suffix)) continue;
      suffixDisplays.set(suffix, {
        value: suffix.style.getPropertyValue('display'),
        priority: suffix.style.getPropertyPriority('display')
      });
      suffix.style.setProperty('display', 'none', 'important');
    }
  }

  function sync() {
    const current = document.querySelector('.dframe-sidebar .df-footer-suffix');
    if (footer !== current && footer) footer.removeAttribute(marker);
    footer = current;
    const target = footer?.querySelector('.df-footer-name');
    // Claude renders the middle dot and the label as separate spans.
    syncSuffixes(new Set(target ? footer.querySelectorAll('.df-footer-suffix-text') : []));
    const next = new Map();
    if (target) {
      const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const old = names.get(node);
        const original = old && node.data === old.replacement ? old.original : node.data;
        if (!original.trim()) continue;
        const replacement = next.size ? '' : name;
        next.set(node, { original, replacement });
        if (node.data !== replacement) node.data = replacement;
      }
      if (footer.getAttribute(marker) !== name) footer.setAttribute(marker, name);
    } else if (footer) {
      footer.removeAttribute(marker);
    }
    for (const [node, entry] of names) {
      if (!next.has(node)) restore(node, entry);
    }
    names = next;
  }

  const observer = new MutationObserver(sync);
  observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true });
  window.__p3rFooterCleanup = () => {
    observer.disconnect();
    syncSuffixes(new Set());
    if (footer) footer.removeAttribute(marker);
    for (const [node, entry] of names) restore(node, entry);
    delete window.__p3rFooterCleanup;
  };
  sync();
}

function __p3rIsClaudeHost(urlString) {
  try {
    var u = new URL(String(urlString || ''));
    return u.protocol === 'https:' && u.hostname === 'claude.ai' && (u.port === '' || u.port === '443');
  } catch (_) {
    return false;
  }
}

function __p3rAllowedPageUrl(urlString) {
  try {
    var u = new URL(String(urlString || ''));
    if (u.protocol !== 'https:' || u.hostname !== 'claude.ai' || (u.port && u.port !== '443')) return false;
    var path = u.pathname.toLowerCase();
    var blocked = ['/login', '/oauth', '/signup', '/settings/billing', '/checkout', '/upgrade'];
    for (var i = 0; i < blocked.length; i++) {
      var b = blocked[i];
      if (path === b || path.indexOf(b + '/') === 0) return false;
    }
    return true;
  } catch (_) {
    return false;
  }
}

function __p3rAssetStem(urlString) {
  if (__p3rAllowedPageUrl(urlString)) return 'p3r-web';
  try {
    var u = new URL(String(urlString || ''));
    if (u.protocol !== 'app:' || u.host !== 'localhost' || u.username || u.password) return null;
    /* The packaged main view uses /new or /epitaxy on cold launch and
       app://localhost on recovery. Keep the SPA's main-view routes themed. */
    var page = decodeURIComponent(u.pathname);
    if (page === '' || page === '/' || page === '/index.html') return 'p3r';
    if (/^\/settings\/billing(?:\/|$)/i.test(page)) return null;
    if (/^\/(?:new|epitaxy|code|chat|recents|project|projects|task|settings)(?:\/|$)/.test(page)) return 'p3r';
  } catch (_) {}
  return null;
}

function __p3rTweakCsp(csp) {
  if (typeof csp !== 'string' || csp === '') return csp;
  var parts = csp.split(';');
  var out = [];
  var changed = false;
  var hasMedia = false;
  var defaultSources = null;
  for (var i = 0; i < parts.length; i++) {
    var raw = parts[i];
    var directive = raw.trim();
    if (!directive) { out.push(raw); continue; }
    var name = directive.split(/\s+/)[0].toLowerCase();
    if (name === 'upgrade-insecure-requests') { changed = true; continue; }
    if (name === 'default-src' && defaultSources === null) defaultSources = directive.split(/\s+/).slice(1);
    if (name === 'media-src') {
      hasMedia = true;
      var tokens = directive.split(/\s+/).slice(1);
      if (tokens.indexOf('http://127.0.0.1:47319') < 0) {
        out.push(raw.match(/^\s*/)[0] + 'media-src ' +
          tokens.filter(function (source) { return source.toLowerCase() !== "'none'"; })
            .concat('http://127.0.0.1:47319').join(' '));
        changed = true;
        continue;
      }
    }
    out.push(raw);
  }
  if (!hasMedia && defaultSources !== null) {
    out.push(' media-src ' + defaultSources.filter(function (source) { return source.toLowerCase() !== "'none'"; })
      .concat('http://127.0.0.1:47319').join(' '));
    changed = true;
  }
  if (!changed) return csp;
  var joined = out.join(';');
  joined = joined.replace(/;;+/g, ';').replace(/^\s*;/, '').replace(/;\s*$/, '');
  return joined;
}

function __p3rAdjustHeaders(details, response, enabled) {
  if (!enabled || !response || response.cancel) return response;
  if (!details || details.resourceType !== 'mainFrame' || !__p3rAllowedPageUrl(details.url)) return response;
  /* Electron's callback({}) retains the original response headers. */
  var headers = response.responseHeaders || details.responseHeaders;
  if (!headers || typeof headers !== 'object') return response;
  var key = null;
  for (var name in headers) {
    if (name.toLowerCase() === 'content-security-policy') { key = name; break; }
  }
  if (!key) return response;
  var raw = headers[key];
  var isArray = Array.isArray(raw);
  var list = isArray ? raw : [raw];
  var next = [];
  var changed = false;
  for (var i = 0; i < list.length; i++) {
    var tweaked = __p3rTweakCsp(list[i]);
    if (tweaked !== list[i]) changed = true;
    next.push(tweaked);
  }
  if (!changed) return response;
  var copied = {};
  for (var h in headers) copied[h] = headers[h];
  copied[key] = isArray ? next : next[0];
  var result = {};
  for (var field in response) result[field] = response[field];
  result.responseHeaders = copied;
  return result;
}

function __p3rMainInstall(electron) {
  if (!electron || !electron.app || !electron.session) return;
  var app = electron.app;
  if (app.__p3rMainInstalled) return;
  app.__p3rMainInstalled = true;

  function report(message) {
    try { console.log('[p3r] ' + message); } catch (_) {}
  }

  /* ---- 1. Chain onto the official onHeadersReceived callback ------------- */
  try {
    var session = electron.session.defaultSession;
    var webRequest = session && session.webRequest;
    var proto = webRequest && Object.getPrototypeOf(webRequest);
    var holder = proto && typeof proto.onHeadersReceived === 'function' ? proto : webRequest;
    if (holder && typeof holder.onHeadersReceived === 'function' && !holder.__p3rHeaderChain) {
      Object.defineProperty(holder, '__p3rHeaderChain', {
        value: true, enumerable: false, configurable: false, writable: false
      });
      var original = holder.onHeadersReceived;
      holder.onHeadersReceived = function (filter, handler) {
        if (typeof handler !== 'function') return original.call(this, filter, handler);
        return original.call(this, filter, function (details, callback) {
          return handler(details, function (response) {
            var next = response;
            try {
              if (details && details.resourceType === 'mainFrame' && __p3rIsClaudeHost(details.url)) {
                next = __p3rAdjustHeaders(details, response, __p3rModeEnabled());
              }
            } catch (_) {}
            return callback(next);
          });
        });
      };
    }
  } catch (err) {
    report('header chain unavailable: ' + (err && err.message ? err.message : err));
  }

  /* ---- 2. Hot-loaded CSS/JS injection ----------------------------------- */
  var fs = require('node:fs');
  var path = require('node:path');
  var home = __p3rMainHome();
  var webDir = path.join(home, 'web');
  var perContents = new WeakMap();
  var footerNames = new WeakMap();
  var wired = new WeakSet();

  function readText(file) {
    try {
      var text = fs.readFileSync(file, 'utf8');
      return text && text.trim() ? text : null;
    } catch (_) {
      return null;
    }
  }

  function dropCss(contents) {
    var state = perContents.get(contents);
    perContents.delete(contents);
    if (state && state.cssKey) {
      try {
        var p = contents.removeInsertedCSS(state.cssKey);
        if (p && typeof p.catch === 'function') p.catch(function () {});
      } catch (_) {}
    }
    return Boolean(state);
  }

  function inject(contents) {
    if (!wired.has(contents) || contents.isDestroyed()) return;
    var url;
    try { url = contents.getURL(); } catch (_) { return; }
    var settings = __p3rModeSettings();
    var pageStem = __p3rAssetStem(url);
    var footerName = pageStem === 'p3r' ? settings.footerName : '';
    if (footerName !== (footerNames.get(contents) || '')) {
      if (footerName) footerNames.set(contents, footerName);
      else footerNames.delete(contents);
      try {
        var footerTask = contents.executeJavaScript('(' + __p3rApplyFooterName.toString() + ')(' + JSON.stringify(footerName) + ');');
        if (footerTask && typeof footerTask.catch === 'function') footerTask.catch(function () {
          if ((footerNames.get(contents) || '') === footerName) footerNames.delete(contents);
          report('3P footer name update failed');
        });
      } catch (_) {
        footerNames.delete(contents);
        report('3P footer name update failed');
      }
    }
    var stem = settings.enabled ? pageStem : null;
    var current = perContents.get(contents);
    if (current && current.stem === stem) return;
    if (dropCss(contents)) runCleanup(contents);
    if (!stem) return;
    var css = readText(path.join(webDir, stem + '.css'));
    var js = readText(path.join(webDir, stem + '.js'));
    if (!css || !js) {
      report(stem + ' assets missing under ' + webDir);
      return;
    }
    var token = { stem: stem, cssKey: null };
    perContents.set(contents, token);
    try {
      var cssPromise = contents.insertCSS(css, { cssOrigin: 'author' });
      if (cssPromise && typeof cssPromise.then === 'function') {
        cssPromise.then(function (key) {
          if (perContents.get(contents) === token) token.cssKey = key;
          else { try { contents.removeInsertedCSS(key).catch(function () {}); } catch (_) {} }
        }).catch(function (err) { report('insertCSS failed: ' + (err && err.message ? err.message : err)); });
      }
    } catch (err) {
      report('insertCSS threw: ' + (err && err.message ? err.message : err));
    }
    try {
      var jsPromise = contents.executeJavaScript(js, true);
      if (jsPromise && typeof jsPromise.catch === 'function') {
        jsPromise.catch(function (err) { report('executeJavaScript failed: ' + (err && err.message ? err.message : err)); });
      }
    } catch (err) {
      report('executeJavaScript threw: ' + (err && err.message ? err.message : err));
    }
  }

  function runCleanup(contents) {
    try {
      var p = contents.executeJavaScript('window.__ag_p3r_wp_cleanup && window.__ag_p3r_wp_cleanup();', true);
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (_) {}
  }

  function wire(contents) {
    if (!contents || wired.has(contents)) return;
    try {
      var type = contents.getType();
      /* BrowserWindow is 'window'; newer Electron may host the UI in a view. */
      if (type !== 'window' && type !== 'webContentsView' && type !== 'browserView') return;
      if (contents.opener) return;
      if (contents.hostWebContents) return;
    } catch (_) {
      return;
    }
    wired.add(contents);
    contents.on('did-start-navigation', function (event, url, isInPlace, isMainFrame) {
      /* Full navigation / Ctrl+R: drop now, re-read from disk on did-finish-load. */
      if (!isMainFrame || isInPlace) return;
      dropCss(contents);
      footerNames.delete(contents);
    });
    contents.on('did-finish-load', function () { inject(contents); });
    contents.on('did-navigate-in-page', function (event, url, isMainFrame) {
      if (isMainFrame) inject(contents);
    });
    contents.on('destroyed', function () { perContents.delete(contents); wired.delete(contents); });
  }

  function refreshViews() {
    var views = electron.webContents && typeof electron.webContents.getAllWebContents === 'function'
      ? electron.webContents.getAllWebContents() : [];
    for (var i = 0; i < views.length; i++) {
      wire(views[i]);
      try {
        if (!views[i].isLoadingMainFrame || !views[i].isLoadingMainFrame()) inject(views[i]);
      } catch (_) {}
    }
  }

  try {
    app.on('web-contents-created', function (event, contents) { wire(contents); });
    /* The desktop shortcuts can target an already running single instance. */
    var modeFile = path.join(home, 'mode.json');
    var lastMode = __p3rModeSettings();
    function refreshMode() {
      var settings = __p3rModeSettings();
      if (settings.enabled === lastMode.enabled && settings.footerName === lastMode.footerName) return;
      lastMode = settings;
      refreshViews();
    }
    fs.watchFile(modeFile, { persistent: false, interval: 400 }, refreshMode);
    app.once('before-quit', function () { fs.unwatchFile(modeFile, refreshMode); });
    refreshViews();
  } catch (err) {
    report('webContents wiring failed: ' + (err && err.message ? err.message : err));
  }
}

/* Test hook: never used by the app, only read by tests/hook.test.mjs. */
try {
  __p3rMainInstall.__test = {
    home: __p3rMainHome,
    modeEnabled: __p3rModeEnabled,
    modeSettings: __p3rModeSettings,
    isClaudeHost: __p3rIsClaudeHost,
    allowedPageUrl: __p3rAllowedPageUrl,
    assetStem: __p3rAssetStem,
    tweakCsp: __p3rTweakCsp,
    adjustHeaders: __p3rAdjustHeaders
  };
} catch (_) {}
