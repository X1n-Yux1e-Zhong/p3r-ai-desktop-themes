/* ==========================================================================
   Persona 3 Reload (P3R) 4K60 Video Live Wallpaper + Reload Signature HUD
   - Plays falling-into-water intro (p3_intro.webm) -> seamless underwater loop (p3_loop.webm)
   - Splash-screen gated, lossless cleanup, MIT HUD/FX adapted from ytsu-ki/dsh-p3r-ui
   ========================================================================== */
(function () {
  if (
    window.self !== window.top ||
    location.protocol === 'plugin:' ||
    location.protocol === 'data:' ||
    location.protocol === 'devtools:'
  ) {
    return;
  }

  if (typeof window.__ag_p3r_wp_cleanup === 'function') {
    try { window.__ag_p3r_wp_cleanup(); } catch (_) {}
  }
  document.querySelectorAll('#ag-p3r-live-wallpaper, #ag-p3r-watermark, #ag-p3r-dock, #ag-p3r-moon, #ag-p3r-fx-layer').forEach((el) => {
    if (el && el.parentNode) el.parentNode.removeChild(el);
  });

  const BASE_URL = 'http://127.0.0.1:47319';
  const TITLE_OFFSET = 30;
  const CFG_KEY = 'ag_p3r_reload_cfg_v1';
  const POS_KEY = 'ag_p3r_reload_pos_v1';
  const MAX_ALPHA = 0.92;
  const MAX_BLUR = 24;
  const READY_SELECTOR =
    '[data-main-content-body="true"], [data-testid="conversation-view"], [data-testid="home-greeting"], [data-testid="home-splash-content"], [data-testid="conversation-list-sidebar"], [data-testid="project-selector-trigger"]';

  const DEFAULT_CFG = {
    videoEnabled: true,
    chatScrim: true,
    sidebarGlass: true,
    watermark: true,
    moonHud: true,
    btnFx: true,
    btnSfx: false,
    hideDock: false,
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
        ['videoEnabled', 'chatScrim', 'sidebarGlass', 'watermark', 'moonHud', 'btnFx', 'btnSfx', 'hideDock'].forEach((k) => {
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

  // ---------- 落盘持久化（跨重启，靠固定端口 47319 的 media server） ----------
  // Antigravity 每次重启都会换渲染页的随机端口，localStorage 是按 origin 隔离的 —— 换端口就读不到旧抽屉。
  // 所以同一份「要记住的东西」再写一份到本机 media server（p3r-state.json）：
  // 启动先同步读 localStorage（零闪烁），异步把服务端那份并进来；用户已经动过手就绝不覆盖他。
  const STATE_URL = BASE_URL + '/state?client=antigravity';
  const BOOL_KEYS = Object.keys(DEFAULT_CFG).filter((k) => typeof DEFAULT_CFG[k] === 'boolean' && k !== 'peek');
  let stateDirty = false;        // 用户这次已经动过手 → 不许拿服务端旧值盖回去
  let stateApplyStarted = false;
  let statePushTimer = 0;

  function persistableCfg() {
    const out = { ...cfg };
    delete out.peek;
    return out;
  }

  function applyServerCfg(parsed) {
    if (!parsed || typeof parsed !== 'object') return false;
    let touched = false;
    BOOL_KEYS.forEach((k) => {
      if (typeof parsed[k] === 'boolean' && cfg[k] !== parsed[k]) { cfg[k] = parsed[k]; touched = true; }
    });
    if (typeof parsed.panelAlpha === 'number' && Number.isFinite(parsed.panelAlpha)) {
      const v = Math.max(0, Math.min(MAX_ALPHA, parsed.panelAlpha));
      if (cfg.panelAlpha !== v) { cfg.panelAlpha = v; touched = true; }
    }
    if (typeof parsed.blurPx === 'number' && Number.isFinite(parsed.blurPx)) {
      const v = Math.max(0, Math.min(MAX_BLUR, Math.round(parsed.blurPx)));
      if (cfg.blurPx !== v) { cfg.blurPx = v; touched = true; }
    }
    return touched;
  }

  function applyServerPos(p) {
    if (!p || typeof p !== 'object') return false;
    let touched = false;
    ['dock', 'moon'].forEach((slot) => {
      const v = p[slot];
      if (!v || typeof v.left !== 'number' || typeof v.top !== 'number') return;
      const next = { left: Math.round(v.left), top: Math.round(v.top) };
      const cur = customPos[slot];
      if (!cur || cur.left !== next.left || cur.top !== next.top) { customPos[slot] = next; touched = true; }
    });
    return touched;
  }

  function refreshUiFromCfg() {
    try {
      if (typeof syncConfigToDom === 'function') syncConfigToDom();
      if (typeof positionDockWidget === 'function') positionDockWidget();
      if (typeof positionMoonWidget === 'function') positionMoonWidget();
      if (typeof updateEdgeTab === 'function') updateEdgeTab();
    } catch (_) {}
  }

  function pushStateNow() {
    try {
      if (typeof fetch !== 'function') return;
      fetch(STATE_URL, {
        method: 'POST',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cfg: persistableCfg(), pos: customPos })
      }).catch(() => {});
    } catch (_) {}
  }

  function scheduleStatePush() {
    if (statePushTimer) clearTimeout(statePushTimer);
    statePushTimer = setTimeout(() => { statePushTimer = 0; pushStateNow(); }, 150);
  }

  // 竞态规则：只要用户在异步结果回来之前动过手（stateDirty），就以用户为准，
  // 把用户这份推上去 —— 绝不让一个迟到的旧响应把刚点过的设置吞掉。
  function syncStateFromServer() {
    if (typeof fetch !== 'function') return;
    let req;
    try { req = fetch(STATE_URL, { cache: 'no-store' }); } catch (_) { return; }
    req
      .then((r) => (r && r.ok ? r.json() : null))
      .then((payload) => {
        if (stateApplyStarted) return;
        stateApplyStarted = true;
        const data = payload && payload.ok ? payload.data : null;
        if (!data || typeof data !== 'object') return;
        if (stateDirty) { scheduleStatePush(); return; }
        const cfgTouched = applyServerCfg(data.cfg);
        const posTouched = applyServerPos(data.pos);
        if (!cfgTouched && !posTouched) return;
        try { localStorage.setItem(CFG_KEY, JSON.stringify(persistableCfg())); } catch (_) {}
        try { localStorage.setItem(POS_KEY, JSON.stringify(customPos)); } catch (_) {}
        refreshUiFromCfg();
      })
      .catch(() => {});
  }

  function saveCfg() {
    try {
      const { peek, ...persist } = cfg;
      localStorage.setItem(CFG_KEY, JSON.stringify(persist));
    } catch (_) {}
    stateDirty = true;
    scheduleStatePush();
  }

  function saveCustomPos() {
    try {
      localStorage.setItem(POS_KEY, JSON.stringify(customPos));
    } catch (_) {}
    stateDirty = true;
    scheduleStatePush();
  }

  syncStateFromServer();

  let destroyed = false;
  let revealed = false;
  let handedOff = false;
  let dockOpen = false;
  let audioCtx = null;
  let mountTimer = 0;
  let revealRaf = 0;
  let domSyncRaf = 0;
  let handoffPauseTimer = 0;
  let healInterval = 0;
  let moonInterval = 0;
  let readyObserver = null;
  let themeObserver = null;
  let activeDragCancel = null;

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
  window.__ag_p3r_wp_state = state;

  // --------------------------------------------------------------------------
  // 1. 4K60 Dual-Video Live Wallpaper Stage
  // --------------------------------------------------------------------------
  const container = document.createElement('div');
  container.id = 'ag-p3r-live-wallpaper';
  container.style.cssText = [
    'position: fixed',
    'left: 0',
    'top: ' + TITLE_OFFSET + 'px',
    'width: 100vw',
    'height: calc(100vh - ' + TITLE_OFFSET + 'px)',
    'z-index: 0',
    'pointer-events: none',
    'overflow: hidden',
    'background: #040D22',
    'display: block',
    'visibility: hidden',
    'opacity: 0',
    'transition: opacity 0.55s cubic-bezier(0.22, 1, 0.36, 1)'
  ].join(' !important;') + ' !important;';

  function createVideo(url, zIdx, loop) {
    const v = document.createElement('video');
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    v.loop = !!loop;
    v.preload = 'auto';
    v.crossOrigin = 'anonymous';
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
    v.src = url;
    return v;
  }

  const loopVideo = createVideo(BASE_URL + '/p3_loop.webm', 1, true);
  const introVideo = createVideo(BASE_URL + '/p3_intro.webm', 2, false);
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
    '<div id="ag-p3r-card">' +
    '  <div class="ag-p3r-card-head"><span>P3R // RELOAD</span><span class="ag-p3r-card-tag"><span>TACTICS</span></span></div>' +
    switchRowHtml('动态视频背景', 'ag-p3r-chk-video') +
    switchRowHtml('护眼深蓝衬底', 'ag-p3r-chk-scrim') +
    switchRowHtml('侧边栏毛玻璃', 'ag-p3r-chk-sidebar-glass') +
    switchRowHtml('按键点击动效', 'ag-p3r-chk-btn-fx') +
    switchRowHtml('按键合成音效', 'ag-p3r-chk-btn-sfx') +
    switchRowHtml('RELOAD 建筑水印', 'ag-p3r-chk-watermark') +
    switchRowHtml('月相与状态 HUD', 'ag-p3r-chk-moon') +
    switchRowHtml('隐藏校徽悬浮球', 'ag-p3r-chk-hide-dock') +
    '  <div class="ag-p3r-row-hint">快捷键 Alt+Shift+P 或贴右缘唤出</div>' +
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
  const chkVideo = dock.querySelector('#ag-p3r-chk-video');
  const chkScrim = dock.querySelector('#ag-p3r-chk-scrim');
  const chkSidebarGlass = dock.querySelector('#ag-p3r-chk-sidebar-glass');
  const chkBtnFx = dock.querySelector('#ag-p3r-chk-btn-fx');
  const chkBtnSfx = dock.querySelector('#ag-p3r-chk-btn-sfx');
  const chkWatermark = dock.querySelector('#ag-p3r-chk-watermark');
  const chkMoon = dock.querySelector('#ag-p3r-chk-moon');
  const chkHideDock = dock.querySelector('#ag-p3r-chk-hide-dock');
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

  /* DOCK_RECALL_1207：校徽隐身后的右缘召回拉片（平时 6px 隐形热区） */
  const edgeTab = document.createElement('div');
  edgeTab.id = 'ag-p3r-edge-tab';
  edgeTab.className = 'notranslate';
  edgeTab.setAttribute('translate', 'no');
  edgeTab.setAttribute('role', 'button');
  edgeTab.setAttribute('aria-label', '召唤 P3R TACTICS 面板（Alt+Shift+P）');
  edgeTab.innerHTML = '<span class="ag-p3r-edge-tab-mark">P3R</span>';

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
        'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable="true"], pre, .monaco-editor'
      )
    );
  }

  function resolveFxTarget(node) {
    if (!node || typeof node.closest !== 'function') return null;
    if (isEditableInput(node)) return null;
    if (node.closest('#ag-p3r-live-wallpaper, #ag-p3r-watermark, #ag-p3r-fx-layer')) return null;
    const el = node.closest('button, a, [role="button"], [role="tab"], [role="menuitem"], .agy-sidebar-row, .ag-p3r-row, #ag-p3r-pill, #ag-p3r-moon');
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
    setTimeout(() => {
      if (burst.parentNode) burst.parentNode.removeChild(burst);
    }, 340);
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
    if (cfg.btnSfx && !t.closest('#ag-p3r-pill, #ag-p3r-card')) {
      playP3rTone('click');
    }
  }

  function onDocKeyDown(e) {
    if (destroyed) return;
    const isP = e.code === 'KeyP' || (typeof e.key === 'string' && e.key.toLowerCase() === 'p');
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && isP) {
      e.preventDefault();
      e.stopPropagation();
      toggleCardByRecall();
      return;
    }
    if (e.key !== 'Escape') return;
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
    return html.getAttribute('data-ag-theme-mode') === 'dark' || (!!document.body && document.body.classList.contains('dark'));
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
    if (moonDateEl) moonDateEl.textContent = dateStr;
    if (moonSubEl) moonSubEl.textContent = subStr;
    if (moonShadowEl) {
      if (lunar.label === 'FULL MOON') moonShadowEl.style.transform = 'translateX(120%)';
      else if (lunar.label === 'NEW MOON') moonShadowEl.style.transform = 'translateX(0%)';
      else moonShadowEl.style.transform = 'translateX(' + lunar.shiftPct + '%)';
    }
    state.moonText = dateStr + ' | ' + subStr;
  }

  function syncStreamingState() {
    if (destroyed) return;
    const streaming = !!document.querySelector('[data-testid="input-cancel-button"]');
    const html = document.documentElement;
    if (streaming !== state.streaming) {
      state.streaming = streaming;
      html.classList.toggle('p3r-streaming', streaming);
      updateMoonHudContent();
    }
    const prevLive = document.querySelectorAll('[data-testid="agent-response"][data-p3r-live="true"]');
    if (!streaming) {
      prevLive.forEach((el) => el.removeAttribute('data-p3r-live'));
      return;
    }
    const candidates = document.querySelectorAll(
      '[data-main-content-body="true"] [data-testid="agent-response"]:has([data-step-list]:not(:empty), [data-testid="turn-cards-container"]:not(:empty))'
    );
    const target = candidates.length ? candidates[candidates.length - 1] : null;
    prevLive.forEach((el) => {
      if (el !== target) el.removeAttribute('data-p3r-live');
    });
    if (target && target.getAttribute('data-p3r-live') !== 'true') {
      target.setAttribute('data-p3r-live', 'true');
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
    html.classList.toggle('p3r-dock-hidden', !!cfg.hideDock);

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
    chkHideDock.checked = !!cfg.hideDock;
    rngAlpha.value = String(cfg.panelAlpha);
    rngBlur.value = String(cfg.blurPx);
    alphaValEl.textContent = Math.round(cfg.panelAlpha * 100) + '%';
    blurValEl.textContent = cfg.blurPx + 'px';

    const peekSpan = btnPeek.querySelector('span');
    if (peekSpan) peekSpan.textContent = cfg.peek ? '退出预览' : '全景预览';

    syncThemeFilter();
    syncVideoPlayback();
    updateEdgeTab();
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
      dock.style.removeProperty('left');
      dock.style.setProperty('top', '78px', 'important');
      dock.style.setProperty('right', rightSafeInset() + 'px', 'important');
      applyDockPopupDirection(window.innerWidth - rightSafeInset() - 74, 78);
    }
    avoidPane(dock);
  }

  function positionMoonWidget() {
    if (destroyed || !moonEl.isConnected) return;
    if (!visiblePaneRect()) moonEl.style.removeProperty('display');
    if (customPos.moon) {
      const r = moonEl.getBoundingClientRect();
      const c = clampCoords(customPos.moon.left, customPos.moon.top, r.width || 136, r.height || 30);
      moonEl.style.setProperty('left', c.left + 'px', 'important');
      moonEl.style.setProperty('top', c.top + 'px', 'important');
      moonEl.style.setProperty('right', 'auto', 'important');
      avoidPane(moonEl);
      return;
    }
    moonEl.style.removeProperty('left');
    const hdr = document.querySelector('[data-main-content-header="true"]');
    const moreBtn = document.querySelector('[data-testid="titlebar-more-actions"]');
    if (hdr && moreBtn) {
      const hr = hdr.getBoundingClientRect();
      const mr = moreBtn.getBoundingClientRect();
      if (mr.width > 0 && mr.left > hr.left + 160) {
        const rightPx = Math.max(96, Math.round(window.innerWidth - mr.left + 12));
        const topPx = Math.max(TITLE_OFFSET + 3, Math.round(hr.top + (hr.height - (moonEl.offsetHeight || 28)) / 2));
        moonEl.style.setProperty('top', topPx + 'px', 'important');
        moonEl.style.setProperty('right', rightPx + 'px', 'important');
        avoidPane(moonEl);
        return;
      }
    }
    moonEl.style.setProperty('top', '35px', 'important');
    moonEl.style.setProperty('right', Math.max(112, rightSafeInset() + 92) + 'px', 'important');
    avoidPane(moonEl);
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
      const c = clampCoords(origLeft + dx, origTop + dy, r.width || 74, r.height || 32);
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

  function setDockExpanded(open) {
    dockOpen = !!open;
    state.dockOpen = dockOpen;
    cardEl.classList.toggle('open', dockOpen);
    pillEl.classList.toggle('p3r-open', dockOpen);
    pillEl.setAttribute('aria-expanded', dockOpen ? 'true' : 'false');
    if (dockOpen) positionDockWidget();
  }

  /* DOCK_RECALL_1207：卡片弹出时保证落在安全可见区，并且不压内置浏览器 */
  function ensureCardInView() {
    if (!dock.isConnected) return false;
    const pane = visiblePaneRect();
    const card = cardEl.getBoundingClientRect();
    if (card.width < 2 || card.height < 2) return false;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const outside =
      card.left < 4 || card.right > vw - 4 || card.top < TITLE_OFFSET + 2 || card.bottom > vh - 4;
    const hitPane = pane
      ? card.right > pane.left - 4 && card.left < pane.right && card.bottom > pane.top && card.top < pane.bottom
      : false;
    if (!outside && !hitPane) return false;
    const anchorLeft = pane
      ? Math.max(4, Math.round(pane.left - 74 - 14))
      : Math.max(4, Math.round(vw - 74 - 20));
    customPos.dock = clampCoords(anchorLeft, 78, 74, 78);
    saveCustomPos();
    positionDockWidget();
    return true;
  }

  function updateEdgeTab() {
    if (!edgeTab || destroyed) return;
    const pane = visiblePaneRect();
    const right = pane ? Math.max(0, Math.round(window.innerWidth - pane.left)) : 0;
    edgeTab.style.setProperty('right', right + 'px', 'important');
  }

  function ensureEdgeTabMounted() {
    if (destroyed || !document.body) return;
    if (!edgeTab.isConnected) document.body.appendChild(edgeTab);
    updateEdgeTab();
  }

  function toggleCardByRecall() {
    if (destroyed) return;
    if (dockOpen) {
      setDockExpanded(false);
      if (edgeTab) edgeTab.classList.remove('p3r-edge-peek');
      playP3rTone('close');
      return;
    }
    if (cfg.hideDock) {
      customPos.dock = null;
      saveCustomPos();
    }
    positionDockWidget();
    setDockExpanded(true);
    ensureCardInView();
    if (edgeTab) edgeTab.classList.remove('p3r-edge-peek');
    playP3rTone('open');
  }

  // --------------------------------------------------------------------------
  // 8. Readiness, Bounding, Splash Gating & Video Handoff
  // --------------------------------------------------------------------------
  function isAppReady() {
    return !!document.querySelector(READY_SELECTOR);
  }


  // --- 12-07 内置浏览器分屏：让壁纸/水印只铺左侧聊天区，绝不盖浏览器视口 ---
  /* PANE_SEL_1207 */
  const PANE_SEL = '[data-testid="builtin-browser-pane"]';
  function visiblePaneRect() {
    try {
      const p = document.querySelector(PANE_SEL);
      if (!p) return null;
      const s = getComputedStyle(p);
      if (s.display === 'none' || s.visibility === 'hidden' || parseFloat(s.opacity || '1') === 0) return null;
      const r = p.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return null;
      if (r.right <= 1 || r.left >= window.innerWidth - 1 || r.bottom <= 1 || r.top >= window.innerHeight - 1) return null;
      return r;
    } catch (_) { return null; }
  }

  // 让悬浮小件（月相/校徽）避让内置浏览器视口，实在没位置就暂时隐藏
  function avoidPane(el) {
    if (!el || !el.isConnected) return;
    const pane = visiblePaneRect();
    if (!pane) { el.style.removeProperty('display'); return; }
    const r = el.getBoundingClientRect();
    const overlapX = r.right > pane.left - 8 && r.left < pane.right + 8;
    const overlapY = r.bottom > pane.top - 8 && r.top < pane.bottom + 8;
    if (!(overlapX && overlapY)) { el.style.removeProperty('display'); return; }
    const desiredLeft = Math.round(pane.left - r.width - 10);
    if (desiredLeft < 4) { el.style.setProperty('display', 'none', 'important'); return; }
    el.style.removeProperty('display');
    el.style.setProperty('left', desiredLeft + 'px', 'important');
    el.style.setProperty('right', 'auto', 'important');
  }

  function rightSafeInset() {
    const pane = visiblePaneRect();
    if (!pane) return 20;
    const inset = Math.round(window.innerWidth - pane.left + 12);
    return Math.max(20, inset);
  }

  function updateDims() {
    const main = document.querySelector('[data-main-content-body="true"]');
    const baseLeft = main ? Math.max(0, Math.round(main.getBoundingClientRect().left)) : 0;
    // 内置浏览器分屏时：把铺开区域裁到聊天侧，浏览器视口整块让出来
    let x0 = baseLeft;
    let x1 = window.innerWidth;
    const pane = visiblePaneRect();
    if (pane) {
      const pL = Math.max(0, Math.round(pane.left));
      const pR = Math.min(window.innerWidth, Math.round(pane.right));
      if (pL > baseLeft + 60) x1 = pL;               // 浏览器在右
      else if (pR < window.innerWidth - 60) x0 = pR; // 浏览器在左
      else x1 = baseLeft;                            // 浏览器占满，壁纸收成 0 宽
    }
    const left = x0;
    const w = Math.max(0, x1 - x0);
    const h = Math.max(1, window.innerHeight - TITLE_OFFSET);
    [container, watermark].forEach((el) => {
      el.style.setProperty('left', left + 'px', 'important');
      el.style.setProperty('top', TITLE_OFFSET + 'px', 'important');
      el.style.setProperty('width', w + 'px', 'important');
      el.style.setProperty('height', h + 'px', 'important');
    });
    state.width = w;
    state.height = h;
    positionDockWidget();
    positionMoonWidget();
    updateEdgeTab();
  }

  function syncVideoPlayback() {
    if (destroyed) return;
    if (!cfg.videoEnabled || !revealed || document.hidden) {
      container.style.setProperty('visibility', !cfg.videoEnabled || !revealed ? 'hidden' : 'visible', 'important');
      container.style.setProperty('opacity', cfg.videoEnabled && revealed ? '1' : '0', 'important');
      try { introVideo.pause(); } catch (_) {}
      try { loopVideo.pause(); } catch (_) {}
      return;
    }
    container.style.setProperty('visibility', 'visible', 'important');
    container.style.setProperty('opacity', '1', 'important');
    const active = handedOff ? loopVideo : introVideo;
    if (active.paused && !active.ended) {
      try {
        const p = active.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    }
  }

  function handoffToLoop() {
    if (destroyed || handedOff) return;
    handedOff = true;
    state.mode = 'video-loop';
    if (!document.hidden && cfg.videoEnabled && revealed) {
      try {
        loopVideo.currentTime = 0;
        const p = loopVideo.play();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch (_) {}
    }
    introVideo.style.setProperty('opacity', '0', 'important');
    if (handoffPauseTimer) clearTimeout(handoffPauseTimer);
    handoffPauseTimer = setTimeout(() => {
      handoffPauseTimer = 0;
      if (!destroyed && handedOff) {
        try { introVideo.pause(); } catch (_) {}
      }
    }, 260);
  }

  function replayIntro() {
    if (destroyed) return;
    if (!cfg.videoEnabled) {
      cfg.videoEnabled = true;
      saveCfg();
      syncConfigToDom();
    }
    if (handoffPauseTimer) {
      clearTimeout(handoffPauseTimer);
      handoffPauseTimer = 0;
    }
    handedOff = false;
    state.mode = 'video-intro';
    try { loopVideo.pause(); } catch (_) {}
    introVideo.style.setProperty('opacity', '1', 'important');
    try {
      introVideo.currentTime = 0;
      const p = introVideo.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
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
      if (cfg.videoEnabled) {
        container.style.setProperty('visibility', 'visible', 'important');
        requestAnimationFrame(() => {
          if (destroyed || !cfg.videoEnabled) return;
          container.style.setProperty('opacity', '1', 'important');
        });
        if (!handedOff) {
          state.mode = 'video-intro';
          try {
            introVideo.currentTime = 0;
            const p = introVideo.play();
            if (p && typeof p.catch === 'function') {
              p.catch((err) => {
                state.error = String(err && err.message ? err.message : err);
              });
            }
          } catch (err) {
            state.error = String(err && err.message ? err.message : err);
          }
        } else if (!document.hidden) {
          try {
            const p = loopVideo.play();
            if (p && typeof p.catch === 'function') p.catch(() => {});
          } catch (_) {}
        }
      }
    });
  }

  function syncVisibility() {
    if (destroyed) return;
    const ready = isAppReady();
    state.ready = ready;
    if (!ready) {
      document.documentElement.classList.remove('p3r-ready');
      if (revealRaf) { cancelAnimationFrame(revealRaf); revealRaf = 0; }
      if (revealed) {
        revealed = false;
        state.revealed = false;
        container.style.setProperty('opacity', '0', 'important');
        container.style.setProperty('visibility', 'hidden', 'important');
        try { introVideo.pause(); } catch (_) {}
        try { loopVideo.pause(); } catch (_) {}
      }
      return;
    }
    updateDims();
    if (!revealed && (state.loaded || introVideo.readyState >= 2 || handedOff)) {
      startIntroAndReveal();
    }
    syncStreamingState();
  }

  function scheduleDomSync() {
    if (destroyed || domSyncRaf) return;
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
    document.querySelectorAll('#ag-p3r-live-wallpaper, #ag-p3r-watermark, #ag-p3r-dock, #ag-p3r-moon, #ag-p3r-fx-layer').forEach((el) => {
      if (el !== container && el !== watermark && el !== dock && el !== moonEl && el !== fxLayer && el.parentNode) {
        el.parentNode.removeChild(el);
      }
    });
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
    if (!edgeTab.isConnected) document.body.appendChild(edgeTab);

    if (!readyObserver && typeof MutationObserver === 'function' && document.documentElement) {
      readyObserver = new MutationObserver(scheduleDomSync);
      readyObserver.observe(document.documentElement, { childList: true, subtree: true });
    }
    if (!themeObserver && typeof MutationObserver === 'function' && document.documentElement) {
      themeObserver = new MutationObserver(syncThemeFilter);
      themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ag-theme-mode'] });
    }
    updateMoonHudContent();
    syncConfigToDom();
    updateDims();
    syncVisibility();
  }

  // --------------------------------------------------------------------------
  // 9. Wire Controls & Event Listeners
  // --------------------------------------------------------------------------
  const cleanupPillDrag = makeWidgetDraggable(pillEl, dock, 'dock', () => {
    const next = !dockOpen;
    setDockExpanded(next);
    playP3rTone(next ? 'open' : 'close');
  });
  const cleanupMoonDrag = makeWidgetDraggable(moonEl, moonEl, 'moon', () => {
    updateMoonHudContent();
    playP3rTone('click');
  });

  function onEdgeTabDown(e) {
    e.stopPropagation();
  }
  function onEdgeTabEnter() {
    edgeTab.classList.add('p3r-edge-peek');
  }
  function onEdgeTabLeave() {
    if (!dockOpen) edgeTab.classList.remove('p3r-edge-peek');
  }
  function onEdgeTabClick(e) {
    e.preventDefault();
    e.stopPropagation();
    toggleCardByRecall();
  }
  edgeTab.addEventListener('pointerdown', onEdgeTabDown);
  edgeTab.addEventListener('pointerenter', onEdgeTabEnter);
  edgeTab.addEventListener('pointerleave', onEdgeTabLeave);
  edgeTab.addEventListener('click', onEdgeTabClick);

  function bindSwitch(el, key) {
    el.addEventListener('change', () => {
      cfg[key] = !!el.checked;
      saveCfg();
      syncConfigToDom();
      playP3rTone('toggle');
    });
  }
  bindSwitch(chkVideo, 'videoEnabled');
  bindSwitch(chkScrim, 'chatScrim');
  bindSwitch(chkSidebarGlass, 'sidebarGlass');
  bindSwitch(chkBtnFx, 'btnFx');
  bindSwitch(chkBtnSfx, 'btnSfx');
  bindSwitch(chkWatermark, 'watermark');
  bindSwitch(chkMoon, 'moonHud');
  bindSwitch(chkHideDock, 'hideDock');

  rngAlpha.addEventListener('input', () => {
    const v = parseFloat(rngAlpha.value);
    if (Number.isFinite(v)) {
      cfg.panelAlpha = Math.max(0, Math.min(MAX_ALPHA, v));
      saveCfg();
      syncConfigToDom();
    }
  });
  rngBlur.addEventListener('input', () => {
    const v = parseInt(rngBlur.value, 10);
    if (Number.isFinite(v)) {
      cfg.blurPx = Math.max(0, Math.min(MAX_BLUR, v));
      saveCfg();
      syncConfigToDom();
    }
  });
  btnPeek.addEventListener('click', () => {
    cfg.peek = !cfg.peek;
    syncConfigToDom();
    playP3rTone(cfg.peek ? 'open' : 'close');
  });
  btnReplay.addEventListener('click', () => {
    replayIntro();
    playP3rTone('open');
  });
  btnResetPos.addEventListener('click', () => {
    customPos = { dock: null, moon: null };
    saveCustomPos();
    positionDockWidget();
    positionMoonWidget();
    playP3rTone('toggle');
  });
  btnClose.addEventListener('click', () => {
    setDockExpanded(false);
    playP3rTone('close');
  });

  function onIntroLoaded() {
    state.introDur = Number((introVideo.duration || 0).toFixed(2));
    state.loaded = true;
    syncVisibility();
  }
  function onLoopLoaded() {
    state.loopDur = Number((loopVideo.duration || 0).toFixed(2));
    if (handedOff && !state.loaded) {
      state.loaded = true;
      syncVisibility();
    }
  }
  function onIntroTimeUpdate() {
    if (!handedOff && introVideo.duration > 0.5 && introVideo.currentTime >= introVideo.duration - 0.12) {
      handoffToLoop();
    }
  }
  function onIntroEnded() { handoffToLoop(); }
  function onIntroError() {
    state.error = introVideo.error ? ('intro:' + introVideo.error.code) : 'intro error';
    handoffToLoop();
  }
  function onLoopError() {
    state.error = loopVideo.error ? ('loop:' + loopVideo.error.code) : 'loop error';
  }
  function onVisibilityChange() {
    if (destroyed || !revealed) return;
    syncVideoPlayback();
  }

  introVideo.addEventListener('loadeddata', onIntroLoaded);
  introVideo.addEventListener('canplay', onIntroLoaded);
  introVideo.addEventListener('timeupdate', onIntroTimeUpdate);
  introVideo.addEventListener('ended', onIntroEnded);
  introVideo.addEventListener('error', onIntroError);
  loopVideo.addEventListener('loadeddata', onLoopLoaded);
  loopVideo.addEventListener('error', onLoopError);
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('pointerdown', onDocPointerDown, true);
  document.addEventListener('keydown', onDocKeyDown, true);
  window.addEventListener('resize', updateDims);

  ensureMounted();
  moonInterval = setInterval(() => {
    if (!destroyed && cfg.moonHud && !document.hidden) updateMoonHudContent();
  }, 60000);
  healInterval = setInterval(() => {
    if (!destroyed && document.body) {
      if (!container.isConnected || !dock.isConnected || !moonEl.isConnected || !watermark.isConnected) {
        ensureMounted();
      } else {
        updateDims();
        syncVisibility();
        syncVideoPlayback();
      }
    }
  }, 1000);

  function cleanup() {
    if (destroyed) return;
    destroyed = true;
    if (typeof activeDragCancel === 'function') { try { activeDragCancel(); } catch (_) {} }
    cleanupPillDrag();
    cleanupMoonDrag();
    if (mountTimer) clearTimeout(mountTimer);
    if (revealRaf) cancelAnimationFrame(revealRaf);
    if (domSyncRaf) cancelAnimationFrame(domSyncRaf);
    if (handoffPauseTimer) clearTimeout(handoffPauseTimer);
    if (healInterval) clearInterval(healInterval);
    if (moonInterval) clearInterval(moonInterval);
    if (readyObserver) { try { readyObserver.disconnect(); } catch (_) {} readyObserver = null; }
    if (themeObserver) { try { themeObserver.disconnect(); } catch (_) {} themeObserver = null; }
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('pointerdown', onDocPointerDown, true);
    document.removeEventListener('keydown', onDocKeyDown, true);
    window.removeEventListener('resize', updateDims);
    introVideo.removeEventListener('loadeddata', onIntroLoaded);
    introVideo.removeEventListener('canplay', onIntroLoaded);
    introVideo.removeEventListener('timeupdate', onIntroTimeUpdate);
    introVideo.removeEventListener('ended', onIntroEnded);
    introVideo.removeEventListener('error', onIntroError);
    loopVideo.removeEventListener('loadeddata', onLoopLoaded);
    loopVideo.removeEventListener('error', onLoopError);
    [introVideo, loopVideo].forEach((v) => {
      try { v.pause(); v.removeAttribute('src'); v.load(); } catch (_) {}
    });
    const html = document.documentElement;
    ['p3r-ready', 'p3r-wm-on', 'p3r-moon-on', 'p3r-btn-fx', 'p3r-peek', 'p3r-streaming', 'p3r-sidebar-glass-off', 'p3r-dock-hidden'].forEach((c) => {
      html.classList.remove(c);
    });
    ['--p3r-card-alpha', '--p3r-card-blur', '--p3r-sidebar-alpha', '--p3r-sidebar-blur'].forEach((p) => {
      html.style.removeProperty(p);
    });
    document.querySelectorAll('[data-p3r-live]').forEach((el) => el.removeAttribute('data-p3r-live'));
    edgeTab.removeEventListener('pointerdown', onEdgeTabDown);
    edgeTab.removeEventListener('pointerenter', onEdgeTabEnter);
    edgeTab.removeEventListener('pointerleave', onEdgeTabLeave);
    edgeTab.removeEventListener('click', onEdgeTabClick);
    [container, watermark, dock, moonEl, fxLayer, edgeTab].forEach((el) => {
      if (el && el.parentNode) el.parentNode.removeChild(el);
    });
    if (audioCtx && typeof audioCtx.close === 'function') {
      try { audioCtx.close(); } catch (_) {}
      audioCtx = null;
    }
    if (window.__ag_p3r_wp_cleanup === cleanup) {
      delete window.__ag_p3r_wp_cleanup;
    }
    delete window.__ag_p3r_wp_state;
  }

  window.__ag_p3r_wp_cleanup = cleanup;
  if (typeof ctx !== 'undefined' && ctx && typeof ctx.onCleanup === 'function') {
    ctx.onCleanup(cleanup);
  }
})();
