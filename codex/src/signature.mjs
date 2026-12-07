/* ==========================================================================
   Persona 3 Reload (P3R) 4K60 Video Live Wallpaper + Reload Signature HUD
   - Plays falling-into-water intro (p3_intro.webm) -> seamless underwater loop (p3_loop.webm)
   - Splash-screen gated, lossless cleanup, MIT HUD/FX adapted from ytsu-ki/dsh-p3r-ui
   ========================================================================== */
export async function installSignature({ css, token, media, mountFallback }) {
  if (window.self !== window.top) return { supported: false };
  if (localStorage.getItem('codex-p3r-signature-enabled') === 'off') {
    media.cleanup();
    return { signature: true, active: false, mounted: false, disabled: true, layers: 0, styles: 0 };
  }
  if (window.__codexP3r?.token === token) {
    media.cleanup();
    return window.__codexP3r.info();
  }
  if (!document.body) {
    await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }));
    if (localStorage.getItem('codex-p3r-signature-enabled') === 'off' || window.__codexP3r?.token === token) {
      media.cleanup();
      return window.__codexP3r?.info() ?? { signature: true, disabled: true };
    }
  }

  const TITLE_OFFSET = 30;
  const CFG_KEY = 'ag_p3r_reload_cfg_v1';
  const POS_KEY = 'ag_p3r_reload_pos_v1';
  const MAX_ALPHA = 0.92;
  const MAX_BLUR = 24;
  const MAIN_SELECTOR = '[data-app-shell-main-surface]';
  const READY_SELECTOR = '[data-codex-composer-root] [data-codex-composer], [data-rail-chat-transcript], [data-app-navigation-rail]';
  const RESPONSE_SELECTOR = '[data-rail-chat-transcript] [data-markdown-text-style="assistant-message"]';
  const OWNED_SELECTOR = '#ag-p3r-live-wallpaper, #ag-p3r-watermark, #ag-p3r-dock, #ag-p3r-moon, #ag-p3r-fx-layer';

  const DEFAULT_CFG = {
    videoEnabled: true,
    chatScrim: true,
    sidebarGlass: true,
    watermark: true,
    moonHud: true,
    hidePill: false,
    btnFx: true,
    btnSfx: false,
    panelAlpha: 0.66,
    blurPx: 12,
    peek: false
  };

  let cfg = { ...DEFAULT_CFG };
  try {
    const raw = localStorage.getItem(CFG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        ['videoEnabled', 'chatScrim', 'sidebarGlass', 'watermark', 'moonHud', 'hidePill', 'btnFx', 'btnSfx'].forEach((k) => {
          if (typeof parsed[k] === 'boolean') cfg[k] = parsed[k];
        });
        if (typeof parsed.panelAlpha === 'number' && Number.isFinite(parsed.panelAlpha)) {
          cfg.panelAlpha = Math.max(0, Math.min(MAX_ALPHA, parsed.panelAlpha));
        }
        if (typeof parsed.blurPx === 'number' && Number.isFinite(parsed.blurPx)) {
          cfg.blurPx = Math.max(0, Math.min(MAX_BLUR, Math.round(parsed.blurPx)));
        }
      }
    }
  } catch (_) {}

  let customPos = { dock: null, moon: null };
  try {
    const rawPos = localStorage.getItem(POS_KEY);
    if (rawPos) {
      const p = JSON.parse(rawPos);
      if (p && typeof p === 'object') {
        if (p.dock && typeof p.dock.left === 'number' && typeof p.dock.top === 'number') {
          customPos.dock = { left: Math.round(p.dock.left), top: Math.round(p.dock.top) };
        }
        if (p.moon && typeof p.moon.left === 'number' && typeof p.moon.top === 'number') {
          customPos.moon = { left: Math.round(p.moon.left), top: Math.round(p.moon.top) };
        }
      }
    }
  } catch (_) {}

  function saveCfg() {
    try {
      const { peek, ...persist } = cfg;
      localStorage.setItem(CFG_KEY, JSON.stringify(persist));
    } catch (_) {}
  }

  function saveCustomPos() {
    try {
      localStorage.setItem(POS_KEY, JSON.stringify(customPos));
    } catch (_) {}
  }

  let destroyed = false;
  let revealed = false;
  let handedOff = false;
  let dockOpen = false;
  let audioCtx = null;
  let mountTimer = 0;
  let revealRaf = 0;
  let domSyncRaf = 0;
  let handoffPauseTimer = 0;
  let introFrame = 0;
  let healInterval = 0;
  let moonInterval = 0;
  let readyObserver = null;
  let themeObserver = null;
  let activeDragCancel = null;
  let resizeObserver = null;
  let measuredMain = null;
  let recentList = null;
  let recentObserver = null;
  let recentRows = [];
  let recentAttempts = 0;
  let recentAttemptAt = 0;
  const recentListSelector = 'aside[data-app-shell-left-panel-appearance] [data-app-action-sidebar-section-heading="Recents"] [role="list"]';
  const recentGuard = 'data-p3r-recent-paused';
  let desiredLoop = false;
  let videosRequested = false;
  let startingLoop = false;
  let introFailed = false;
  let loopFailed = false;
  let fallback = null;
  let fallbackPending = false;
  let playGeneration = 0;
  const burstTimers = new Set();
  const cards = new Map();
  const controls = new AbortController();
  const sheet = document.createElement('style');
  sheet.setAttribute('data-codex-p3r-style', token);
  sheet.textContent = css.replaceAll('__P3R_TOKEN__', token);

  const state = {
    loaded: false,
    ready: false,
    revealed: false,
    streaming: false,
    dockOpen: false,
    mode: 'video-init',
    moonText: '',
    introDur: 0,
    loopDur: 0,
    width: 0,
    height: 0,
    error: ''
  };

  // --------------------------------------------------------------------------
  // 1. 4K60 Dual-Video Live Wallpaper Stage
  // --------------------------------------------------------------------------
  const container = document.createElement('div');
  container.id = 'ag-p3r-live-wallpaper';
  container.setAttribute('data-codex-p3r-wallpaper', token);
  container.setAttribute('aria-hidden', 'true');
  container.style.cssText = [
    'position: fixed',
    'left: 0',
    'top: ' + TITLE_OFFSET + 'px',
    'width: 100vw',
    'height: calc(100vh - ' + TITLE_OFFSET + 'px)',
    'z-index: -1',
    'pointer-events: none',
    'overflow: hidden',
    'background: #070c1c',
    'display: block',
    'visibility: hidden',
    'opacity: 0',
    'transition: opacity 0.55s cubic-bezier(0.22, 1, 0.36, 1)'
  ].join(' !important;') + ' !important;';

  function createVideo(zIdx, loop) {
    const v = document.createElement('video');
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    v.loop = !!loop;
    v.preload = 'auto';
    v.style.cssText = [
      'position: absolute',
      'inset: 0',
      'width: 100%',
      'height: 100%',
      'object-fit: cover',
      'object-position: 10% center',
      'pointer-events: none',
      'z-index: ' + zIdx,
      'opacity: 1'
    ].join(' !important;') + ' !important;';
    return v;
  }

  const loopVideo = createVideo(1, true);
  const introVideo = createVideo(2, false);
  introVideo.style.setProperty('transition', 'opacity 0.22s ease-out', 'important');

  const scrim = document.createElement('div');
  scrim.id = 'ag-p3r-wp-scrim';
  scrim.style.cssText = [
    'position: absolute',
    'inset: 0',
    'z-index: 3',
    'pointer-events: none',
    'transition: opacity 0.24s ease'
  ].join(' !important;') + ' !important;';

  container.appendChild(loopVideo);
  container.appendChild(introVideo);
  container.appendChild(scrim);

  // --------------------------------------------------------------------------
  // 2. Bleed-Out RELOAD Architectural Watermark
  // --------------------------------------------------------------------------
  const watermark = document.createElement('div');
  watermark.id = 'ag-p3r-watermark';
  watermark.className = 'notranslate';
  watermark.setAttribute('translate', 'no');
  watermark.setAttribute('aria-hidden', 'true');
  watermark.innerHTML = '<div class="ag-p3r-wm-slash"></div><div class="ag-p3r-wm-word notranslate" translate="no"></div>';

  // --------------------------------------------------------------------------
  // 3. Draggable Live Moon Phase & Sync Micro-HUD
  // --------------------------------------------------------------------------
  const moonEl = document.createElement('div');
  moonEl.id = 'ag-p3r-moon';
  moonEl.className = 'notranslate';
  moonEl.setAttribute('translate', 'no');
  moonEl.setAttribute('role', 'status');
  moonEl.setAttribute('tabindex', '0');
  moonEl.title = 'P3R 月相与生成状态 HUD (按住可拖动位置)';
  moonEl.innerHTML =
    '<span class="ag-p3r-moon-disc" aria-hidden="true"><span class="ag-p3r-moon-lit"></span><span class="ag-p3r-moon-shadow"></span></span>' +
    '<span class="ag-p3r-moon-meta">' +
    '  <span class="ag-p3r-moon-date"></span>' +
    '  <span class="ag-p3r-moon-sub"></span>' +
    '</span>';
  const moonDateEl = moonEl.querySelector('.ag-p3r-moon-date');
  const moonSubEl = moonEl.querySelector('.ag-p3r-moon-sub');
  const moonShadowEl = moonEl.querySelector('.ag-p3r-moon-shadow');

  // --------------------------------------------------------------------------
  // 4. Draggable Makoto Avatar Dock & P3R // RELOAD [TACTICS] Panel
  // --------------------------------------------------------------------------
  function switchRowHtml(label, id) {
    return (
      '<label class="ag-p3r-row" for="' + id + '">' +
      '<span>' + label + '</span>' +
      '<span class="ag-p3r-switch"><input type="checkbox" id="' + id + '"><span class="ag-p3r-switch-track"></span></span>' +
      '</label>'
    );
  }

  const dock = document.createElement('div');
  dock.id = 'ag-p3r-dock';
  dock.className = 'notranslate';
  dock.setAttribute('translate', 'no');
  dock.innerHTML =
    '<div id="ag-p3r-card" tabindex="-1" aria-label="P3R TACTICS" aria-keyshortcuts="Alt+Shift+P">' +
    '  <div class="ag-p3r-card-head"><span>P3R // RELOAD</span><span class="ag-p3r-card-tag"><span>TACTICS</span></span></div>' +
    switchRowHtml('动态视频背景', 'ag-p3r-chk-video') +
    switchRowHtml('护眼深蓝衬底', 'ag-p3r-chk-scrim') +
    switchRowHtml('侧边栏毛玻璃', 'ag-p3r-chk-sidebar-glass') +
    switchRowHtml('按键点击动效', 'ag-p3r-chk-btn-fx') +
    switchRowHtml('按键合成音效', 'ag-p3r-chk-btn-sfx') +
    switchRowHtml('RELOAD 建筑水印', 'ag-p3r-chk-watermark') +
    switchRowHtml('月相与状态 HUD', 'ag-p3r-chk-moon') +
    switchRowHtml('隐藏校徽悬浮球', 'ag-p3r-chk-hide-pill') +
    '  <p id="ag-p3r-recall-hint"><kbd>Alt + Shift + P</kbd> 打开或收起 TACTICS</p>' +
    '  <div class="ag-p3r-slider-wrap">' +
    '    <div class="ag-p3r-slider-head"><span>毛玻璃透明度</span><b id="ag-p3r-alpha-val">66%</b></div>' +
    '    <input type="range" id="ag-p3r-rng-alpha" min="0" max="' + MAX_ALPHA + '" step="0.01">' +
    '  </div>' +
    '  <div class="ag-p3r-slider-wrap">' +
    '    <div class="ag-p3r-slider-head"><span>模糊强度</span><b id="ag-p3r-blur-val">12px</b></div>' +
    '    <input type="range" id="ag-p3r-rng-blur" min="0" max="' + MAX_BLUR + '" step="1">' +
    '  </div>' +
    '  <div class="ag-p3r-btn-row">' +
    '    <button type="button" class="ag-p3r-mini-btn primary" id="ag-p3r-btn-peek"><span>全景预览</span></button>' +
    '    <button type="button" class="ag-p3r-mini-btn" id="ag-p3r-btn-replay"><span>重播落水</span></button>' +
    '    <button type="button" class="ag-p3r-mini-btn" id="ag-p3r-btn-reset-pos"><span>重置位置</span></button>' +
    '    <button type="button" class="ag-p3r-mini-btn" id="ag-p3r-btn-close"><span>收起</span></button>' +
    '  </div>' +
    '</div>' +
    '<button type="button" id="ag-p3r-recall" hidden aria-expanded="false" aria-controls="ag-p3r-card" aria-label="打开 P3R TACTICS">' +
    '  <span aria-hidden="true">P3R</span>' +
    '</button>' +
    '<button type="button" id="ag-p3r-pill" draggable="false" aria-expanded="false" aria-controls="ag-p3r-card" title="月光馆学园 · P3R // RELOAD TACTICS (点击展开控制面板 · 按住可拖动)">' +
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 148 156" width="100%" height="100%" aria-hidden="true">' +
    '  <defs>' +
    '    <filter id="ag-p3r-mk-rim" x="-15%" y="-15%" width="130%" height="130%">' +
    '      <feComponentTransfer in="SourceAlpha" result="thresh"><feFuncA type="discrete" tableValues="0 0 0.35 1 1 1 1 1 1 1"/></feComponentTransfer>' +
    '      <feMorphology in="thresh" operator="dilate" radius="2.4" result="dilated"/>' +
    '      <feGaussianBlur in="dilated" stdDeviation="0.55" result="soft"/>' +
    '      <feFlood flood-color="#7beeff" result="cyan"/>' +
    '      <feComposite in="cyan" in2="soft" operator="in" result="outline"/>' +
    '      <feMerge><feMergeNode in="outline"/><feMergeNode in="SourceGraphic"/></feMerge>' +
    '    </filter>' +
    '    <clipPath id="ag-p3r-gk-inner"><circle cx="74" cy="56" r="25"/></clipPath>' +
    '  </defs>' +
    '  <g filter="url(#ag-p3r-mk-rim)">' +
    '    <circle cx="74" cy="56" r="49" fill="#ffffff" stroke="#070c1c" stroke-width="2.2"/>' +
    '    <circle cx="74" cy="56" r="43.5" fill="none" stroke="#070c1c" stroke-width="1.6"/>' +
    '    <circle cx="74" cy="56" r="39.5" fill="#c81d25" stroke="#070c1c" stroke-width="2"/>' +
    '    <circle cx="74" cy="56" r="30.5" fill="#ffffff" stroke="#070c1c" stroke-width="1.8"/>' +
    '    <circle cx="74" cy="56" r="28" fill="#f4d028" stroke="#070c1c" stroke-width="1.5"/>' +
    '    <g clip-path="url(#ag-p3r-gk-inner)">' +
    '      <rect x="49" y="31" width="25" height="25" fill="#ffffff"/>' +
    '      <rect x="74" y="31" width="25" height="25" fill="#070c1c"/>' +
    '      <rect x="49" y="56" width="25" height="25" fill="#070c1c"/>' +
    '      <rect x="74" y="56" width="25" height="25" fill="#ffffff"/>' +
    '      <line x1="74" y1="31" x2="74" y2="81" stroke="#070c1c" stroke-width="1.4"/>' +
    '      <line x1="49" y1="56" x2="99" y2="56" stroke="#070c1c" stroke-width="1.4"/>' +
    '    </g>' +
    '    <circle cx="74" cy="56" r="25" fill="none" stroke="#070c1c" stroke-width="1.8"/>' +
    '    <path d="M40,44 A36,36 0 0,1 84,21" fill="none" stroke="rgba(255,255,255,0.42)" stroke-width="3" stroke-linecap="round"/>' +
    '    <g transform="translate(74 123) rotate(-14)">' +
    '      <rect x="-56" y="-14.5" width="112" height="29" rx="2.5" fill="#0d5ad0" stroke="#7beeff" stroke-width="2"/>' +
    '      <polygon class="ag-p3r-mk-hp" points="-47,-8 39,-8 35,-1.5 -51,-1.5" fill="#3cf2ff"/>' +
    '      <polygon class="ag-p3r-mk-sp" points="-37,1.5 49,1.5 45,8 -41,8" fill="#f4d81c"/>' +
    '    </g>' +
    '  </g>' +
    '</svg>' +
    '</button>';

  const cardEl = dock.querySelector('#ag-p3r-card');
  const pillEl = dock.querySelector('#ag-p3r-pill');
  const recallEl = dock.querySelector('#ag-p3r-recall');
  const chkVideo = dock.querySelector('#ag-p3r-chk-video');
  const chkScrim = dock.querySelector('#ag-p3r-chk-scrim');
  const chkSidebarGlass = dock.querySelector('#ag-p3r-chk-sidebar-glass');
  const chkBtnFx = dock.querySelector('#ag-p3r-chk-btn-fx');
  const chkBtnSfx = dock.querySelector('#ag-p3r-chk-btn-sfx');
  const chkWatermark = dock.querySelector('#ag-p3r-chk-watermark');
  const chkMoon = dock.querySelector('#ag-p3r-chk-moon');
  const chkHidePill = dock.querySelector('#ag-p3r-chk-hide-pill');
  chkHidePill.setAttribute('aria-describedby', 'ag-p3r-recall-hint');
  const rngAlpha = dock.querySelector('#ag-p3r-rng-alpha');
  const rngBlur = dock.querySelector('#ag-p3r-rng-blur');
  const alphaValEl = dock.querySelector('#ag-p3r-alpha-val');
  const blurValEl = dock.querySelector('#ag-p3r-blur-val');
  const btnPeek = dock.querySelector('#ag-p3r-btn-peek');
  const btnReplay = dock.querySelector('#ag-p3r-btn-replay');
  const btnResetPos = dock.querySelector('#ag-p3r-btn-reset-pos');
  const btnClose = dock.querySelector('#ag-p3r-btn-close');

  // --------------------------------------------------------------------------
  // 5. Click Burst FX Layer & Web Audio Synth
  // --------------------------------------------------------------------------
  const fxLayer = document.createElement('div');
  fxLayer.id = 'ag-p3r-fx-layer';
  fxLayer.setAttribute('aria-hidden', 'true');

  function fireSynthVoice(ac, type, fStart, fEnd, t0, dur, peakGain) {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(fStart, t0);
    if (fEnd !== fStart) {
      osc.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur * 0.72);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peakGain, t0 + Math.min(0.008, dur * 0.18));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(ac.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.008);
  }

  function playP3rTone(kind) {
    if (destroyed || !cfg.btnSfx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
        audioCtx.resume().catch(() => {});
      }
      const now = audioCtx.currentTime;
      if (kind === 'open') {
        fireSynthVoice(audioCtx, 'triangle', 659.25, 659.25, now, 0.07, 0.036);
        fireSynthVoice(audioCtx, 'sine', 987.77, 1318.51, now + 0.028, 0.09, 0.034);
      } else if (kind === 'close') {
        fireSynthVoice(audioCtx, 'sine', 987.77, 659.25, now, 0.075, 0.030);
      } else if (kind === 'toggle') {
        fireSynthVoice(audioCtx, 'triangle', 987.77, 1479.98, now, 0.068, 0.044);
        fireSynthVoice(audioCtx, 'sine', 1975.53, 2217.46, now + 0.018, 0.055, 0.016);
      } else {
        fireSynthVoice(audioCtx, 'triangle', 880, 1318.51, now, 0.088, 0.048);
        fireSynthVoice(audioCtx, 'sine', 1760, 2637.02, now + 0.012, 0.075, 0.018);
      }
    } catch (_) {}
  }

  function isEditableInput(node) {
    if (!node || typeof node.closest !== 'function') return false;
    return Boolean(
      node.closest(
        'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable="true"], pre, code, .monaco-editor, .cm-editor'
      )
    );
  }

  function resolveFxTarget(node) {
    if (!node || typeof node.closest !== 'function') return null;
    if (isEditableInput(node)) return null;
    if (node.closest('#ag-p3r-live-wallpaper, #ag-p3r-watermark, #ag-p3r-fx-layer')) return null;
    const el = node.closest('button, a, [role="button"], [role="tab"], [role="menuitem"], [data-app-action-sidebar-thread-row], [data-sidebar-archive-chatgpt-id], .ag-p3r-row, #ag-p3r-pill, #ag-p3r-moon');
    if (!el) return null;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return null;
    const rect = el.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10 || rect.width > 720 || rect.height > 200) return null;
    return el;
  }

  function spawnClickBurst(x, y) {
    if (destroyed || !fxLayer.isConnected || !cfg.btnFx) return;
    if (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    while (fxLayer.querySelectorAll('.ag-p3r-burst').length >= 6) {
      const oldest = fxLayer.querySelector('.ag-p3r-burst');
      if (!oldest) break;
      oldest.remove();
    }
    const burst = document.createElement('div');
    burst.className = 'ag-p3r-burst';
    burst.style.left = Math.round(x) + 'px';
    burst.style.top = Math.round(y) + 'px';

    const ring = document.createElement('span');
    ring.className = 'ag-p3r-burst-ring';
    const slash = document.createElement('span');
    slash.className = 'ag-p3r-burst-slash';
    burst.appendChild(ring);
    burst.appendChild(slash);

    const vectors = [
      { tx: -26, ty: -18, rot: '-75deg', cls: '' },
      { tx: 28, ty: -16, rot: '85deg', cls: ' alt' },
      { tx: 22, ty: 20, rot: '130deg', cls: '' },
      { tx: -22, ty: 19, rot: '-125deg', cls: ' alt' },
      { tx: 2, ty: -29, rot: '45deg', cls: ' sp' }
    ];
    for (let i = 0; i < vectors.length; i++) {
      const shard = document.createElement('span');
      shard.className = 'ag-p3r-burst-shard' + vectors[i].cls;
      shard.style.setProperty('--tx', vectors[i].tx + 'px');
      shard.style.setProperty('--ty', vectors[i].ty + 'px');
      shard.style.setProperty('--rot', vectors[i].rot);
      burst.appendChild(shard);
    }
    fxLayer.appendChild(burst);
    const timer = setTimeout(() => {
      burstTimers.delete(timer);
      if (burst.parentNode) burst.parentNode.removeChild(burst);
    }, 340);
    burstTimers.add(timer);
  }

  function onDocPointerDown(e) {
    if (destroyed) return;
    if (dockOpen && !dock.contains(e.target)) {
      setDockExpanded(false);
    }
    const t = resolveFxTarget(e.target);
    if (!t) return;
    if (cfg.btnFx && typeof e.clientX === 'number' && typeof e.clientY === 'number') {
      spawnClickBurst(e.clientX, e.clientY);
    }
    if (cfg.btnSfx && !t.closest('#ag-p3r-pill, #ag-p3r-card, #ag-p3r-recall')) {
      playP3rTone('click');
    }
  }

  function onDocKeyDown(e) {
    if (destroyed) return;
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && (e.code === 'KeyP' || e.key.toLowerCase() === 'p')) {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) {
        if (!dockOpen) focusBeforeRecall = document.activeElement;
        toggleDock();
        if (dockOpen) cardEl.focus({ preventScroll: true });
      }
      return;
    }
    if (e.key !== 'Escape') return;
    if (cfg.peek || (dockOpen && dock.contains(e.target))) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (cfg.peek) {
      cfg.peek = false;
      syncConfigToDom();
      playP3rTone('close');
      return;
    }
    if (dockOpen) {
      setDockExpanded(false);
      playP3rTone('close');
    }
  }

  // --------------------------------------------------------------------------
  // 6. Theme, Config Vars, Lunar HUD & Streaming Tracker
  // --------------------------------------------------------------------------
  function isDarkMode() {
    const html = document.documentElement;
    return html.getAttribute('data-theme') === 'dark';
  }

  function syncThemeFilter() {
    if (destroyed) return;
    const dark = isDarkMode();
    const vFilter = dark ? 'brightness(0.82) contrast(1.04)' : 'brightness(0.96)';
    loopVideo.style.setProperty('filter', vFilter, 'important');
    introVideo.style.setProperty('filter', vFilter, 'important');
    scrim.style.setProperty(
      'background',
      dark
        ? 'linear-gradient(108deg, rgba(4, 14, 38, 0.50) 0%, rgba(4, 14, 38, 0.24) 36%, rgba(4, 14, 38, 0.08) 68%, rgba(4, 14, 38, 0.20) 100%)'
        : 'linear-gradient(108deg, rgba(220, 238, 255, 0.22) 0%, rgba(220, 238, 255, 0.05) 50%, rgba(220, 238, 255, 0.12) 100%)',
      'important'
    );
    scrim.style.setProperty('opacity', cfg.chatScrim ? '1' : '0', 'important');
    container.style.removeProperty('filter');
    container.style.setProperty('background', dark ? '#040D22' : '#DCEBFA', 'important');
  }

  function computeLunarPhase(date) {
    const d = date || new Date();
    const synodic = 29.53058867;
    const daysSince = (d.getTime() - Date.UTC(2000, 0, 6, 18, 14, 0)) / 86400000;
    const phase = (((daysSince % synodic) + synodic) % synodic) / synodic;
    let label = 'HALF MOON';
    if (phase < 0.04 || phase >= 0.96) label = 'NEW MOON';
    else if (phase < 0.21) label = 'WAXING';
    else if (phase < 0.29) label = 'HALF MOON';
    else if (phase < 0.46) label = 'GIBBOUS';
    else if (phase < 0.54) label = 'FULL MOON';
    else if (phase < 0.71) label = 'WANING';
    else if (phase < 0.79) label = 'HALF MOON';
    else label = 'CRESCENT';
    const shiftPct = phase <= 0.5 ? -Math.round(phase * 2 * 100) : Math.round((1 - phase) * 2 * 100);
    return { phase, label, shiftPct };
  }

  function updateMoonHudContent() {
    const now = new Date();
    const weekdays = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    const mm = String(now.getMonth() + 1);
    const dd = String(now.getDate());
    const lunar = computeLunarPhase(now);
    const dateStr = mm + '/' + dd + ' · ' + weekdays[now.getDay()];
    const subStr = state.streaming ? 'DARK HOUR · SYNC' : lunar.label + ' · READY';
    if (moonDateEl.textContent !== dateStr) moonDateEl.textContent = dateStr;
    if (moonSubEl.textContent !== subStr) moonSubEl.textContent = subStr;
    if (moonShadowEl) {
      if (lunar.label === 'FULL MOON') moonShadowEl.style.transform = 'translateX(120%)';
      else if (lunar.label === 'NEW MOON') moonShadowEl.style.transform = 'translateX(0%)';
      else moonShadowEl.style.transform = 'translateX(' + lunar.shiftPct + '%)';
    }
    state.moonText = dateStr + ' | ' + subStr;
  }

  function syncStreamingState() {
    if (destroyed) return;
    const composer = document.querySelectorAll('[data-codex-composer-root] button[aria-label]');
    const streaming = [...composer].some(button => visible(button) && !button.disabled &&
      /^(?:stop(?: (?:generating|generation|response|task))?|停止(?:生成|応答|任务|回覆)?|停止する|中止|生成を停止|応答を停止|中断|interrupt(?: response| task)?)$/i.test(button.getAttribute('aria-label').trim()));
    const html = document.documentElement;
    if (streaming !== state.streaming) {
      state.streaming = streaming;
      html.classList.toggle('p3r-streaming', streaming);
      updateMoonHudContent();
    }
    const responses = [...document.querySelectorAll(RESPONSE_SELECTOR)];
    for (const previous of cards.keys()) {
      if (!previous.isConnected || !responses.includes(previous)) {
        previous.removeAttribute('data-p3r-response');
        previous.removeAttribute('data-p3r-live');
        cards.delete(previous);
      }
    }
    const lastTurn = [...document.querySelectorAll('[data-rail-chat-transcript] [data-virtualized-turn]')].at(-1);
    const content = responses.filter(response => {
      const hasContent = Boolean(response.textContent.trim() ||
        response.querySelector('img[src], video[src], canvas, svg[role="img"], iframe, table'));
      if (cards.get(response) !== hasContent) {
        response.toggleAttribute('data-p3r-response', hasContent);
        cards.set(response, hasContent);
      }
      return hasContent;
    });
    const lastReply = content.at(-1);
    const live = streaming && lastReply && (!lastTurn || lastTurn.contains(lastReply)) ? lastReply : null;
    for (const response of responses) {
      if (response === live) {
        if (!response.hasAttribute('data-p3r-live')) response.setAttribute('data-p3r-live', 'true');
      } else response.removeAttribute('data-p3r-live');
    }
  }

  function syncConfigToDom() {
    if (destroyed) return;
    const html = document.documentElement;
    html.classList.toggle('p3r-wm-on', !!cfg.watermark);
    html.classList.toggle('p3r-moon-on', !!cfg.moonHud);
    html.classList.toggle('p3r-btn-fx', !!cfg.btnFx);
    html.classList.toggle('p3r-peek', !!cfg.peek);
    html.classList.toggle('p3r-sidebar-glass-off', !cfg.sidebarGlass);

    html.style.setProperty('--p3r-card-alpha', cfg.panelAlpha.toFixed(2));
    html.style.setProperty('--p3r-card-blur', cfg.blurPx + 'px');
    const sbAlpha = Math.max(0.28, Math.min(0.92, cfg.panelAlpha + 0.12));
    html.style.setProperty('--p3r-sidebar-alpha', sbAlpha.toFixed(2));
    html.style.setProperty('--p3r-sidebar-blur', (cfg.sidebarGlass ? cfg.blurPx : 0) + 'px');

    chkVideo.checked = !!cfg.videoEnabled;
    chkScrim.checked = !!cfg.chatScrim;
    chkSidebarGlass.checked = !!cfg.sidebarGlass;
    chkBtnFx.checked = !!cfg.btnFx;
    chkBtnSfx.checked = !!cfg.btnSfx;
    chkWatermark.checked = !!cfg.watermark;
    chkMoon.checked = !!cfg.moonHud;
    chkHidePill.checked = cfg.hidePill;
    dock.classList.toggle('p3r-pill-hidden', cfg.hidePill);
    if (pillEl.hidden !== cfg.hidePill) pillEl.hidden = cfg.hidePill;
    const hideRecall = !cfg.hidePill || cfg.peek;
    if (recallEl.hidden !== hideRecall) recallEl.hidden = hideRecall;
    const hideMoon = !cfg.moonHud || cfg.peek;
    if (moonEl.hidden !== hideMoon) {
      moonEl.hidden = hideMoon;
      if (!hideMoon) positionMoonWidget();
    }
    rngAlpha.value = String(cfg.panelAlpha);
    rngBlur.value = String(cfg.blurPx);
    alphaValEl.textContent = Math.round(cfg.panelAlpha * 100) + '%';
    blurValEl.textContent = cfg.blurPx + 'px';

    const peekSpan = btnPeek.querySelector('span');
    if (peekSpan) peekSpan.textContent = cfg.peek ? '退出预览' : '全景预览';

    syncThemeFilter();
    syncVideoPlayback();
  }

  // --------------------------------------------------------------------------
  // 7. Viewport Positioning & Widget Dragging
  // --------------------------------------------------------------------------
  function clampCoords(left, top, w, h) {
    const minTop = TITLE_OFFSET + 4;
    const maxL = Math.max(4, window.innerWidth - w - 6);
    const maxT = Math.max(minTop, window.innerHeight - h - 6);
    return {
      left: Math.round(Math.max(4, Math.min(maxL, left))),
      top: Math.round(Math.max(minTop, Math.min(maxT, top)))
    };
  }

  function applyDockPopupDirection(left, top) {
    const pW = 74;
    const pH = 78;
    const cardW = 288;
    const cardH = Math.min(460, window.innerHeight - 108);
    const openDown = top + pH + 8 + cardH <= window.innerHeight - 8 || top < window.innerHeight * 0.45;
    const openLeftSide = left + pW - cardW < 8;
    dock.classList.toggle('p3r-dock-bottom', !openDown);
    dock.classList.toggle('p3r-dock-left', openLeftSide);
  }

  function positionDockWidget() {
    if (destroyed || !dock.isConnected) return;
    if (customPos.dock) {
      const c = clampCoords(customPos.dock.left, customPos.dock.top, 74, 78);
      dock.style.setProperty('left', c.left + 'px', 'important');
      dock.style.setProperty('top', c.top + 'px', 'important');
      dock.style.setProperty('right', 'auto', 'important');
      applyDockPopupDirection(c.left, c.top);
    } else {
      const header = document.querySelector('[data-app-shell-titlebar]')?.getBoundingClientRect();
      const dockTop = Math.max(78, Math.round((header?.bottom || 0) + 6));
      dock.style.removeProperty('left');
      dock.style.setProperty('top', dockTop + 'px', 'important');
      dock.style.setProperty('right', '20px', 'important');
      applyDockPopupDirection(window.innerWidth - 20 - 74, dockTop);
    }
  }

  function titleControls() {
    return [...document.querySelectorAll('[data-app-shell-titlebar] [data-control-group]')]
      .filter(visible).map(element => element.getBoundingClientRect());
  }

  function moonCoords(left, top, width, height, controls = titleControls()) {
    if (controls.some(rect => top < rect.bottom && top + height > rect.top &&
      left < rect.right && left + width > rect.left)) {
      const before = Math.min(...controls.map(rect => rect.left)) - width - 12;
      if (before >= 4) left = before;
      else top = Math.max(...controls.map(rect => rect.bottom)) + 5;
    }
    return clampCoords(left, top, width, height);
  }

  function positionMoonWidget() {
    if (destroyed || !moonEl.isConnected) return;
    const { width = 136, height = 30 } = moonEl.getBoundingClientRect();
    const controls = titleControls();
    const header = document.querySelector('[data-app-shell-titlebar]')?.getBoundingClientRect();
    const left = controls.length ? Math.min(...controls.map(rect => rect.left)) - (width || 136) - 12 :
      window.innerWidth - 112 - (width || 136);
    const top = header ? header.top + (header.height - (height || 30)) / 2 : 35;
    const pos = customPos.moon || { left, top };
    const c = moonCoords(pos.left, pos.top, width || 136, height || 30, controls);
    moonEl.style.setProperty('left', c.left + 'px', 'important');
    moonEl.style.setProperty('top', c.top + 'px', 'important');
    moonEl.style.setProperty('right', 'auto', 'important');
  }

  function makeWidgetDraggable(handleEl, targetEl, posKey, onTap) {
    let dragging = false;
    let moved = false;
    let pointerId = null;
    let startX = 0;
    let startY = 0;
    let origLeft = 0;
    let origTop = 0;

    function finishDrag() {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      targetEl.classList.remove('p3r-dragging');
      dragging = false;
      pointerId = null;
    }

    function onMove(ev) {
      if (!dragging || ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      if (!moved) {
        moved = true;
        targetEl.classList.add('p3r-dragging');
      }
      const r = targetEl.getBoundingClientRect();
      const fit = posKey === 'moon' ? moonCoords : clampCoords;
      const c = fit(origLeft + dx, origTop + dy, r.width || 74, r.height || 32);
      targetEl.style.setProperty('left', c.left + 'px', 'important');
      targetEl.style.setProperty('top', c.top + 'px', 'important');
      targetEl.style.setProperty('right', 'auto', 'important');
      customPos[posKey] = c;
      if (posKey === 'dock') applyDockPopupDirection(c.left, c.top);
    }

    function onUp(ev) {
      if (!dragging || (ev && ev.pointerId !== undefined && ev.pointerId !== pointerId)) return;
      const wasMoved = moved;
      finishDrag();
      if (wasMoved) {
        saveCustomPos();
      } else if (typeof onTap === 'function') {
        onTap();
      }
    }

    function onDown(ev) {
      if (ev.button !== 0 || destroyed) return;
      ev.preventDefault();
      ev.stopPropagation();
      if (typeof activeDragCancel === 'function') activeDragCancel();
      activeDragCancel = finishDrag;
      const r = targetEl.getBoundingClientRect();
      dragging = true;
      moved = false;
      pointerId = ev.pointerId;
      startX = ev.clientX;
      startY = ev.clientY;
      origLeft = r.left;
      origTop = r.top;
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);
    }

    handleEl.addEventListener('pointerdown', onDown);
    return () => {
      finishDrag();
      handleEl.removeEventListener('pointerdown', onDown);
    };
  }

  let focusBeforeRecall = null;

  function setDockExpanded(open) {
    const restoreFocus = !open && cardEl.contains(document.activeElement);
    dockOpen = !!open;
    state.dockOpen = dockOpen;
    cardEl.classList.toggle('open', dockOpen);
    pillEl.classList.toggle('p3r-open', dockOpen);
    pillEl.setAttribute('aria-expanded', dockOpen ? 'true' : 'false');
    recallEl.setAttribute('aria-expanded', dockOpen ? 'true' : 'false');
    if (dockOpen) {
      positionDockWidget();
    } else {
      if (restoreFocus && focusBeforeRecall?.isConnected) focusBeforeRecall.focus({ preventScroll: true });
      focusBeforeRecall = null;
    }
  }

  // --------------------------------------------------------------------------
  // 8. Readiness, Bounding, Splash Gating & Video Handoff
  // --------------------------------------------------------------------------
  function visible(el) {
    if (!el?.getClientRects().length || el.closest('[hidden], [inert]')) return false;
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  }

  function isAppReady() {
    return Boolean(activeMain()) && [...document.querySelectorAll(READY_SELECTOR)].some(visible);
  }

  function activeMain() {
    return [...document.querySelectorAll(MAIN_SELECTOR)].find(visible);
  }

  function updateDims() {
    const main = activeMain();
    if (main !== measuredMain && resizeObserver) {
      resizeObserver.disconnect();
      if (main) resizeObserver.observe(main);
      measuredMain = main;
    }
    const box = main?.getBoundingClientRect();
    const left = box ? Math.max(0, Math.round(box.left)) : 0;
    const top = box ? Math.max(TITLE_OFFSET, Math.round(box.top)) : TITLE_OFFSET;
    const w = Math.max(1, window.innerWidth - left);
    const h = Math.max(1, window.innerHeight - top);
    [container, watermark].forEach((el) => {
      el.style.setProperty('left', left + 'px', 'important');
      el.style.setProperty('top', top + 'px', 'important');
      el.style.setProperty('width', w + 'px', 'important');
      el.style.setProperty('height', h + 'px', 'important');
    });
    state.width = w;
    state.height = h;
    state.left = left;
    positionDockWidget();
    positionMoonWidget();
  }

  function showVideo(show) {
    const visibility = show ? 'visible' : 'hidden';
    const opacity = show ? '1' : '0';
    if (container.style.visibility !== visibility) container.style.setProperty('visibility', visibility, 'important');
    if (container.style.opacity !== opacity) container.style.setProperty('opacity', opacity, 'important');
  }

  function startFallback() {
    if (fallback || fallbackPending || !mountFallback) return;
    fallbackPending = true;
    mountFallback(container, controls.signal).then(instance => {
      if (destroyed || !cfg.videoEnabled || !revealed || !loopFailed) {
        instance.cleanup();
        return;
      }
      fallback = instance;
      state.mode = instance.mode;
      introVideo.style.visibility = 'hidden';
      loopVideo.style.visibility = 'hidden';
      showVideo(true);
    }).catch(() => {}).finally(() => { fallbackPending = false; });
  }

  function requestVideos() {
    if (videosRequested) return;
    videosRequested = true;
    const assign = (video, filename, failed) => {
      if (video.getAttribute('src')) return;
      media.open(filename).then(url => {
        if (destroyed) return;
        video.src = url;
        video.load();
        syncVideoPlayback();
      }).catch(error => {
        if (!destroyed) failed(error.message);
      });
    };
    assign(introVideo, 'p3_intro.webm', onIntroError);
    assign(loopVideo, 'p3_loop.webm', onLoopError);
  }

  function completeHandoff() {
    handedOff = true;
    state.mode = 'video-loop';
    state.loaded = true;
    showVideo(true);
    introVideo.style.setProperty('opacity', '0', 'important');
    if (handoffPauseTimer) clearTimeout(handoffPauseTimer);
    handoffPauseTimer = setTimeout(() => {
      handoffPauseTimer = 0;
      if (!destroyed && handedOff) introVideo.pause();
    }, 260);
  }

  function syncVideoPlayback() {
    if (destroyed) return;
    if (!cfg.videoEnabled || !revealed || document.hidden) {
      if (!cfg.videoEnabled || !revealed) showVideo(false);
      introVideo.pause();
      loopVideo.pause();
      if (!cfg.videoEnabled || !revealed) {
        fallback?.cleanup();
        fallback = null;
      }
      return;
    }
    requestVideos();
    if (loopFailed && (introFailed || introVideo.ended || handedOff)) {
      startFallback();
      return;
    }
    if ((desiredLoop || introFailed || handedOff) && loopVideo.getAttribute('src') && !loopFailed) {
      if (handedOff && loopVideo.readyState >= 2) showVideo(true);
      if (startingLoop || (handedOff && !loopVideo.paused)) return;
      startingLoop = true;
      const generation = playGeneration;
      loopVideo.play().then(() => {
        if (!destroyed && generation === playGeneration && cfg.videoEnabled && revealed && !document.hidden) {
          if (handedOff) showVideo(true);
          else completeHandoff();
        }
      }).catch(() => {}).finally(() => { startingLoop = false; });
      return;
    }
    if (introVideo.getAttribute('src') && !introFailed && !introVideo.ended) {
      state.mode = 'video-intro';
      if (introVideo.readyState >= 2) showVideo(true);
      if (introVideo.paused) introVideo.play().catch(() => {});
    }
  }

  function handoffToLoop() {
    if (destroyed || handedOff || desiredLoop) return;
    desiredLoop = true;
    syncVideoPlayback();
  }

  function replayIntro() {
    if (destroyed) return;
    if (introFailed || loopFailed) {
      if (introFailed) introVideo.removeAttribute('src');
      if (loopFailed) loopVideo.removeAttribute('src');
      introFailed = false;
      loopFailed = false;
      videosRequested = false;
      state.error = '';
    }
    fallback?.cleanup();
    fallback = null;
    introVideo.style.removeProperty('visibility');
    loopVideo.style.removeProperty('visibility');
    if (handoffPauseTimer) {
      clearTimeout(handoffPauseTimer);
      handoffPauseTimer = 0;
    }
    if (introFrame) {
      introVideo.cancelVideoFrameCallback(introFrame);
      introFrame = 0;
    }
    playGeneration++;
    desiredLoop = false;
    handedOff = false;
    state.mode = 'video-intro';
    loopVideo.pause();
    introVideo.style.setProperty('opacity', '1', 'important');
    introVideo.currentTime = 0;
    loopVideo.currentTime = 0;
    if (!cfg.videoEnabled) {
      cfg.videoEnabled = true;
      saveCfg();
    }
    syncConfigToDom();
    watchIntroFrames();
  }

  function startIntroAndReveal() {
    if (destroyed || revealed || !isAppReady()) return;
    if (revealRaf) return;
    revealRaf = requestAnimationFrame(() => {
      revealRaf = 0;
      if (destroyed || revealed || !isAppReady()) return;
      revealed = true;
      state.revealed = true;
      document.documentElement.classList.add('p3r-ready');
      updateDims();
      syncConfigToDom();
    });
  }

  function syncVisibility() {
    if (destroyed) return;
    syncRecentList();
    const ready = isAppReady();
    state.ready = ready;
    if (!ready) {
      document.documentElement.classList.remove('p3r-ready');
      if (revealRaf) { cancelAnimationFrame(revealRaf); revealRaf = 0; }
      if (revealed) {
        revealed = false;
        state.revealed = false;
        syncVideoPlayback();
      }
      return;
    }
    updateDims();
    if (!revealed) startIntroAndReveal();
    syncStreamingState();
  }

  function recentRowKeys() {
    return [...recentList.querySelectorAll('[data-app-action-sidebar-thread-row], [data-sidebar-archive-chatgpt-id]')]
      .map(row => row.getAttribute('data-app-action-sidebar-thread-id') ?? row.getAttribute('data-sidebar-archive-chatgpt-id') ?? row);
  }

  function observeRecentPagination(records) {
    const keys = recentRowKeys();
    if (keys.length !== recentRows.length || keys.some((key, index) => key !== recentRows[index])) {
      recentRows = keys;
      recentAttempts = 0;
      recentList.removeAttribute(recentGuard);
      return;
    }
    if (recentList.hasAttribute(recentGuard)) return;
    const footer = recentList.lastElementChild;
    if (!footer?.matches('[role="listitem"]') || footer.querySelector('[data-app-action-sidebar-thread-row], [data-sidebar-archive-chatgpt-id]')) return;
    const spinner = footer.querySelector(':scope > .flex.w-full.justify-center.py-3 > [data-loading-indicator]');
    if (!spinner || !records.some(record => [...record.addedNodes].some(node => node === spinner || node.contains(spinner)))) return;
    const now = performance.now();
    recentAttempts = now - recentAttemptAt > 1800 ? 1 : recentAttempts + 1;
    recentAttemptAt = now;
    // A visible sentinel that stays eligible otherwise keeps fetching the same page.
    if (recentAttempts >= 3) recentList.setAttribute(recentGuard, '');
  }

  function syncRecentList() {
    const next = document.querySelector(recentListSelector);
    if (next === recentList) return;
    recentObserver?.disconnect();
    recentList?.removeAttribute(recentGuard);
    recentList = next;
    recentAttempts = 0;
    recentAttemptAt = 0;
    if (!recentList) return;
    recentRows = recentRowKeys();
    recentObserver ??= new MutationObserver(observeRecentPagination);
    recentObserver.observe(recentList, { childList: true, subtree: true });
  }

  function retryRecentPagination(event) {
    if (!event.isTrusted || !recentList?.hasAttribute(recentGuard) ||
        !event.target.closest?.('aside[data-app-shell-left-panel-appearance]') ||
        performance.now() - recentAttemptAt < 800) return;
    if (event.type === 'wheel' ? event.deltaY <= 0 : !['End', 'PageDown'].includes(event.key)) return;
    recentAttemptAt = performance.now();
    recentList.removeAttribute(recentGuard);
  }

  function scheduleDomSync(records) {
    if (destroyed || domSyncRaf) return;
    if (Array.isArray(records) && records.every(record =>
      (record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement)?.closest(OWNED_SELECTOR))) return;
    domSyncRaf = requestAnimationFrame(() => {
      domSyncRaf = 0;
      syncVisibility();
    });
  }

  function ensureMounted() {
    if (destroyed) return;
    if (!document.body) {
      if (!mountTimer) {
        mountTimer = setTimeout(() => {
          mountTimer = 0;
          ensureMounted();
        }, 100);
      }
      return;
    }
    if (!sheet.isConnected) (document.head || document.documentElement).append(sheet);
    if (!container.isConnected) {
      if (document.body.firstChild) document.body.insertBefore(container, document.body.firstChild);
      else document.body.appendChild(container);
    }
    if (!watermark.isConnected) {
      container.insertAdjacentElement('afterend', watermark);
    }
    if (!moonEl.isConnected) document.body.appendChild(moonEl);
    if (!dock.isConnected) document.body.appendChild(dock);
    if (!fxLayer.isConnected) document.body.appendChild(fxLayer);

    if (!resizeObserver && typeof ResizeObserver === 'function') resizeObserver = new ResizeObserver(scheduleDomSync);
    if (!readyObserver && typeof MutationObserver === 'function' && document.documentElement) {
      readyObserver = new MutationObserver(scheduleDomSync);
      readyObserver.observe(document.documentElement, {
        childList: true, subtree: true, characterData: true, attributes: true,
        attributeFilter: ['aria-label', 'aria-hidden', 'hidden', 'inert']
      });
    }
    if (!themeObserver && typeof MutationObserver === 'function' && document.documentElement) {
      themeObserver = new MutationObserver(syncThemeFilter);
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    }
    updateMoonHudContent();
    syncConfigToDom();
    updateDims();
    syncVisibility();
  }

  // --------------------------------------------------------------------------
  // 9. Wire Controls & Event Listeners
  // --------------------------------------------------------------------------
  function toggleDock() {
    const next = !dockOpen;
    setDockExpanded(next);
    playP3rTone(next ? 'open' : 'close');
  }
  const cleanupPillDrag = makeWidgetDraggable(pillEl, dock, 'dock', toggleDock);
  const cleanupMoonDrag = makeWidgetDraggable(moonEl, moonEl, 'moon', () => {
    updateMoonHudContent();
    playP3rTone('click');
  });

  function bindSwitch(el, key) {
    el.addEventListener('change', () => {
      cfg[key] = !!el.checked;
      saveCfg();
      syncConfigToDom();
      playP3rTone('toggle');
    }, { signal: controls.signal });
  }
  pillEl.addEventListener('click', event => { if (event.detail === 0) toggleDock(); }, { signal: controls.signal });
  recallEl.addEventListener('click', () => {
    if (dockOpen) return;
    focusBeforeRecall = recallEl;
    toggleDock();
    cardEl.focus({ preventScroll: true });
  }, { signal: controls.signal });
  bindSwitch(chkVideo, 'videoEnabled');
  bindSwitch(chkScrim, 'chatScrim');
  bindSwitch(chkSidebarGlass, 'sidebarGlass');
  bindSwitch(chkBtnFx, 'btnFx');
  bindSwitch(chkBtnSfx, 'btnSfx');
  bindSwitch(chkWatermark, 'watermark');
  bindSwitch(chkMoon, 'moonHud');
  bindSwitch(chkHidePill, 'hidePill');

  rngAlpha.addEventListener('input', () => {
    const v = parseFloat(rngAlpha.value);
    if (Number.isFinite(v)) {
      cfg.panelAlpha = Math.max(0, Math.min(MAX_ALPHA, v));
      saveCfg();
      syncConfigToDom();
    }
  }, { signal: controls.signal });
  rngBlur.addEventListener('input', () => {
    const v = parseInt(rngBlur.value, 10);
    if (Number.isFinite(v)) {
      cfg.blurPx = Math.max(0, Math.min(MAX_BLUR, v));
      saveCfg();
      syncConfigToDom();
    }
  }, { signal: controls.signal });
  btnPeek.addEventListener('click', () => {
    cfg.peek = !cfg.peek;
    syncConfigToDom();
    playP3rTone(cfg.peek ? 'open' : 'close');
  }, { signal: controls.signal });
  btnReplay.addEventListener('click', () => {
    replayIntro();
    playP3rTone('open');
  }, { signal: controls.signal });
  btnResetPos.addEventListener('click', () => {
    customPos = { dock: null, moon: null };
    saveCustomPos();
    positionDockWidget();
    positionMoonWidget();
    playP3rTone('toggle');
  }, { signal: controls.signal });
  btnClose.addEventListener('click', () => {
    setDockExpanded(false);
    playP3rTone('close');
  }, { signal: controls.signal });

  function onIntroLoaded() {
    state.introDur = Number((introVideo.duration || 0).toFixed(2));
    state.loaded = true;
    syncVideoPlayback();
  }
  function onLoopLoaded() {
    state.loopDur = Number((loopVideo.duration || 0).toFixed(2));
    syncVideoPlayback();
  }
  function onIntroTimeUpdate() {
    if (!handedOff && introVideo.duration > 0.5 && introVideo.currentTime >= introVideo.duration - 0.12) {
      handoffToLoop();
    }
  }
  function onIntroEnded() { handoffToLoop(); }
  function onIntroFrame(_now, { mediaTime }) {
    introFrame = 0;
    if (destroyed || desiredLoop || handedOff) return;
    if (introVideo.duration > 0.5 && mediaTime >= introVideo.duration - 0.12) handoffToLoop();
    else watchIntroFrames();
  }
  function watchIntroFrames() {
    if (!introFrame && !desiredLoop && introVideo.requestVideoFrameCallback) {
      introFrame = introVideo.requestVideoFrameCallback(onIntroFrame);
    }
  }
  function onIntroError(reason) {
    introFailed = true;
    state.error = 'intro: ' + (typeof reason === 'string' ? reason : introVideo.error?.code ?? 'playback');
    handoffToLoop();
  }
  function onLoopError(reason) {
    loopFailed = true;
    state.error = 'loop: ' + (typeof reason === 'string' ? reason : loopVideo.error?.code ?? 'playback');
    syncVideoPlayback();
  }
  function onVisibilityChange() {
    if (destroyed || !revealed) return;
    syncVideoPlayback();
  }

  introVideo.addEventListener('loadeddata', onIntroLoaded);
  introVideo.addEventListener('canplay', onIntroLoaded);
  introVideo.addEventListener('timeupdate', onIntroTimeUpdate);
  introVideo.addEventListener('playing', watchIntroFrames);
  introVideo.addEventListener('ended', onIntroEnded);
  introVideo.addEventListener('error', onIntroError);
  loopVideo.addEventListener('loadeddata', onLoopLoaded);
  loopVideo.addEventListener('error', onLoopError);
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('pointerdown', onDocPointerDown, true);
  document.addEventListener('keydown', onDocKeyDown, true);
  window.addEventListener('resize', updateDims);
  document.addEventListener('wheel', retryRecentPagination, { passive: true, signal: controls.signal });
  document.addEventListener('keydown', retryRecentPagination, { signal: controls.signal });

  function cleanup() {
    if (destroyed) return;
    destroyed = true;
    controls.abort();
    if (typeof activeDragCancel === 'function') { try { activeDragCancel(); } catch (_) {} }
    cleanupPillDrag();
    cleanupMoonDrag();
    if (mountTimer) clearTimeout(mountTimer);
    if (revealRaf) cancelAnimationFrame(revealRaf);
    if (domSyncRaf) cancelAnimationFrame(domSyncRaf);
    if (handoffPauseTimer) clearTimeout(handoffPauseTimer);
    if (introFrame) introVideo.cancelVideoFrameCallback(introFrame);
    if (healInterval) clearInterval(healInterval);
    if (moonInterval) clearInterval(moonInterval);
    for (const timer of burstTimers) clearTimeout(timer);
    burstTimers.clear();
    resizeObserver?.disconnect();
    recentObserver?.disconnect();
    recentList?.removeAttribute(recentGuard);
    if (readyObserver) { try { readyObserver.disconnect(); } catch (_) {} readyObserver = null; }
    if (themeObserver) { try { themeObserver.disconnect(); } catch (_) {} themeObserver = null; }
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('pointerdown', onDocPointerDown, true);
    document.removeEventListener('keydown', onDocKeyDown, true);
    window.removeEventListener('resize', updateDims);
    introVideo.removeEventListener('loadeddata', onIntroLoaded);
    introVideo.removeEventListener('canplay', onIntroLoaded);
    introVideo.removeEventListener('timeupdate', onIntroTimeUpdate);
    introVideo.removeEventListener('playing', watchIntroFrames);
    introVideo.removeEventListener('ended', onIntroEnded);
    introVideo.removeEventListener('error', onIntroError);
    loopVideo.removeEventListener('loadeddata', onLoopLoaded);
    loopVideo.removeEventListener('error', onLoopError);
    [introVideo, loopVideo].forEach((v) => {
      try { v.pause(); v.removeAttribute('src'); v.load(); } catch (_) {}
    });
    fallback?.cleanup();
    media.cleanup();
    const html = document.documentElement;
    ['p3r-ready', 'p3r-wm-on', 'p3r-moon-on', 'p3r-btn-fx', 'p3r-peek', 'p3r-streaming', 'p3r-sidebar-glass-off'].forEach((c) => {
      html.classList.remove(c);
    });
    ['--p3r-card-alpha', '--p3r-card-blur', '--p3r-sidebar-alpha', '--p3r-sidebar-blur'].forEach((p) => {
      html.style.removeProperty(p);
    });
    for (const response of cards.keys()) {
      response.removeAttribute('data-p3r-response');
      response.removeAttribute('data-p3r-live');
    }
    cards.clear();
    [container, watermark, dock, moonEl, fxLayer, sheet].forEach((el) => {
      if (el && el.parentNode) el.parentNode.removeChild(el);
    });
    if (audioCtx && typeof audioCtx.close === 'function') {
      void audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    if (window.__codexP3r?.token === token) {
      html.removeAttribute('data-codex-p3r');
      delete window.__codexP3r;
    }
  }

  function info() {
    return {
      ...state, signature: true, token, active: !destroyed, mounted: container.isConnected &&
        watermark.isConnected && dock.isConnected && moonEl.isConnected && fxLayer.isConnected && sheet.isConnected,
      layers: document.querySelectorAll('[data-codex-p3r-wallpaper]').length,
      styles: document.querySelectorAll('style[data-codex-p3r-style]').length,
      intro: { time: introVideo.currentTime, playing: !introVideo.paused && !introVideo.ended, width: introVideo.videoWidth, height: introVideo.videoHeight },
      loop: { time: loopVideo.currentTime, playing: !loopVideo.paused && !loopVideo.ended, width: loopVideo.videoWidth, height: loopVideo.videoHeight }
    };
  }

  window.__codexP3rPending?.abort();
  window.__codexP3r?.cleanup();
  window.__codexP3r = { token, info, cleanup };
  document.documentElement.setAttribute('data-codex-p3r', token);
  try {
    ensureMounted();
    moonInterval = setInterval(() => {
      if (cfg.moonHud && !document.hidden) updateMoonHudContent();
    }, 60000);
    healInterval = setInterval(() => {
      if (!info().mounted) ensureMounted();
      else {
        syncVisibility();
        syncVideoPlayback();
      }
    }, 1000);
    return info();
  } catch (error) {
    cleanup();
    throw error;
  }
}
