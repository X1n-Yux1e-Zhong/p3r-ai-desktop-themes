// Builds the official-online-shell edition of the theme:
//   src/p3r.css  -> src/p3r-web.css   (no gateway label, softer dark palette,
//                                      --desktop-titlebar-inset 44px fallback,
//                                      every rule scoped behind .p3r-original)
//   src/p3r.js   -> src/p3r-web.js    (same HUD, no gateway override,
//                                      one-click original-skin switch)
//
// Run once after changing src/p3r.css or src/p3r.js:
//   node tools/build-web-theme.mjs
//
// Keep online-only changes in this generator so src/p3r-web.* is reproducible.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scopeCss, assertScoped } from '../lib/css-scope.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const srcDir = path.join(root, 'src');
const read = (name) => fs.readFileSync(path.join(srcDir, name), 'utf8');

function once(text, from, to, label) {
  const at = text.indexOf(from);
  if (at < 0) throw new Error(`[${label}] anchor not found`);
  if (text.indexOf(from, at + 1) >= 0) throw new Error(`[${label}] anchor appears more than once`);
  return text.slice(0, at) + to + text.slice(at + from.length);
}

function replaceOnce(text, from, to, label) {
  const out = once(text, from, to, label);
  if (out === text) throw new Error(`[${label}] replacement made no change`);
  return out;
}

function removeRule(css, selector) {
  let from = 0;
  while (true) {
    const at = css.indexOf(selector, from);
    if (at < 0) throw new Error(`[css] rule not found: ${selector}`);
    const before = css.slice(Math.max(0, at - 2), at);
    if (!/(^|\n|\})\s*$/.test(before)) { from = at + selector.length; continue; }
    let j = at + selector.length;
    while (/\s/.test(css[j])) j++;
    if (css[j] !== '{') { from = at + selector.length; continue; }
    let k = j + 1, depth = 1, quote = null;
    while (k < css.length && depth > 0) {
      const c = css[k];
      if (quote) {
        if (c === '\\') { k += 2; continue; }
        if (c === quote) quote = null;
        k++; continue;
      }
      if (c === '"' || c === "'") { quote = c; k++; continue; }
      if (c === '{') depth++;
      else if (c === '}') depth--;
      k++;
    }
    return (css.slice(0, at) + css.slice(k)).replace(/\n{3,}/g, '\n\n');
  }
}

function replaceInRootBlock(css, from, to, label) {
  const start = css.indexOf('html.cds-root {');
  if (start < 0) throw new Error('[css] root block not found');
  let k = start + 'html.cds-root {'.length, depth = 1;
  while (k < css.length && depth > 0) {
    if (css[k] === '{') depth++;
    else if (css[k] === '}') depth--;
    k++;
  }
  const block = css.slice(start, k);
  if ((block.split(from).length - 1) !== 1) throw new Error(`[css] ${label} anchor count != 1`);
  return css.slice(0, start) + block.split(from).join(to) + css.slice(k);
}

// ---------------------------------------------------------------- CSS ----
let css = read('p3r.css');

css = removeRule(css, 'html.cds-root.p3r-ready .dframe-sidebar .df-footer-suffix');
css = removeRule(css, 'html.cds-root.p3r-ready .dframe-sidebar .df-footer-suffix :is(.df-footer-name, .df-footer-suffix-text)');
css = removeRule(css, 'html.cds-root.p3r-ready .dframe-sidebar .df-footer-suffix::after');
css = removeRule(css, 'html.cds-root.p3r-ready .dframe-sidebar .df-footer-suffix[data-p3r-gateway-name]::after');
css = removeRule(css, 'html.cds-root.p3r-ready .dframe-sidebar .df-footer-suffix[data-p3r-footer-name]::after');
css = removeRule(css, '.ag-p3r-gateway-name');
css = removeRule(css, '.ag-p3r-gateway-name:focus-visible');
css = removeRule(css, '.ag-p3r-gateway-name::placeholder');

css = replaceOnce(css, 'left: 0; top: 36px;', 'left: 0; top: var(--desktop-titlebar-inset, 44px);', 'watermark top');
css = replaceOnce(css, 'width: 100vw; height: calc(100vh - 36px);', 'width: 100vw; height: calc(100vh - var(--desktop-titlebar-inset, 44px));', 'watermark height');

// Softer, eye-friendly dark defaults. Only the initial root tokens change;
// accent rules and light mode stay untouched (fine-tuning belongs to the next pass).
for (const [from, to, label] of [
  ['--p3r-ink:          #070c1c;', '--p3r-ink:          #0a1220;', 'ink'],
  ['--p3r-cobalt:       #0628d8;', '--p3r-cobalt:       #173a86;', 'cobalt'],
  ['--p3r-cobalt-hi:    #0d4dff;', '--p3r-cobalt-hi:    #2f62c9;', 'cobalt-hi'],
  ['--p3r-cyan:         #3cf2ff;', '--p3r-cyan:         #6fd9e8;', 'cyan'],
  ['--p3r-cyan-soft:    #8df5ff;', '--p3r-cyan-soft:    #a9eaf3;', 'cyan-soft'],
  ['--p3r-selection-bg: rgba(60,242,255,0.88);', '--p3r-selection-bg: rgba(111,217,232,0.72);', 'selection'],
  ['--cds-surface-0:  #040D22 !important;', '--cds-surface-0:  #0a1220 !important;', 'surface-0'],
  ['--cds-surface-1:  #031130 !important;', '--cds-surface-1:  #0d1730 !important;', 'surface-1'],
  ['--cds-surface-2:  #06173B !important;', '--cds-surface-2:  #111e3a !important;', 'surface-2'],
  ['--cds-surface-3:  #08204D !important;', '--cds-surface-3:  #162544 !important;', 'surface-3'],
  ['--cds-page-bg:    #040D22 !important;', '--cds-page-bg:    #0a1220 !important;', 'page-bg'],
  ['--cds-text-primary:   #EAF6FF !important;', '--cds-text-primary:   #E7EEF8 !important;', 'text-primary'],
  ['--cds-text-secondary: #B9D8F5 !important;', '--cds-text-secondary: #B6C6D8 !important;', 'text-secondary'],
  ['--cds-text-muted:     #8AB4DD !important;', '--cds-text-muted:     #8C9FB5 !important;', 'text-muted'],
  ['--cds-border:         rgba(60,242,255,0.38) !important;', '--cds-border:         rgba(111,217,232,0.30) !important;', 'border'],
  ['--cds-border-strong:  rgba(60,242,255,0.60) !important;', '--cds-border-strong:  rgba(111,217,232,0.48) !important;', 'border-strong'],
  ['--p3r-user-border: rgba(60,242,255,0.65);', '--p3r-user-border: rgba(111,217,232,0.52);', 'user-border'],
]) {
  css = replaceInRootBlock(css, from, to, label);
}
css = css.split('#040D22').join('#0a1220');

// User-origin !important rules beat official icon font declarations. Keep
// the app's typography and apply P3R fonts only to the HUD and its badges.
for (const name of ['--cds-font-sans', '--font-claude-response', '--font-ui', 'font-family']) {
  const declaration = css.match(new RegExp(`^  ${name}:.*\\n`, 'm'))?.[0];
  if (!declaration) throw new Error(`[css] missing root font declaration ${name}`);
  css = replaceInRootBlock(css, declaration, '', name);
}
const fontStart = css.indexOf('/* ---------- 2. ');
const fontEnd = css.indexOf('/* ---------- 3. ');
if (fontStart < 0 || fontEnd <= fontStart) throw new Error('[css] typography section not found');
css = css.slice(0, fontStart) + css.slice(fontEnd);
css = replaceOnce(css, 'html.cds-root {\n  --p3r-ink:', 'html, .cds-root {\n  color-scheme: dark !important;\n  --p3r-ink:', 'dark skin tokens');

const chipStart = css.indexOf('/* 原生环境栏承载');
const chipEnd = css.indexOf('/* ---------- 10b.');
if (chipStart < 0 || chipEnd <= chipStart) throw new Error('[css] environment bar section not found');
const chipScope = 'html.cds-root.cds-root [data-code-composer-column] :is(';
const chips = css.slice(chipStart, chipEnd)
  .replaceAll(chipScope, 'html :is(')
  .replaceAll('html.cds-root [data-code-composer-column] :is(', 'html :is(')
  .replaceAll('[data-testid="composer-mode-chip"]', '[data-code-composer-column] [data-testid="composer-mode-chip"]')
  .replaceAll(', [data-testid="environment-row-mode-named"]:not([data-testid="environment-row-model"] *, [data-testid="epitaxy-cds-model-selector"] *)', '')
  .replaceAll('[data-testid="environment-bar-mode"] :is(button, [role="button"])',
    '[data-testid="epitaxy-environment-bar"] [data-testid="environment-bar-mode"] :is(button, [role="button"])')
  .replace('  --p3r-chip-accent: var(--p3r-sp-yellow);\n', '')
  .replace('var(--p3r-chip-accent) 2px', 'var(--p3r-chip-accent, #f4e818) 2px')
  .replace('0 100%, 0 5px);', '0 100%, 0 5px) !important;');
css = css.slice(0, chipStart) + chips + css.slice(chipEnd);
// Keep the 3P focus colors visible on the desktop web composer at rest too.
css = replaceOnce(css, '--p3r-frame-outer: linear-gradient(115deg, #2570FF 0%, #1652E8 55%, #2B82FF 100%);',
  '--p3r-frame-outer: linear-gradient(115deg, #3cf2ff 0%, #2570FF 48%, #f4e818 100%);', 'online composer frame');
css = css.replaceAll('var(--p3r-chip-fill) !important;', 'var(--p3r-chip-fill, rgb(5 24 62 / 0.88)) !important;')
  .replaceAll('var(--p3r-chip-edge) !important;', 'var(--p3r-chip-edge, rgb(116 213 252 / 0.65)) !important;');

// Deployed hooks from older packages still insert the sheet at user origin.
// Protect P3R-owned card controls from resets while those hooks are installed.
const hudStart = css.indexOf('.ag-p3r-card-head {');
const hudEnd = css.indexOf('/* ---------- 15. ');
if (hudStart < 0 || hudEnd <= hudStart) throw new Error('[css] HUD styling anchors missing');
const hud = css.slice(hudStart, hudEnd).replace(
  /([{\s;])((?:-webkit-appearance|appearance|padding(?:-[\w-]+)?|margin(?:-[\w-]+)?|width|height|display|border(?:-[\w-]+)?|background|color|white-space|overflow-wrap|transform|line-height):\s*[^;{}]+)(?=;|})/g,
  (_, lead, property) => lead + (property.includes('!important') ? property : property.trimEnd() + ' !important')
);
css = css.slice(0, hudStart) + hud + css.slice(hudEnd);
// Only reset the landing wrapper, since a control itself can carry this ID.
css = replaceOnce(css, ' [data-testid="environment-bar-mode"] {\n  background:', ' div[data-testid="environment-bar-mode"]:not([role="button"]) {\n  background:', 'permission wrapper');

css = replaceOnce(css, '  top: 35px;\n  right: 112px;', '  top: calc(max(44px, var(--desktop-titlebar-inset, 44px)) + 10px);\n  right: 112px;', 'moon top');
const moonFace = `  background: linear-gradient(108deg, rgba(6,40,216,0.92) 0%, rgba(4,16,78,0.94) 100%);
  border: 1.5px solid #ffffff;
  border-bottom: 2.5px solid #070c1c;
  clip-path: polygon(8px 0, 100% 0, calc(100% - 8px) 100%, 0 100%);
  box-shadow: 3px 3px 0 rgba(7,12,28,0.82);
`;
css = replaceOnce(css, '  padding: 3px 13px 3px 9px;\n' + moonFace,
  '  padding: 5px 16px 6px 12px;\n  isolation: isolate;\n  white-space: nowrap;\n  clip-path: none !important;\n  filter: drop-shadow(3px 3px 0 rgba(7,12,28,0.82));\n', 'moon content');
css = replaceOnce(css, '#ag-p3r-moon:hover { transform: translateY(-1px); border-color: #3cf2ff; }', `#ag-p3r-moon::before {
  content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none;
${moonFace.replace('  box-shadow: 3px 3px 0 rgba(7,12,28,0.82);\n', '')}}
#ag-p3r-moon:hover { transform: translateY(-1px); }
#ag-p3r-moon:hover::before { border-color: #3cf2ff; }`, 'moon face');

css = replaceOnce(css, 'right: 0; top: 42%; transform: translateY(-50%);',
  'right: max(8px, env(safe-area-inset-right, 0px)); top: 42%; transform: translateY(-50%);', 'edge inset');
css = replaceOnce(css, '  display: none; position: fixed; right:', '  display: none !important; position: fixed !important; right:', 'edge positioning');
css = replaceOnce(css, 'width: 24px; height: 68px; padding: 0; border: 0;\n  background: transparent; cursor: pointer; align-items: center; justify-content: flex-end;',
  'width: 26px !important; height: 64px !important; padding: 0 !important; border: 0 !important;\n  box-sizing: border-box !important; appearance: none !important; -webkit-app-region: no-drag;\n  background: transparent !important; cursor: pointer; align-items: center; justify-content: flex-end;', 'edge hit target');
css = replaceOnce(css, '#ag-p3r-edge-tab { display: flex; }', '#ag-p3r-edge-tab { display: flex !important; }', 'edge visibility');
css = replaceOnce(css, '  padding: 10px 4px 10px 6px;',
  '  box-sizing: border-box; min-width: 24px; min-height: 60px;\n  padding: 8px 5px; white-space: nowrap;', 'edge face');
css = css.replaceAll(/html\.cds-root(\.p3r-(?:ready:not\(\.p3r-moon-on\)|ready\.p3r-peek|ready\.p3r-dock-hidden:not\(\.p3r-peek\)|dock-hidden)) (?=#ag-p3r-(?:moon|edge-tab|dock|pill|card))/g, 'html$1 ')
  .replace('.p3r-ready.p3r-dock-hidden:not(.p3r-peek) #ag-p3r-edge-tab', '.p3r-dock-hidden:not(.p3r-peek) #ag-p3r-edge-tab')
  .replace('.p3r-ready:not(.p3r-moon-on) #ag-p3r-moon', ':not(.p3r-moon-on) #ag-p3r-moon')
  .replace('.p3r-ready.p3r-peek #ag-p3r-moon', '.p3r-peek #ag-p3r-moon');

css = `/* ==========================================================================
   P3R // RELOAD - official online shell edition (hot-loaded by p3r-main.js)
   Generated from src/p3r.css by tools/build-web-theme.mjs.
   - no 3P gateway label override
   - softer dark defaults, --desktop-titlebar-inset (44px fallback)
   - dark skin and runtime-gated selectors, with a separate restore button.
   ========================================================================== */
` + css;

// The 3P edition tracks the host theme. The online P3R skin always uses its
// dark palette, so Claude's own data-mode and settings can stay authoritative.
css = scopeCss(css, (selector) => !/^html(?:\.cds-root)+(?::not\(\[data-mode="dark"\]\)|\[data-mode="light"\])/.test(selector.trim()));
css += `
html:where(.p3r-web-active.p3r-original) #ag-p3r-restore-tab:not([hidden]) {
  all: initial !important;
  display: block !important; position: fixed !important; right: 8px !important;
  top: 42% !important; transform: translateY(-50%) !important; z-index: 2147482995 !important;
  padding: 8px 5px !important; border: 1px solid #6fd9e8 !important; background: #0a1220 !important;
  color: #a9eaf3 !important; cursor: pointer !important; -webkit-app-region: no-drag !important;
  font: 700 11px/1 Bahnschrift, sans-serif !important; letter-spacing: .08em !important;
  writing-mode: vertical-rl !important;
}
html:where(.p3r-web-active.p3r-original) #ag-p3r-restore-tab:focus-visible {
  outline: 2px solid #a9eaf3 !important; outline-offset: 2px !important;
}
html:where(.p3r-web-active) #ag-p3r-restore-tab[hidden] {
  display: none !important;
}
`;
assertScoped(css);

// ----------------------------------------------------------------- JS ----
let js = read('p3r.js');

js = `/* ==========================================================================
   P3R // RELOAD - official online shell HUD (hot-loaded, main-process injected)
   Derived from src/p3r.js. Differences:
   - reads --desktop-titlebar-inset (fallback 44px) instead of a fixed 36px bar
   - no 3P gateway label override
   - adds a one-click "back to original skin" switch (html.p3r-original)
   ========================================================================== */
` + js;

js = replaceOnce(js, `  if (typeof window.__ag_p3r_wp_cleanup === 'function') {
    try { window.__ag_p3r_wp_cleanup(); } catch (_) {}
  }`, `  if (typeof window.__p3rWebCleanup === 'function') {
    try { window.__p3rWebCleanup(); } catch (_) {}
  }
  window.__p3rWebActive = true;`, 'guard');

js = js.split('window.__ag_p3r_wp_cleanup').join('window.__p3rWebCleanup');
js = js.split('window.__ag_p3r_wp_state').join('window.__p3rWebState');

js = replaceOnce(js, "  const TITLE_OFFSET = 36; // Chrome-bar 高度（data-wco 时为 36px）", `  let TITLE_OFFSET = readTitleOffset(); // --desktop-titlebar-inset, fallback 44px
  function readTitleOffset() {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--desktop-titlebar-inset');
    const inset = /^\\d+(?:\\.\\d+)?px$/.test(raw.trim()) ? parseFloat(raw) : 0;
    const chrome = document.querySelector('.dframe-chrome-bar');
    const bottom = chrome?.getBoundingClientRect().bottom || 0;
    return Math.ceil(Math.max(44, inset, bottom));
  }`, 'title offset');

js = replaceOnce(js, `  const GATEWAY_LABEL_LIMIT = 40;
  const GATEWAY_LABEL_SELECTOR = '.dframe-sidebar .df-footer-suffix';
`, '', 'gateway consts');

js = replaceOnce(js, `  function normalizeGatewayName(value) {
    return typeof value === 'string' ? value.trim().replace(/\\s+/g, ' ').slice(0, GATEWAY_LABEL_LIMIT) : '';
  }

`, '', 'normalizeGatewayName');

js = replaceOnce(js, "    panelAlpha: 0.66, blurPx: 12, gatewayName: '', peek: false",
  "    panelAlpha: 0.66, blurPx: 12, originalSkin: false, peek: false", 'default cfg');

js = replaceOnce(js, 'const { peek, ...persist } = cfg;',
  'const { peek, originalSkin, ...persist } = cfg;', 'transient original skin');

js = replaceOnce(js, '        cfg.gatewayName = normalizeGatewayName(p.gatewayName);\n', '', 'cfg gateway');

js = replaceOnce(js, `  function syncGatewayName() {
    document.querySelectorAll(GATEWAY_LABEL_SELECTOR).forEach((label) => {
      if (!cfg.gatewayName) label.removeAttribute('data-p3r-gateway-name');
      else if (label.getAttribute('data-p3r-gateway-name') !== cfg.gatewayName)
        label.setAttribute('data-p3r-gateway-name', cfg.gatewayName);
    });
  }

`, '', 'syncGatewayName');

js = replaceOnce(js, "      switchRowHtml('隐藏校徽悬浮球', 'ag-p3r-chk-hide-dock') +",
  "      switchRowHtml('隐藏校徽悬浮球', 'ag-p3r-chk-hide-dock') +\n      switchRowHtml('切回原版皮肤', 'ag-p3r-chk-original') +", 'hud switch row');

js = replaceOnce(js, `      '<label class="ag-p3r-slider-wrap" for="ag-p3r-gateway-name">' +
        '<span class="ag-p3r-slider-head">网关显示名</span>' +
        '<input id="ag-p3r-gateway-name" class="ag-p3r-gateway-name" type="text" maxlength="' + GATEWAY_LABEL_LIMIT + '"' +
          ' placeholder="网关（留空使用默认名）" autocomplete="off" spellcheck="false">' +
      '</label>' +
`, '', 'gateway hud input');

js = replaceOnce(js, "  const chkHideDock     = dock.querySelector('#ag-p3r-chk-hide-dock');",
  "  const chkHideDock     = dock.querySelector('#ag-p3r-chk-hide-dock');\n  const chkOriginal     = dock.querySelector('#ag-p3r-chk-original');", 'chkOriginal');

js = replaceOnce(js, "  edgeTabEl.innerHTML = '<span class=\"ag-p3r-edge-tab-pill\">P3R</span>';",
  `  edgeTabEl.innerHTML = '<span class="ag-p3r-edge-tab-pill">P3R</span>';
  edgeTabEl.setAttribute('aria-expanded', 'false');

  const restoreTabEl = document.createElement('button');
  restoreTabEl.type = 'button';
  restoreTabEl.id = 'ag-p3r-restore-tab';
  restoreTabEl.className = 'notranslate';
  restoreTabEl.setAttribute('translate', 'no');
  restoreTabEl.setAttribute('aria-label', '恢复 P3R 皮肤 (Alt+Shift+P)');
  restoreTabEl.textContent = 'P3R';
  restoreTabEl.hidden = true;
  restoreTabEl.addEventListener('click', restoreSkin);

  function restoreSkin() {
    cfg.originalSkin = false;
    syncConfigToDom();
    updateDims();
    (cfg.hideDock ? edgeTabEl : pillEl).focus({ preventScroll: true });
  }`, 'restore button');

js = replaceOnce(js, `  const gatewayNameInput = dock.querySelector('#ag-p3r-gateway-name');
  gatewayNameInput.value = cfg.gatewayName;
`, '', 'gateway element');

js = replaceOnce(js, `    chkHideDock.checked     = !!cfg.hideDock;
`, `    chkHideDock.checked     = !!cfg.hideDock;
    chkOriginal.checked = !!cfg.originalSkin;
`, 'chkOriginal sync');

js = replaceOnce(js, `    html.classList.toggle('p3r-sidebar-glass-off', !cfg.sidebarGlass);
`, `    html.classList.toggle('p3r-sidebar-glass-off', !cfg.sidebarGlass);
    html.classList.toggle('p3r-original', !!cfg.originalSkin);
    restoreTabEl.hidden = !cfg.originalSkin;
    [container, watermark, moonEl, dock, edgeTabEl, fxLayer].forEach((el) => {
      if (cfg.originalSkin) el.style.setProperty('display', 'none', 'important');
      else el.style.removeProperty('display');
    });
`, 'original skin sync');

js = replaceOnce(js, `    syncGatewayName();
    syncThemeFilter();`, `    syncThemeFilter();`, 'syncConfig call');

js = replaceOnce(js, "    domSyncRaf = requestAnimationFrame(() => { domSyncRaf = 0; syncGatewayName(); syncVisibility(); });",
  "    domSyncRaf = requestAnimationFrame(() => { domSyncRaf = 0; syncVisibility(); });", 'scheduleDomSync');

js = replaceOnce(js, "  bindSwitch(chkHideDock,     'hideDock');", `  bindSwitch(chkHideDock,     'hideDock');
  chkOriginal.addEventListener('change', () => {
    cfg.originalSkin = true;
    cfg.peek = false;
    setDockExpanded(false);
    syncConfigToDom();
    restoreTabEl.focus({ preventScroll: true });
  });`, 'bind original');

js = replaceOnce(js, `  gatewayNameInput.addEventListener('input', () => {
    cfg.gatewayName = normalizeGatewayName(gatewayNameInput.value);
    saveCfg();
    syncGatewayName();
  });
  gatewayNameInput.addEventListener('change', () => { gatewayNameInput.value = cfg.gatewayName; });

`, '', 'gateway listeners');

js = replaceOnce(js, "    document.querySelectorAll(GATEWAY_LABEL_SELECTOR).forEach((el) => el.removeAttribute('data-p3r-gateway-name'));\n", '', 'cleanup gateway');

js = replaceOnce(js, "    ['p3r-ready','p3r-wm-on','p3r-moon-on','p3r-dock-hidden','p3r-btn-fx','p3r-peek','p3r-streaming','p3r-sidebar-glass-off'].forEach((c) => html.classList.remove(c));",
  "    ['p3r-ready','p3r-wm-on','p3r-moon-on','p3r-dock-hidden','p3r-btn-fx','p3r-peek','p3r-streaming','p3r-sidebar-glass-off','p3r-original','p3r-web-active'].forEach((c) => html.classList.remove(c));", 'cleanup classes');

js = replaceOnce(js, "    if (window.__p3rWebCleanup === cleanup) delete window.__p3rWebCleanup;",
  "    if (window.__p3rWebCleanup === cleanup) delete window.__p3rWebCleanup;\n    if (window.__ag_p3r_wp_cleanup === cleanup) delete window.__ag_p3r_wp_cleanup;\n    window.__p3rWebActive = false;", 'cleanup active');
js = replaceOnce(js, '  window.__p3rWebCleanup = cleanup;',
  `  window.__p3rWebCleanup = cleanup;
  // Compatibility with the installed main-process hook's same-document cleanup.
  window.__ag_p3r_wp_cleanup = cleanup;`, 'installed cleanup alias');

js = replaceOnce(js, `  function syncVideoPlayback() {
    if (destroyed) return;`, `  function syncVideoPlayback() {
    if (destroyed) return;
    if (cfg.originalSkin) {
      container.style.setProperty('visibility', 'hidden', 'important');
      container.style.setProperty('opacity', '0', 'important');
      try { introVideo.pause(); } catch (_) {}
      try { loopVideo.pause(); } catch (_) {}
      return;
    }`, 'syncVideoPlayback');

js = replaceOnce(js, `      if (cfg.videoEnabled) {
        container.style.setProperty('visibility', 'visible', 'important');`, `      if (cfg.videoEnabled && !cfg.originalSkin) {
        container.style.setProperty('visibility', 'visible', 'important');`, 'reveal play');
js = replaceOnce(js, 'if (destroyed || !cfg.videoEnabled) return;',
  'if (destroyed || !cfg.videoEnabled || cfg.originalSkin) return;', 'queued reveal');

js = replaceOnce(js, `  function updateDims() {
`, `  function updateDims() {
    TITLE_OFFSET = readTitleOffset();
`, 'updateDims title');
js = replaceOnce(js, '    const minLeft = sidebarSafeLeft();\n    const maxLeft = Math.max(minLeft, innerWidth - w - 6);',
  '    const maxLeft = Math.max(6, innerWidth - w - 6);\n    const minLeft = Math.min(sidebarSafeLeft(), maxLeft);', 'clamp to viewport');
js = replaceOnce(js, '    const minTop = TITLE_OFFSET + 4;', '    const minTop = TITLE_OFFSET + 10;', 'titlebar clearance');

const legacyMoon = js.indexOf('  function positionMoonWidget() {');
const moonEnd = js.indexOf('  function makeWidgetDraggable(');
if (legacyMoon < 0 || moonEnd <= legacyMoon) throw new Error('[js] moon position anchors missing');
js = js.slice(0, legacyMoon) + `  function positionMoonWidget() {
    if (destroyed || !moonEl.isConnected || cfg.originalSkin) return;
    const { width, height } = moonEl.getBoundingClientRect();
    const hdr = document.querySelector('[data-testid="chat-header"]')?.getBoundingClientRect();
    const right = customPos.moon?.right ?? 112;
    const top = customPos.moon?.top ?? (hdr?.height ? hdr.top + (hdr.height - height) / 2 : TITLE_OFFSET + 10);
    const c = clampCoords(innerWidth - right - width, top, width, height);
    placeByRight(moonEl, rightFromLeft(c.left, width), c.top);
  }

` + js.slice(moonEnd);

// Mount the edge controls and moon against the viewport, outside the app body
// which can create a new fixed-position containing block or clip its children.
js = js.replaceAll('#ag-p3r-fx-layer,#ag-p3r-edge-tab', '#ag-p3r-fx-layer,#ag-p3r-edge-tab,#ag-p3r-restore-tab');
js = replaceOnce(js, 'el !== edgeTabEl && el.parentNode', 'el !== edgeTabEl && el !== restoreTabEl && el.parentNode', 'mounted restore check');
js = replaceOnce(js, "    if (!moonEl.isConnected)    document.body.appendChild(moonEl);",
  `    const root = document.documentElement;
    [moonEl, edgeTabEl, restoreTabEl].forEach((widget) => {
      if (widget.parentNode !== root) root.appendChild(widget);
    });
    root.classList.add('p3r-web-active');`, 'viewport HUD');
js = replaceOnce(js, '    if (!edgeTabEl.isConnected) document.body.appendChild(edgeTabEl);\n', '', 'old edge mount');
js = replaceOnce(js, '|| !edgeTabEl.isConnected) {', '|| !edgeTabEl.isConnected || !restoreTabEl.isConnected) {', 'restore heal');
js = replaceOnce(js, '[container, watermark, dock, moonEl, fxLayer, edgeTabEl].forEach',
  '[container, watermark, dock, moonEl, fxLayer, edgeTabEl, restoreTabEl].forEach', 'restore cleanup');
js = replaceOnce(js, "    edgeTabEl.classList.toggle('p3r-open', dockOpen);",
  "    edgeTabEl.classList.toggle('p3r-open', dockOpen);\n    edgeTabEl.setAttribute('aria-expanded', String(dockOpen));", 'edge expanded state');

const hostThemeStart = js.indexOf('  function isDarkMode() {');
const hostThemeEnd = js.indexOf('  function computeLunarPhase(');
if (hostThemeStart < 0 || hostThemeEnd <= hostThemeStart) throw new Error('[js] theme anchors missing');
js = js.slice(0, hostThemeStart) + `  function syncThemeFilter() {
    if (destroyed) return;
    const filter = 'brightness(0.82) contrast(1.04)';
    loopVideo.style.setProperty('filter', filter, 'important');
    introVideo.style.setProperty('filter', filter, 'important');
    scrim.style.setProperty('background',
      'linear-gradient(108deg,rgba(4,14,38,0.50) 0%,rgba(4,14,38,0.24) 36%,rgba(4,14,38,0.08) 68%,rgba(4,14,38,0.20) 100%)',
      'important');
    scrim.style.setProperty('opacity', cfg.chatScrim ? '1' : '0', 'important');
    container.style.setProperty('background', '#0a1220', 'important');
  }

` + js.slice(hostThemeEnd);
js = replaceOnce(js, 'readyObserver = null, themeObserver = null, activeDragCancel = null;',
  'readyObserver = null, activeDragCancel = null;', 'host theme observer declaration');
js = replaceOnce(js, `    if (!themeObserver && typeof MutationObserver === 'function') {
      themeObserver = new MutationObserver(syncThemeFilter);
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-mode','class'] });
    }
`, '', 'host theme observer');
js = replaceOnce(js, '    if (themeObserver)    { try { themeObserver.disconnect(); } catch (_) {} themeObserver = null; }\n',
  '', 'host theme observer cleanup');
js = replaceOnce(js, '  function onDocPointerDown(e) {\n    if (destroyed) return;',
  '  function onDocPointerDown(e) {\n    if (destroyed || cfg.originalSkin) return;', 'original pointer behavior');
js = replaceOnce(js, "      const next = !dockOpen;\n      setDockExpanded(next);",
  "      if (cfg.originalSkin) { restoreSkin(); return; }\n      const next = !dockOpen;\n      setDockExpanded(next);", 'original keyboard recovery');
js = replaceOnce(js, "    if (e.key !== 'Escape') return;",
  "    if (cfg.originalSkin || e.key !== 'Escape') return;", 'original escape behavior');
js = replaceOnce(js, '  function syncVisibility() {\n    if (destroyed) return;',
  '  function syncVisibility() {\n    if (destroyed || cfg.originalSkin) return;', 'original wallpaper idle');

if (js.includes('gatewayName') || js.includes('GATEWAY_LABEL')) throw new Error('[js] gateway remnants left');
if (!js.includes('ag-p3r-chk-original')) throw new Error('[js] original-skin switch missing');
if (!js.includes('--desktop-titlebar-inset')) throw new Error('[js] titlebar inset read missing');

for (const [name, content] of [['p3r-web.css', css], ['p3r-web.js', js]]) {
  if (process.argv.includes('--check')) {
    if (read(name) !== content) throw new Error(`src/${name} differs from the generator`);
  } else {
    fs.writeFileSync(path.join(srcDir, name), content, 'utf8');
    console.log(`src/${name}`, Buffer.byteLength(content), 'bytes');
  }
}
