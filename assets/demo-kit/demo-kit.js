/*
 * demo-kit：设计演示原型的「方案切换 + 功能播放」外壳。
 * 无依赖、不绑定框架，可被 vite-plugin-singlefile 内联进单 HTML，也可用 <script src> 直接加载。
 * 加载后提供全局 window.DemoKit = { createDemo, getVariant }。用法见同目录 README.md。
 */
(function (global) {
  'use strict'

  const SPEEDS = [0.5, 1, 1.5, 2]
  const PENDING_KEY = 'demo-kit:pending'
  const VARIANT_KEY = 'demo-kit:variant'
  const UI_KEY = 'demo-kit:ui'
  const TARGET_ACTIONS = new Set(['click', 'fill', 'select', 'hover', 'press', 'focus', 'waitFor'])
  const DEFAULT_DURATION = { click: 700, fill: 500, select: 600, hover: 700, press: 500, focus: 400,
    waitFor: 500, scroll: 500, navigate: 700, call: 300, caption: 1400, wait: 0 }
  const DEFAULT_BEFORE = 350

  const STYLE = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; }
    .layer { position: fixed; inset: 0; pointer-events: none; z-index: 2147483000; color-scheme: light;
      --ink: #17182f; --ink-2: #24264d; --muted: #a6a8d6; --accent: #7c7cff; --accent-strong: #5b5bd6; --line: rgba(255,255,255,.12); }
    svg { display: block; width: 18px; height: 18px; }

    /* 高亮、光标与说明 */
    .ring { position: fixed; left: 0; top: 0; border: 2px solid var(--accent); border-radius: 10px; opacity: 0;
      box-shadow: 0 0 0 4px rgba(124,124,255,.28); will-change: transform;
      transition: transform .28s ease, width .28s ease, height .28s ease, opacity .2s ease; }
    .dim { position: fixed; inset: 0; background: rgba(12,13,32,.30); opacity: 0; transition: opacity .2s ease, clip-path .28s ease; }
    .dim.on { opacity: 1; }
    .ring.on { opacity: 1; }
    .ring.press { border-color: #fff; }
    .cursor { position: fixed; left: 0; top: 0; width: 22px; height: 22px; opacity: 0; will-change: transform;
      transition: transform .4s ease, opacity .2s ease; }
    .cursor.on { opacity: 1; }
    .cursor svg { width: 100%; height: 100%; filter: drop-shadow(0 2px 3px rgba(0,0,0,.35)); }
    .caption { position: fixed; max-width: min(380px, calc(100vw - 24px)); padding: 10px 14px 11px; border-radius: 12px;
      background: var(--ink); color: #fff; font-size: 14px; line-height: 1.55; box-shadow: 0 12px 32px rgba(10,10,40,.32);
      transition: opacity .2s ease, transform .2s ease; opacity: 0; transform: translateY(4px); }
    .caption.on { opacity: 1; transform: none; }
    .caption .meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; margin-bottom: 4px; color: var(--muted); font-size: 12px; }
    .caption .ref { padding: 1px 7px; border-radius: 999px; background: rgba(124,124,255,.28); color: #fff; font-size: 11px; }

    /* 侧栏：固定在页面一侧，页面整体让出宽度，不覆盖内容 */
    .side { position: fixed; top: 0; bottom: 0; display: flex; flex-direction: column; pointer-events: auto;
      background: var(--ink); color: #e6e6fa; font-size: 13px; line-height: 1.5; }
    .side.left { left: 0; box-shadow: 1px 0 0 rgba(255,255,255,.06), 6px 0 20px rgba(10,10,40,.10); }
    .side.right { right: 0; box-shadow: -1px 0 0 rgba(255,255,255,.06), -6px 0 20px rgba(10,10,40,.10); }
    .side.open { width: var(--side-width); max-width: 100vw; }
    .side:not(.open) { width: var(--rail-width); }
    /* 拖拽边缘调整侧栏宽度 */
    .resize { position: absolute; top: 0; bottom: 0; width: 6px; cursor: col-resize; touch-action: none; }
    .side.left .resize { right: -3px; }
    .side.right .resize { left: -3px; }
    .resize::after { content: ''; position: absolute; top: 0; bottom: 0; left: 2px; width: 2px; border-radius: 2px; background: rgba(124,124,255,.22); transition: background .15s ease; }
    .resize:hover::after, .resize:focus-visible::after { background: var(--accent); }
    .side:not(.open) .resize { display: none; }
    .side.resizing, .side.resizing * { cursor: col-resize !important; user-select: none; }
    .side.open .rail, .side:not(.open) .full { display: none; }
    .layer.overlay .side.open { box-shadow: 0 0 0 100vmax rgba(12,13,32,.38); }
    .full { flex: 1; min-height: 0; display: flex; flex-direction: column; }
    .rail { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 10px 0; }
    .rail .counter { min-width: 0; font-size: 11px; }
    .rail-sep { width: 24px; height: 1px; background: var(--line); margin: 4px 0; }

    /* 悬浮窗：可拖动，不让出页面宽度 */
    .side.float { top: 0; left: 0; bottom: auto; right: auto; max-height: calc(100vh - 16px); border-radius: 14px; overflow: hidden;
      box-shadow: 0 0 0 1px rgba(255,255,255,.08), 0 18px 48px rgba(10,10,40,.38); transition: opacity .2s ease; }
    .side.float.open { width: min(var(--side-width), calc(100vw - 16px)); }
    .side.float:not(.open) { width: auto; border-radius: 999px; }
    .side.float:not(.open) .rail { display: grid; grid-template-columns: 1fr auto 1fr; gap: 6px; padding: 5px 8px; }
    .rail-start, .rail-buttons, .rail-end { display: flex; align-items: center; gap: 4px; }
    .rail-start { justify-self: start; gap: 8px; }
    .rail-end { justify-self: end; }
    .side.float .rail .counter { min-width: 32px; text-align: left; }
    .side.float .rail-sep { width: 1px; height: 20px; margin: 0 2px; }
    .side.float .side-head, .side.float .rail { cursor: grab; touch-action: none; user-select: none; }
    .side.float.dragging, .side.float.dragging * { cursor: grabbing !important; }
    .side.float.yield { opacity: .16; }
    .side.float.yield:hover { opacity: 1; }
    .grip { flex: none; display: flex; color: #6f7199; }
    .grip svg { width: 14px; height: 14px; }

    .side-head { flex: none; padding: 14px 10px 12px 16px; border-bottom: 1px solid var(--line); }
    .head-row { display: flex; align-items: flex-start; gap: 6px; }
    .head-text { flex: 1; min-width: 0; }
    .side-title { font-weight: 700; font-size: 15px; color: #fff; }
    .side-sub { margin-top: 2px; color: var(--muted); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .variants { display: flex; flex-wrap: wrap; gap: 2px; margin: 12px 6px 0 0; padding: 3px; border-radius: 10px; background: rgba(255,255,255,.07); }
    .variants button { flex: 1 1 auto; padding: 5px 10px; color: var(--muted); }
    .variants button[aria-pressed="true"] { background: rgba(124,124,255,.3); color: #fff; font-weight: 600;
      box-shadow: inset 0 0 0 1px rgba(124,124,255,.45); }
    .variant-summary { margin: 6px 6px 0 0; color: var(--muted); font-size: 12px; }

    .player { flex: none; padding: 12px 16px 10px; border-bottom: 1px solid var(--line); }
    .player .section-title { align-items: center; padding-bottom: 6px; }
    .pill { display: inline-flex; align-items: center; gap: 5px; padding: 1px 8px 1px 7px; border-radius: 999px;
      background: rgba(255,255,255,.08); color: var(--muted); font-size: 11px; font-weight: 500; letter-spacing: 0; line-height: 18px; }
    .pill::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
    .pill.playing { background: rgba(124,124,255,.2); color: #b9b9ff; }
    .pill.paused { background: rgba(245,190,90,.14); color: #f2c46d; }
    .pill.done { background: rgba(80,200,140,.14); color: #7ad7a6; }
    .pill.error { background: rgba(255,110,120,.15); color: #ff9aa2; }
    .now { display: flex; align-items: flex-start; gap: 6px; min-width: 0; }
    .now .chip { margin-top: 2px; }
    .now-name { flex: 1; min-width: 0; color: #fff; font-size: 14px; font-weight: 600; line-height: 1.45; overflow: hidden;
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
    .track { display: flex; gap: var(--radius-xs, .15em); margin-block: var(--space-1, .3em); }
    .step-text { min-height: 18px; color: var(--muted); font-size: 12px; line-height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .step-text.error { color: #ff9aa2; white-space: normal; word-break: break-all; }
    .track .seg { flex: 1; min-width: 0; min-height: var(--space-8, 2em); padding: 0; border-radius: var(--radius-xs, .15em); background: transparent; }
    .seg::before { content: ''; width: 100%; height: var(--space-1, .3em); border-radius: inherit; background: rgba(255,255,255,.16); }
    .seg.boundary { margin-left: var(--space-1, .3em); }
    .seg.in-task::before { background: rgba(124,124,255,.35); }
    .seg.done::before, .seg:hover:not(:disabled)::before { background: var(--accent); }
    .seg.current::before { background: #fff; }
    .side.playing .seg.current::before { animation: pulse 1s ease-in-out infinite; }
    @keyframes pulse { 50% { opacity: .35; } }
    @media (prefers-reduced-motion: reduce) { .side.playing .seg.current::before { animation: none; } .ring, .cursor, .dim { transition: opacity .2s ease; } }
    .controls { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; margin-top: 8px; }
    .controls .buttons { display: flex; align-items: center; gap: 10px; }
    .controls .counter { justify-self: start; min-width: 0; text-align: left; }
    .speed { justify-self: end; padding: 2px 8px; border: 1px solid var(--line); border-radius: 999px; color: var(--muted);
      font-size: 12px; font-variant-numeric: tabular-nums; }
    .speed:hover { color: #fff; }

    button { border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; border-radius: 8px;
      padding: 6px 9px; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center; gap: 4px; }
    button:hover { background: rgba(255,255,255,.08); }
    button:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    button:disabled { opacity: .35; cursor: default; background: transparent; }
    .icon { width: 32px; height: 32px; padding: 0; flex: none; }
    .play { width: 40px; height: 40px; padding: 0; flex: none; border-radius: 50%; background: var(--accent-strong); color: #fff;
      box-shadow: 0 2px 10px rgba(91,91,214,.35); }
    .play:hover { background: #6a6ae3; }
    .counter { min-width: 40px; text-align: center; color: var(--muted); font-variant-numeric: tabular-nums; }

    .search { flex: none; padding: 10px 12px 2px; }
    .search[hidden] { display: none; }
    .search input { width: 100%; padding: 7px 10px; border: 1px solid var(--line); border-radius: 8px; outline: none;
      background: rgba(255,255,255,.06); color: #fff; font: inherit; }
    .search input::placeholder { color: #7d7fa8; }
    .list { flex: 1; min-height: 0; overflow: auto; padding: 4px 8px 12px; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.18) transparent; }
    .list::-webkit-scrollbar { width: 8px; }
    .list::-webkit-scrollbar-thumb { border-radius: 4px; background: rgba(255,255,255,.18); }
    .section-title { display: flex; align-items: baseline; justify-content: space-between; gap: 8px;
      color: #8d8fbb; font-size: 11px; font-weight: 600; letter-spacing: .06em; }
    .section-title .count { font-weight: 400; letter-spacing: 0; }
    .list > .section-title { padding: 12px 8px 2px; }
    .task { margin-top: 8px; border-radius: 10px; overflow: hidden; background: rgba(255,255,255,.04);
      border: 1px solid rgba(255,255,255,.07); transition: background .2s ease, border-color .2s ease; }
    .task.active { border-color: rgba(124,124,255,.75); background: rgba(124,124,255,.1); }
    .task-head { width: 100%; justify-content: flex-start; align-items: flex-start; gap: 10px; padding: 11px 10px 11px 12px;
      border-radius: 0; text-align: left; color: #fff; }
    .task-head:hover { background: rgba(255,255,255,.05); }
    .task-head > * { margin-top: 1px; }
    .task-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
    .task-name { min-width: 0; overflow: hidden; white-space: normal; line-height: 1.45; font-weight: 600;
      display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; }
    .task-status { color: var(--muted); font-size: 11.5px; line-height: 1.4; font-weight: 400; white-space: normal; }
    .chip { flex: none; padding: 0 6px; border-radius: 999px; background: rgba(255,255,255,.14); color: #fff;
      font-size: 11px; font-weight: 650; line-height: 18px; }
    .task.active .chip { background: var(--accent-strong); }
    .state { flex: none; max-width: 92px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 6px; border-radius: 999px;
      background: rgba(255,255,255,.08); color: var(--muted); font-size: 11px; line-height: 18px; }
    .caret { flex: none; color: #7d7fa8; transition: transform .15s ease; }
    .caret svg { width: 14px; height: 14px; margin-top: 2px; }
    .task-head[aria-expanded="true"] .caret { transform: rotate(90deg); }
    .task-body { padding: 0 12px 10px; color: #cfd0ee; font-size: 12px; }
    .task-body dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 3px 10px; }
    .task-body dt { color: #8d8fbb; white-space: nowrap; }
    .task-body dd { margin: 0; white-space: pre-line; word-break: break-word; }
    .scens { list-style: none; margin: 0; padding: 4px; border-top: 1px solid rgba(255,255,255,.07); }
    .list > .scens { border-top: 0; padding: 4px 0; }
    .scen { width: 100%; justify-content: flex-start; align-items: flex-start; gap: 8px; padding: 5px 8px 5px 8px;
      color: #c4c5e6; font-size: 12.5px; text-align: left; }
    .scen svg { flex: none; width: 12px; height: 12px; margin-top: 3px; color: var(--accent); }
    .scen-name { flex: 1; min-width: 0; white-space: normal; line-height: 1.45; }
    .scen-steps { flex: none; color: #7d7fa8; font-size: 11px; line-height: 1.6; }
    .scen.current { background: rgba(124,124,255,.24); color: #fff; }
    .scen.current svg { color: #fff; }
    .scen-none { padding: 7px 12px 8px; border-top: 1px solid rgba(255,255,255,.07); color: #7d7fa8; font-size: 12px; }
    .empty { padding: 28px 8px; text-align: center; color: var(--muted); }
    .foot { flex: none; padding: 8px 16px; border-top: 1px solid var(--line); color: #7d7fa8; font-size: 11px; }
  `
  const ICONS = {
    play: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 4.2v11.6L15.8 10z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 4h3.2v12H5.5zM11.3 4h3.2v12h-3.2z" fill="currentColor"/></svg>',
    step: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 4.5v11l8-5.5z" fill="currentColor"/><path d="M13.6 4.5h2.1v11h-2.1z" fill="currentColor"/></svg>',
    prev: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M15.5 4.5v11l-8-5.5z" fill="currentColor"/><path d="M4.3 4.5h2.1v11H4.3z" fill="currentColor"/></svg>',
    restart: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.6 11.2a5.6 5.6 0 1 0 1.6-5.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M5.2 2.8v3.8H9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    popout: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="4" width="15" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="9.5" y="9" width="6" height="5" rx="1" fill="currentColor"/></svg>',
    dock: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="3" y="4" width="14" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8 4v12" stroke="currentColor" stroke-width="1.6"/></svg>',
    minus: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 10h10" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
    grip: '<svg viewBox="0 0 20 20" aria-hidden="true"><g fill="currentColor"><circle cx="7.5" cy="5" r="1.3"/><circle cx="12.5" cy="5" r="1.3"/><circle cx="7.5" cy="10" r="1.3"/><circle cx="12.5" cy="10" r="1.3"/><circle cx="7.5" cy="15" r="1.3"/><circle cx="12.5" cy="15" r="1.3"/></g></svg>',
    dot: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="2.2" fill="currentColor"/></svg>',
    playing: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 7.5v5M8 4.5v11M12 6.5v7M16 8.5v3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    list: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 5.5h9M7.5 10h9M7.5 14.5h9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="4" cy="5.5" r="1.2" fill="currentColor"/><circle cx="4" cy="10" r="1.2" fill="currentColor"/><circle cx="4" cy="14.5" r="1.2" fill="currentColor"/></svg>',
    left: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12 5l-5 5 5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    right: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M8 5l5 5-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    demo: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="4" width="15" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8.5 7.5v4.5l4-2.25z" fill="currentColor"/></svg>'
  }
  const CURSOR_SVG = '<svg viewBox="0 0 24 24"><path d="M4 2l15 9.5-6.6 1.4L16 21l-3 1.3-3.6-8.1L4 18z" fill="#fff" stroke="#1f2147" stroke-width="1.5" stroke-linejoin="round"/></svg>'

  function readParams () {
    try { return new URLSearchParams(global.location.search) } catch (_) { return new URLSearchParams() }
  }

  function storage () {
    try { return global.sessionStorage } catch (_) { return null }
  }

  function readPending () {
    const store = storage()
    if (!store) return null
    try { return JSON.parse(store.getItem(PENDING_KEY) || 'null') } catch (_) { return null }
  }

  function storeGet (key) {
    const store = storage()
    try { return store ? store.getItem(key) : null } catch (_) { return null }
  }

  function storeSet (key, value) {
    const store = storage()
    try {
      if (!store) return false
      if (value === null) store.removeItem(key)
      else store.setItem(key, value)
      return true
    } catch (_) { return false }
  }

  /** 同步读取当前方案，供应用在挂载前决定渲染哪个方案。 */
  function getVariant (ids, pendingOverride) {
    const list = (ids || []).map(item => (typeof item === 'string' ? item : item.id))
    const params = readParams()
    const pending = pendingOverride !== undefined ? pendingOverride : readPending()
    const candidates = [params.get('variant'), pending && pending.variant, storeGet(VARIANT_KEY)]
    for (const value of candidates) {
      if (value && (!list.length || list.includes(value))) return value
    }
    return list[0] || null
  }

  function sleep (ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal && signal.aborted) return reject(abortError())
      const timer = setTimeout(resolve, Math.max(0, ms))
      if (signal) signal.addEventListener('abort', () => { clearTimeout(timer); reject(abortError()) }, { once: true })
    })
  }

  function abortError () {
    const error = new Error('aborted')
    error.name = 'AbortError'
    return error
  }

  function visible (el) {
    if (!el || !el.isConnected) return false
    const rect = el.getBoundingClientRect()
    return rect.width > 0 && rect.height > 0 && global.getComputedStyle(el).visibility !== 'hidden'
  }

  async function waitForElement (selector, timeout, signal) {
    const deadline = Date.now() + timeout
    for (;;) {
      const el = document.querySelector(selector)
      if (visible(el)) return el
      if (Date.now() > deadline) throw new Error(`等待 ${timeout}ms 仍未找到可见元素：${selector}`)
      await sleep(100, signal)
    }
  }

  function setNativeValue (el, value) {
    if (el.isContentEditable) {
      el.textContent = value
    } else {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
        : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
      const descriptor = Object.getOwnPropertyDescriptor(proto, 'value')
      descriptor.set.call(el, value)
    }
    el.dispatchEvent(new Event('input', { bubbles: true }))
  }

  function pointer (el, type) {
    const rect = el.getBoundingClientRect()
    const init = { bubbles: true, cancelable: true, composed: true, clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2, view: global }
    const Ctor = type.startsWith('pointer') && global.PointerEvent ? global.PointerEvent : MouseEvent
    el.dispatchEvent(new Ctor(type, init))
  }

  function createDemo (config) {
    if (!config || !Array.isArray(config.variants) || !config.variants.length) {
      throw new Error('createDemo 需要至少一个 variants 方案。')
    }
    const variants = config.variants
    const scenarios = config.scenarios || []
    const params = readParams()
    const pending = readPending()
    storeSet(PENDING_KEY, null)
    const variantMode = config.variantSwitch || 'reload'
    const restartMode = config.restart || 'reload'
    const entryHref = global.location.href
    const showUI = params.get('demo-ui') !== '0' && config.toolbar !== false

    const state = {
      variant: getVariant(variants, pending),
      scenario: null,
      index: 0,
      status: 'idle',
      speed: Number(params.get('speed')) || (pending && pending.speed) || 1,
      error: ''
    }
    if (!SPEEDS.includes(state.speed)) state.speed = 1
    storeSet(VARIANT_KEY, state.variant)

    const listeners = new Set()
    let controller = null
    let busy = false
    let run = 0
    let mode = null
    let resumeAfter = false
    let prepared = false
    let rewindTarget = null
    let destroyed = false
    let autoplayTimer = 0
    let captionTimer = 0
    let highlighted = null
    let regionClips = null
    let frame = 0

    function scenariosFor (variant) {
      return scenarios.filter(item => !item.variants || item.variants.includes(variant))
    }
    function stepsFor (scenario) {
      if (!scenario) return []
      return (scenario.steps || []).filter(step => !step.variants || step.variants.includes(state.variant))
    }
    function pickScenario (id) {
      const list = scenariosFor(state.variant)
      return list.find(item => item.id === id) || list[0] || null
    }
    state.scenario = pickScenario(params.get('scenario') || (pending && pending.scenario))

    // ---------- 侧栏与浮层 ----------
    const RAIL_WIDTH = 52
    const host = document.createElement('div')
    host.setAttribute('data-demo-kit', '')
    const root = host.attachShadow({ mode: 'open' })
    root.innerHTML = `<style>${STYLE}</style>
      <div class="layer">
        <div class="dim"></div>
        <div class="ring"></div>
        <div class="cursor">${CURSOR_SVG}</div>
        <nav class="side" aria-label="演示控制">
          <div class="rail"></div>
          <div class="full">
            <div class="side-head"></div>
            <div class="player"></div>
            <div class="search" hidden><input type="search" placeholder="筛选需求或场景" aria-label="筛选需求或场景"></div>
            <div class="list"></div>
            <div class="foot">空格 播放 / 暂停 · → 单步 · ← 上一步 · R 重播</div>
          </div>
          <div class="resize" role="separator" aria-orientation="vertical" aria-label="拖拽调整侧栏宽度" tabindex="-1"></div>
        </nav>
        <div class="caption" role="status" aria-live="polite"></div>
      </div>`
    const ring = root.querySelector('.ring')
    const dim = root.querySelector('.dim')
    const cursor = root.querySelector('.cursor')
    const caption = root.querySelector('.caption')
    const layer = root.querySelector('.layer')
    const side = root.querySelector('.side')
    const rail = root.querySelector('.rail')
    const head = root.querySelector('.side-head')
    const player = root.querySelector('.player')
    const search = root.querySelector('.search')
    const searchInput = search.querySelector('input')
    const list = root.querySelector('.list')
    const dock = config.dock === 'right' ? 'right' : 'left'
    // 侧栏宽度：配置为默认值，用户拖拽调整后按形态分别记住，下次打开沿用。
    const MIN_SIDE_WIDTH = 240
    const uiState = () => { try { return JSON.parse(storeGet(UI_KEY) || 'null') } catch (_) { return null } }
    const savedUi = uiState()
    const configuredWidth = Math.max(MIN_SIDE_WIDTH, Number(config.sidebarWidth) || 320)
    const savedWidths = {
      dock: Number(savedUi && savedUi.dockWidth) || 0,
      float: Number(savedUi && savedUi.floatWidth) || 0
    }
    let sideWidth = configuredWidth
    function maxSideWidth () {
      const minContent = config.minContentWidth != null ? Number(config.minContentWidth) : 1024
      const limit = layout === 'float' ? global.innerWidth - 16 : global.innerWidth - minContent
      return Math.max(MIN_SIDE_WIDTH, Math.min(limit, global.innerWidth - RAIL_WIDTH - 8))
    }
    // 停靠时限制在让出宽度后页面不少于 minContentWidth，悬浮窗不超过视口。
    function setSideWidth (next) {
      sideWidth = Math.round(Math.max(MIN_SIDE_WIDTH, Math.min(Number(next) || 0, maxSideWidth())))
      savedWidths[layout] = sideWidth
      layer.style.setProperty('--side-width', `${sideWidth}px`)
    }
    function adoptSideWidth () {
      setSideWidth(savedWidths[layout] || configuredWidth)
      placeFloat()
      placeCaption(highlightRect())
    }
    const overlaid = () => layer.classList.contains('overlay')
    side.classList.add(dock)
    layer.style.setProperty('--rail-width', `${RAIL_WIDTH}px`)
    const spotlight = config.spotlight !== false
    if (!showUI) side.style.display = 'none'
    const expanded = new Set()
    const plan = config.plan && Array.isArray(config.plan.tasks) ? config.plan : null
    let sideOpen = true
    if (showUI) {
      if (params.get('panel') === '1' || params.get('panel') === '0') sideOpen = params.get('panel') === '1'
      else if (pending && typeof pending.panel === 'boolean') sideOpen = pending.panel
      else sideOpen = config.sidebar !== 'collapsed'
    }
    if (plan) {
      const ids = new Set(plan.tasks.map(task => task.id))
      for (const item of scenarios) {
        for (const id of item.tasks || []) {
          if (!ids.has(id)) console.warn(`[demo-kit] 场景 ${item.id} 关联的任务 ${id} 不在需求清单中`)
        }
      }
    }
    // 形态：dock 停靠在页面一侧并让出宽度；float 悬浮窗，可拖动，不影响页面宽度。
    let uiStore = savedUi
    const layoutParam = params.get('layout')
    let layout = layoutParam === 'float' || layoutParam === 'dock' ? layoutParam
      : (uiStore && uiStore.layout) || (config.layout === 'float' ? 'float' : 'dock')
    let floatPos = uiStore && typeof uiStore.x === 'number' && typeof uiStore.y === 'number' ? { x: uiStore.x, y: uiStore.y } : null
    function saveUi () {
      storeSet(UI_KEY, JSON.stringify({ layout, x: floatPos ? floatPos.x : null, y: floatPos ? floatPos.y : null,
        dockWidth: savedWidths.dock || null, floatWidth: savedWidths.float || null }))
    }
    adoptSideWidth()
    if (layoutParam === 'float' || layoutParam === 'dock') saveUi()
    let filter = ''
    let scrolledTo = ''
    searchInput.addEventListener('input', () => { filter = searchInput.value; renderList() })

    // 页面整体让出侧栏宽度；剩余宽度不足 minContentWidth 时，展开的侧栏改为浮在页面上（抽屉），
    // 避免应用被挤到比真实使用时窄得多的宽度。
    const offsetStyle = document.createElement('style')
    offsetStyle.setAttribute('data-demo-kit-offset', '')
    function applyOffset () {
      if (destroyed) return
      const minContent = config.minContentWidth != null ? Number(config.minContentWidth) : 1024
      const narrow = global.innerWidth - sideWidth < minContent
      const floating = layout === 'float'
      const width = !showUI || floating || config.pushContent === false ? 0 : (sideOpen && !narrow ? sideWidth : RAIL_WIDTH)
      const css = width
        ? `html {
          --demo-page-${dock}: ${width}px;
          margin-${dock}: var(--demo-page-${dock}) !important;
          width: auto !important; min-width: 0 !important;
        }`
        : ''
      if (offsetStyle.textContent !== css) offsetStyle.textContent = css
      if (!offsetStyle.isConnected) (document.head || document.documentElement).appendChild(offsetStyle)
      layer.classList.toggle('overlay', !floating && narrow && sideOpen && showUI)
    }

    // 悬浮窗位置：默认右上角；窗口尺寸变化或展开 / 收起时保持在可视区域内。
    function placeFloat () {
      if (layout !== 'float') { side.style.left = ''; side.style.top = ''; return }
      const vw = global.innerWidth
      const vh = global.innerHeight
      if (!floatPos) floatPos = { x: vw - Math.min(sideWidth, vw - 16) - 16, y: 16 }
      const x = Math.max(8, Math.min(floatPos.x, vw - side.offsetWidth - 8))
      const y = Math.max(8, Math.min(floatPos.y, vh - side.offsetHeight - 8))
      side.style.left = `${Math.round(x)}px`
      side.style.top = `${Math.round(y)}px`
    }

    function startDrag (event) {
      if (layout !== 'float' || event.button !== 0) return
      if (event.composedPath().some(el => el.nodeType === 1 && /^(BUTTON|INPUT|A)$/.test(el.tagName))) return
      const rect = side.getBoundingClientRect()
      const dx = event.clientX - rect.left
      const dy = event.clientY - rect.top
      let moved = false
      side.classList.add('dragging')
      const move = e => { moved = true; floatPos = { x: e.clientX - dx, y: e.clientY - dy }; placeFloat() }
      const up = () => {
        side.classList.remove('dragging')
        global.removeEventListener('pointermove', move, true)
        global.removeEventListener('pointerup', up, true)
        if (moved) {
          const box = side.getBoundingClientRect()
          floatPos = { x: box.left, y: box.top }
          saveUi()
        }
      }
      global.addEventListener('pointermove', move, true)
      global.addEventListener('pointerup', up, true)
      event.preventDefault()
    }
    head.addEventListener('pointerdown', startDrag)
    rail.addEventListener('pointerdown', startDrag)

    // 拖拽边缘调整宽度。
    const resizeHandle = root.querySelector('.resize')
    resizeHandle.tabIndex = -1
    function startResize (event) {
      if (event.button !== 0 || !sideOpen) return
      const startX = event.clientX
      const startWidth = sideWidth
      const sign = dock === 'right' ? -1 : 1
      let moved = false
      side.classList.add('resizing')
      const move = e => {
        const delta = (e.clientX - startX) * sign
        if (Math.abs(delta) > 1) moved = true
        setSideWidth(startWidth + delta)
        applyOffset()
        placeFloat()
        placeCaption(highlightRect())
      }
      const up = () => {
        side.classList.remove('resizing')
        global.removeEventListener('pointermove', move, true)
        global.removeEventListener('pointerup', up, true)
        if (moved) saveUi()
      }
      global.addEventListener('pointermove', move, true)
      global.addEventListener('pointerup', up, true)
      event.preventDefault()
      event.stopPropagation()
    }
    resizeHandle.addEventListener('pointerdown', startResize)
    resizeHandle.addEventListener('keydown', event => {
      const step = event.shiftKey ? 64 : 16
      const sign = dock === 'right' ? -1 : 1
      let next = sideWidth
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') next += (event.key === 'ArrowRight' ? step : -step) * sign
      else if (event.key === 'Home') next = MIN_SIDE_WIDTH
      else if (event.key === 'End') next = maxSideWidth()
      else return
      event.preventDefault()
      event.stopPropagation()
      setSideWidth(next)
      applyOffset()
      placeFloat()
      placeCaption(highlightRect())
      saveUi()
    })
    // 展开且宽度可调时才让手柄进入 Tab 顺序。
    function syncResizeHandle () {
      resizeHandle.tabIndex = sideOpen ? 0 : -1
    }

    function setLayout (next) {
      layout = next === 'float' ? 'float' : 'dock'
      adoptSideWidth()
      saveUi()
      render()
      placeCaption(highlightRect())
    }

    // 悬浮窗挡住演示目标时变淡，鼠标移上去恢复。
    function yieldSide (rect) {
      if (layout !== 'float' || !rect) { side.classList.remove('yield'); return }
      const box = side.getBoundingClientRect()
      side.classList.toggle('yield', rect.right > box.left && rect.left < box.right && rect.bottom > box.top && rect.top < box.bottom)
    }

    function setOpen (open) {
      sideOpen = open
      render()
      placeCaption(highlightRect())
    }

    function currentStep () {
      const steps = stepsFor(state.scenario)
      if (state.status === 'playing' || state.status === 'paused' || state.status === 'error') {
        return steps[Math.min(state.index, steps.length - 1)] || null
      }
      return null
    }
    function stepTask (stepItem) {
      if (stepItem && stepItem.task) return stepItem.task
      const tasks = (state.scenario && state.scenario.tasks) || []
      return tasks.length === 1 ? tasks[0] : null
    }
    function stepRef (stepItem) {
      return [stepTask(stepItem), stepItem && stepItem.req].filter(Boolean).join(' · ')
    }
    function activeTask () {
      const stepItem = currentStep()
      return stepItem ? stepTask(stepItem) : null
    }

    function updateDataset () {
      const ds = document.documentElement.dataset
      ds.demoVariant = state.variant || ''
      ds.demoScenario = state.scenario ? state.scenario.id : ''
      ds.demoStatus = state.status
      ds.demoStep = String(state.index)
      ds.demoTask = activeTask() || ''
    }

    function makeButton (label, title, onClick, extra) {
      const el = document.createElement('button')
      el.type = 'button'
      if (label && typeof label === 'object') el.innerHTML = label.html
      else el.textContent = String(label)
      el.title = title
      el.setAttribute('aria-label', title)
      if (extra) extra(el)
      el.addEventListener('click', onClick)
      return el
    }
    function element (tag, className, text) {
      const el = document.createElement(tag)
      if (className) el.className = className
      if (text != null) el.textContent = text
      return el
    }

    const STATUS_TEXT = { idle: '未开始', playing: '播放中', paused: '已暂停', done: '已结束', error: '播放出错' }

    function controlButtons () {
      const steps = stepsFor(state.scenario)
      const playing = state.status === 'playing'
      const disabled = !state.scenario
      return {
        restart: makeButton({ html: ICONS.restart }, '重播（R）', () => restart(), b => { b.classList.add('icon'); b.disabled = disabled }),
        back: makeButton({ html: ICONS.prev }, '上一步（←）', () => stepBack(),
          b => { b.classList.add('icon'); b.disabled = disabled || busy || state.index <= 0 }),
        play: makeButton({ html: playing ? ICONS.pause : ICONS.play },
          playing ? '暂停（空格）' : (state.status === 'done' ? '重播（空格）' : '播放（空格）'),
          () => (playing ? pause() : play()), b => { b.classList.add('play'); b.disabled = disabled }),
        step: makeButton({ html: ICONS.step }, '单步（→）', () => step(),
          b => { b.classList.add('icon'); b.disabled = disabled || busy || state.index >= steps.length })
      }
    }

    function counterText () {
      const steps = stepsFor(state.scenario)
      return steps.length ? `${Math.min(state.index, steps.length)} / ${steps.length}` : ''
    }

    function renderRail () {
      rail.innerHTML = ''
      const floating = layout === 'float'
      if (floating) {
        const grip = element('span', 'grip')
        grip.innerHTML = ICONS.grip
        grip.title = '拖动移动位置'
        const counter = element('span', 'counter', counterText())
        counter.title = '已完成步数'
        const controls = controlButtons()
        const start = element('div', 'rail-start')
        // 左侧：拖动、进度、重播、上一步；中间只放播放键，保证它在播放条正中；右侧：单步、展开。
        start.append(grip, counter, controls.restart, controls.back)
        const buttons = element('div', 'rail-buttons')
        buttons.append(controls.play)
        const end = element('div', 'rail-end')
        end.append(controls.step, element('div', 'rail-sep'),
          makeButton({ html: ICONS.popout }, '展开演示面板', () => setOpen(true), b => b.classList.add('icon')))
        rail.append(start, buttons, end)
        return
      }
      rail.appendChild(makeButton({ html: dock === 'left' ? ICONS.right : ICONS.left }, '展开演示侧栏', () => setOpen(true),
        b => b.classList.add('icon')))
      rail.appendChild(element('div', 'rail-sep'))
      const docked = controlButtons()
      rail.append(docked.restart, docked.back, docked.play, docked.step, element('span', 'counter', counterText()))
    }

    function renderHead () {
      head.innerHTML = ''
      const row = element('div', 'head-row')
      const text = element('div', 'head-text')
      text.appendChild(element('div', 'side-title', config.title || (plan && plan.title) || '功能演示'))
      if (plan && (config.title || plan.source)) {
        const file = plan.source ? String(plan.source).split(/[\\/]/).pop() : null
        const parts = [config.title ? plan.title : null, file, plan.generated_at].filter(Boolean)
        if (parts.length) {
          const sub = element('div', 'side-sub', parts.join(' · '))
          sub.title = [config.title ? plan.title : null, plan.source, plan.generated_at].filter(Boolean).join('\n')
          text.appendChild(sub)
        }
      }
      row.appendChild(text)
      const floating = layout === 'float'
      if (floating) text.title = '拖动标题栏移动位置'
      row.appendChild(makeButton({ html: floating ? ICONS.dock : ICONS.popout },
        floating ? '停靠到页面侧边' : '改为悬浮窗（可拖动，不占页面宽度）', () => setLayout(floating ? 'dock' : 'float'),
        b => b.classList.add('icon')))
      row.appendChild(makeButton({ html: floating ? ICONS.minus : (dock === 'left' ? ICONS.left : ICONS.right) },
        floating ? '收起为播放条' : '收起演示侧栏', () => setOpen(false), b => b.classList.add('icon')))
      head.appendChild(row)
      if (variants.length > 1) {
        const group = element('div', 'variants')
        group.setAttribute('role', 'group')
        group.setAttribute('aria-label', '方案')
        for (const item of variants) {
          const label = String(item.name || item.id)
          const el = makeButton(label, item.summary ? `${label}：${item.summary}` : label,
            () => setVariant(item.id), b => b.setAttribute('aria-pressed', String(item.id === state.variant)))
          el.setAttribute('aria-label', label)
          group.appendChild(el)
        }
        head.appendChild(group)
        const current = variants.find(item => item.id === state.variant)
        if (current && current.summary) head.appendChild(element('div', 'variant-summary', current.summary))
      }
    }

    function renderPlayer () {
      const focusedStep = root.activeElement?.dataset.step
      player.innerHTML = ''
      const steps = stepsFor(state.scenario)
      const label = sectionTitle('当前场景', '')
      if (state.scenario) {
        label.lastChild.replaceWith(element('span', `pill ${state.status}`, STATUS_TEXT[state.status] || ''))
      }
      player.appendChild(label)

      const now = element('div', 'now')
      const nowTask = activeTask()
      if (nowTask) now.appendChild(element('span', 'chip', nowTask))
      const scenarioName = state.scenario ? String(state.scenario.name || state.scenario.id) : '当前方案没有演示场景'
      const nowName = element('span', 'now-name', withoutTask(scenarioName, nowTask))
      nowName.title = scenarioName
      now.appendChild(nowName)
      player.appendChild(now)
      if (!state.scenario) return

      if (steps.length) {
        const track = element('div', 'track')
        track.setAttribute('role', 'group')
        track.setAttribute('aria-label', '演示步骤')
        const focusIndex = Number(focusedStep ?? Math.min(state.index, steps.length - 1))
        const showProgress = state.status !== 'idle'
        let previous
        steps.forEach((item, i) => {
          const task = stepTask(item)
          const title = `跳到第 ${i + 1} 步${task ? ` · ${task}` : ''}：${item.caption || item.action || ''}`
          const seg = makeButton('', title, () => seekToStep(i, true), button => {
            button.classList.add('seg')
            button.dataset.step = String(i)
            button.tabIndex = i === focusIndex ? 0 : -1
            button.disabled = busy && mode !== 'play'
          })
          if (i > 0 && task !== previous) seg.classList.add('boundary')
          previous = task
          if (i < state.index || state.status === 'done') seg.classList.add('done')
          else if (i === state.index && showProgress) {
            seg.classList.add('current')
            seg.setAttribute('aria-current', 'step')
          }
          else if (nowTask && task === nowTask) seg.classList.add('in-task')
          track.appendChild(seg)
        })
        track.addEventListener('keydown', event => {
          const index = Number(event.target.dataset.step)
          const next = { ArrowLeft: index - 1, ArrowRight: index + 1, Home: 0, End: steps.length - 1 }[event.key]
          if (next === undefined) return
          event.preventDefault()
          track.children[Math.max(0, Math.min(next, steps.length - 1))]?.focus()
        })
        track.addEventListener('focusin', event => {
          const previousFocus = track.querySelector('[tabindex="0"]')
          if (previousFocus) previousFocus.tabIndex = -1
          event.target.tabIndex = 0
        })
        player.appendChild(track)
        if (focusedStep !== undefined) track.children[focusIndex]?.focus({ preventScroll: true })
      }

      // 当前步骤说明：未开始时提示步数，出错时显示原因。
      const current = currentStep()
      let text = ''
      if (rewindTarget !== null) text = `正在跳到第 ${rewindTarget + 1} 步…`
      else if (state.status === 'error') text = state.error
      else if (state.status === 'done') text = '演示结束'
      else if (state.status === 'idle' && state.index === 0) text = `共 ${steps.length} 步，可点击进度条跳转`
      else if (current) {
        const n = Math.min(state.index, steps.length - 1) + 1
        const prefix = state.status === 'paused' && !busy ? '下一步' : `步骤 ${n}`
        text = `${prefix}：${current.caption || current.action || ''}`
      }
      const line = element('div', 'step-text', text)
      line.title = text
      if (state.status === 'error') line.classList.add('error')
      player.appendChild(line)

      const controlsRow = element('div', 'controls')
      const buttons = element('div', 'buttons')
      const controls = controlButtons()
      buttons.append(controls.restart, controls.back, controls.play, controls.step)
      const counter = element('span', 'counter', counterText())
      counter.title = '已完成步数'
      controlsRow.append(counter, buttons, makeButton(`${state.speed}×`, '播放速度', () => {
        state.speed = SPEEDS[(SPEEDS.indexOf(state.speed) + 1) % SPEEDS.length]; render()
      }, b => b.classList.add('speed')))
      player.appendChild(controlsRow)
    }

    function scenarioForTask (id) {
      return scenariosFor(state.variant).find(item => (item.tasks || []).includes(id)) || null
    }

    function taskName (task) {
      const text = task.title || task.requirement || task.deliverable || ''
      return text.split('\n')[0]
    }

    // 场景名以任务编号开头时，在已显示该编号的位置省略它。
    function withoutTask (name, taskId) {
      name = String(name)
      if (!taskId || !name.startsWith(taskId)) return name
      return name.slice(taskId.length).replace(/^[\s·:：-]+/, '') || name
    }

    function scenarioRow (item, taskId) {
      const name = String(item.name || item.id)
      const shown = withoutTask(name, taskId)
      const current = Boolean(state.scenario && state.scenario.id === item.id)
      const playingNow = current && state.status === 'playing'
      const li = element('li')
      li.appendChild(makeButton('', `选择「${name}」`, () => { if (!current) setScenario(item.id) }, b => {
        b.classList.add('scen')
        if (current) { b.classList.add('current'); b.setAttribute('aria-current', 'true') }
        b.dataset.scenario = item.id
        b.innerHTML = playingNow ? ICONS.playing : current ? ICONS.play : ICONS.dot
        b.append(element('span', 'scen-name', shown), element('span', 'scen-steps', `${stepsFor(item).length} 步`))
      }))
      return li
    }

    function sectionTitle (title, count) {
      const el = element('div', 'section-title')
      el.append(element('span', null, title), element('span', 'count', count || ''))
      return el
    }

    function matches (text, query) {
      return String(text || '').toLowerCase().includes(query)
    }

    function renderList () {
      const scrollTop = list.scrollTop
      list.innerHTML = ''
      const all = scenariosFor(state.variant)
      const query = filter.trim().toLowerCase()
      const scenarioMatch = item => !query || matches(item.name || item.id, query) || matches(item.id, query)
      search.hidden = !((plan && plan.tasks.length > 6) || all.length > 8)
      let shownCount = 0

      if (plan) {
        const covered = plan.tasks.filter(task => scenarioForTask(task.id)).length
        list.appendChild(sectionTitle('需求与场景', `${plan.tasks.length} 个需求 · ${all.length} 个场景 · 已覆盖 ${covered} 个`))
        const active = activeTask()
        const fields = config.planFields || [['requirement', '需求与现状'], ['deliverable', '交付结果'], ['acceptance', '验收场景'], ['dependency', '前置依赖']]
        for (const task of plan.tasks) {
          const linked = all.filter(item => (item.tasks || []).includes(task.id))
          const taskHit = !query || [task.id, taskName(task), task.status].some(value => matches(value, query))
          const shownScenarios = taskHit ? linked : linked.filter(scenarioMatch)
          if (!taskHit && !shownScenarios.length) continue
          shownCount++
          const open = expanded.has(task.id)
          const card = element('section', 'task')
          if (task.id === active) card.classList.add('active')
          card.appendChild(makeButton('', open ? '收起需求详情' : '展开需求详情', () => {
            if (expanded.has(task.id)) expanded.delete(task.id); else expanded.add(task.id)
            renderList()
          }, b => {
            b.classList.add('task-head')
            b.setAttribute('aria-expanded', String(open))
            b.setAttribute('aria-label', `${task.id} ${taskName(task)}`)
            const caret = element('span', 'caret')
            caret.innerHTML = ICONS.right
            const name = element('span', 'task-name', taskName(task))
            name.title = taskName(task)
            const copy = element('span', 'task-copy')
            copy.appendChild(name)
            if (task.status) { const st = element('span', 'task-status', task.status); st.title = task.status; copy.appendChild(st) }
            b.append(element('span', 'chip', task.id), copy, caret)
          }))
          if (open) {
            const body = element('div', 'task-body')
            const dl = element('dl')
            for (const [key, label] of fields) {
              if (!task[key]) continue
              dl.append(element('dt', null, label), element('dd', null, task[key]))
            }
            body.appendChild(dl)
            card.appendChild(body)
          }
          if (shownScenarios.length) {
            const ul = element('ul', 'scens')
            for (const item of shownScenarios) ul.appendChild(scenarioRow(item, task.id))
            card.appendChild(ul)
          } else {
            card.appendChild(element('div', 'scen-none', '当前方案暂无演示'))
          }
          list.appendChild(card)
        }
        const taskIds = new Set(plan.tasks.map(task => task.id))
        const others = all.filter(item => !(item.tasks || []).some(id => taskIds.has(id))).filter(scenarioMatch)
        if (others.length) {
          shownCount++
          list.appendChild(sectionTitle('其他场景', `${others.length} 个`))
          const ul = element('ul', 'scens')
          for (const item of others) ul.appendChild(scenarioRow(item, null))
          list.appendChild(ul)
        }
      } else {
        const shown = all.filter(scenarioMatch)
        shownCount = shown.length
        if (shown.length) {
          list.appendChild(sectionTitle('演示场景', `${all.length} 个`))
          const ul = element('ul', 'scens')
          for (const item of shown) ul.appendChild(scenarioRow(item, null))
          list.appendChild(ul)
        }
      }
      if (!shownCount) list.appendChild(element('div', 'empty', query ? '没有匹配的需求或场景' : '当前方案没有演示场景'))
      list.scrollTop = scrollTop

      // 播放的场景变化时，把它滚动到可见位置。
      const key = state.scenario ? `${state.variant}/${state.scenario.id}` : ''
      if (key && key !== scrolledTo) {
        const row = list.querySelector('.scen.current')
        if (row) { row.scrollIntoView({ block: 'nearest' }); scrolledTo = key }
      }
    }

    function render () {
      ensureContainer()
      updateDataset()
      side.classList.toggle('open', sideOpen)
      side.classList.toggle('float', layout === 'float')
      side.classList.toggle('playing', state.status === 'playing')
      syncResizeHandle()
      if (showUI) {
        if (sideOpen) { renderHead(); renderPlayer(); renderList() } else renderRail()
      }
      applyOffset()
      placeFloat()
      listeners.forEach(fn => { try { fn(api) } catch (error) { console.error(error) } })
    }

    let lastKey = ''
    function applyRing (rect) {
      const x = Math.round(rect.left - 4)
      const y = Math.round(rect.top - 4)
      const w = Math.round(rect.width + 8)
      const h = Math.round(rect.height + 8)
      ring.style.transform = `translate(${x}px, ${y}px)`
      ring.style.width = `${w}px`
      ring.style.height = `${h}px`
      if (spotlight) {
        dim.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x}px ${y}px, ${x}px ${y + h}px, ${x + w}px ${y + h}px, ${x + w}px ${y}px, ${x}px ${y}px)`
        dim.classList.add('on')
      }
    }

    // 只在目标位置或视口变化时更新，避免每帧强制重排。
    function track () {
      cancelAnimationFrame(frame)
      if (!highlighted) return
      const loop = () => {
        if (!highlighted || !visible(highlighted)) { clearHighlight(); placeCaption(null); return }
        const rect = highlightRect()
        const key = rect ? [rect.left, rect.top, rect.width, rect.height, global.innerWidth, global.innerHeight]
          .map(v => Math.round(v)).join(',') : ''
        if (key !== lastKey) {
          lastKey = key
          ring.classList.toggle('on', !!rect)
          if (rect) applyRing(rect)
          else dim.classList.remove('on')
          yieldSide(rect)
          placeCaption(rect)
        }
        frame = requestAnimationFrame(loop)
      }
      loop()
    }

    function safeArea () {
      const vw = global.innerWidth
      const vh = global.innerHeight
      const area = { top: 8, bottom: vh - 8, left: 8, right: vw - 8 }
      if (showUI && layout === 'dock' && side.isConnected) {
        const box = side.getBoundingClientRect()
        if (box.width) {
          if (dock === 'left') area.left = Math.max(area.left, box.right + 10)
          else area.right = Math.min(area.right, box.left - 10)
        }
      }
      return area
    }

    function highlightRect () {
      if (!highlighted) return null
      const bounds = highlighted.getBoundingClientRect()
      if (!regionClips) return bounds
      const area = safeArea()
      let left = Math.max(bounds.left, area.left)
      let top = Math.max(bounds.top, area.top)
      let right = Math.min(bounds.right, area.right)
      let bottom = Math.min(bounds.bottom, area.bottom)
      for (const { parent, x, y } of regionClips) {
        const clip = parent.getBoundingClientRect()
        if (x) { left = Math.max(left, clip.left); right = Math.min(right, clip.right) }
        if (y) { top = Math.max(top, clip.top); bottom = Math.min(bottom, clip.bottom) }
      }
      return right > left && bottom > top ? new DOMRect(left, top, right - left, bottom - top) : null
    }

    function placeCaption (rect) {
      if (!caption.classList.contains('on')) return
      const area = safeArea()
      const box = { width: caption.offsetWidth, height: caption.offsetHeight }
      let top
      let left
      if (rect) {
        top = rect.bottom + 14
        if (top + box.height > area.bottom) top = rect.top - box.height - 14
        if (top < area.top) top = area.bottom - box.height
        left = rect.left + rect.width / 2 - box.width / 2
      } else {
        top = area.bottom - box.height - 6
        left = (area.left + area.right) / 2 - box.width / 2
      }
      const y = Math.round(Math.max(area.top, Math.min(top, area.bottom - box.height)))
      const x = Math.round(Math.max(area.left, Math.min(left, area.right - box.width)))
      caption.style.top = `${y}px`
      caption.style.left = `${x}px`
    }

    // 原生模态 <dialog> 位于浏览器顶层且令其余页面不可交互，浮层需挂进当前最上层的模态框。
    const usePopover = typeof host.showPopover === 'function'
    if (usePopover) {
      host.setAttribute('popover', 'manual')
      host.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;' +
        'padding:0;border:0;background:transparent;overflow:visible;pointer-events:none;'
    }
    function ensureContainer () {
      if (destroyed) return
      let container = null
      try {
        const modals = document.querySelectorAll('dialog:modal')
        container = modals[modals.length - 1] || null
      } catch (_) { container = null }
      container = container || document.body || document.documentElement
      if (host.parentNode !== container) container.appendChild(host)
      if (usePopover && !host.matches(':popover-open')) {
        try { host.showPopover() } catch (_) { /* 未连接或已打开 */ }
      }
    }

    function highlight (el, region) {
      ensureContainer()
      highlighted = el
      regionClips = null
      cursor.classList.toggle('on', !region)
      if (region) {
        regionClips = []
        for (let parent = el.parentElement; parent; parent = parent.parentElement) {
          const { overflowX, overflowY } = global.getComputedStyle(parent)
          const x = overflowX !== 'visible'
          const y = overflowY !== 'visible'
          if (x || y) regionClips.push({ parent, x, y })
        }
      } else {
        const rect = el.getBoundingClientRect()
        const x = rect.left + Math.min(rect.width * 0.6, rect.width - 6)
        const y = rect.top + rect.height * 0.6
        cursor.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
      }
      lastKey = null
      track()
    }

    function clearHighlight () {
      highlighted = null
      regionClips = null
      cancelAnimationFrame(frame)
      ring.classList.remove('on')
      ring.classList.remove('press')
      dim.classList.remove('on')
      cursor.classList.remove('on')
      side.classList.remove('yield')
    }

    function showCaption (text, position, total, label, ref) {
      clearTimeout(captionTimer)
      ensureContainer()
      if (!text) { caption.classList.remove('on'); return }
      caption.innerHTML = ''
      const meta = document.createElement('div')
      meta.className = 'meta'
      const index = document.createElement('span')
      index.textContent = label || `步骤 ${position} / ${total}`
      meta.appendChild(index)
      if (ref) {
        const tag = document.createElement('span')
        tag.className = 'ref'
        tag.textContent = ref
        meta.appendChild(tag)
      }
      caption.append(meta, document.createTextNode(text))
      caption.classList.add('on')
      if (highlighted && !visible(highlighted)) clearHighlight()
      placeCaption(highlightRect())
    }

    function hideOverlay () {
      clearTimeout(captionTimer)
      clearHighlight()
      caption.classList.remove('on')
      cursor.classList.remove('on')
    }

    // ---------- 播放 ----------
    function context (stepItem, signal) {
      return {
        demo: api,
        variant: state.variant,
        scenario: state.scenario,
        step: stepItem,
        signal,
        sleep: ms => sleep(ms / state.speed, signal),
        $: selector => document.querySelector(selector),
        waitFor: (selector, timeout) => waitForElement(selector, timeout || 5000, signal)
      }
    }

    async function runStep (stepItem, position, total, signal, fast) {
      const action = stepItem.action || (stepItem.target ? 'click' : 'caption')
      // 定位步骤时保留动作与等待元素，压缩停顿、跳过高亮和说明。
      const scaled = ms => (fast ? Math.min(ms / state.speed, 30) : ms / state.speed)
      if (action !== 'press' && TARGET_ACTIONS.has(action) && !stepItem.target) {
        throw new Error(`步骤 ${position}（${action}）缺少 target`)
      }
      let el = null
      if (stepItem.target && (TARGET_ACTIONS.has(action) || action === 'scroll' || action === 'caption')) {
        el = await waitForElement(stepItem.target, stepItem.timeout || 5000, signal)
      }
      const region = !fast && stepItem.highlight
      const focus = region ? await waitForElement(region, stepItem.timeout || 5000, signal) : el
      if (focus) {
        focus.scrollIntoView({ block: region ? 'nearest' : 'center', inline: 'nearest', behavior: fast ? 'auto' : 'smooth' })
        await sleep(scaled(260), signal)
        if (fast) clearHighlight()
        else highlight(focus, Boolean(region))
      } else if (!fast) {
        clearHighlight()
      }
      if (!fast) showCaption(stepItem.caption, position, total, null, stepRef(stepItem))
      await sleep(scaled(stepItem.before != null ? stepItem.before : DEFAULT_BEFORE), signal)

      switch (action) {
        case 'click':
          ring.classList.add('press')
          for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) pointer(el, type)
          if (typeof el.focus === 'function') el.focus({ preventScroll: true })
          el.click()
          await sleep(scaled(180), signal)
          ring.classList.remove('press')
          break
        case 'fill': {
          el.focus({ preventScroll: true })
          const text = String(stepItem.value != null ? stepItem.value : '')
          if (stepItem.typing === false || fast) {
            const base = stepItem.append && stepItem.typing !== false ? (el.value || '') : ''
            setNativeValue(el, base + text)
          } else {
            const base = stepItem.append ? (el.value || '') : ''
            for (let i = 1; i <= text.length; i++) {
              setNativeValue(el, base + text.slice(0, i))
              await sleep(scaled(stepItem.typeDelay || 55), signal)
            }
            if (!text.length) setNativeValue(el, base)
          }
          el.dispatchEvent(new Event('change', { bubbles: true }))
          break
        }
        case 'select':
          setNativeValue(el, String(stepItem.value))
          el.dispatchEvent(new Event('change', { bubbles: true }))
          break
        case 'hover':
          for (const type of ['pointerover', 'mouseover']) pointer(el, type)
          el.dispatchEvent(new MouseEvent('mouseenter', { bubbles: false }))
          break
        case 'focus':
          el.focus({ preventScroll: true })
          break
        case 'press': {
          const target = el || document.activeElement || document.body
          const init = { key: stepItem.key, bubbles: true, cancelable: true }
          target.dispatchEvent(new KeyboardEvent('keydown', init))
          target.dispatchEvent(new KeyboardEvent('keyup', init))
          break
        }
        case 'scroll':
          if (!el) global.scrollTo({ top: stepItem.y || 0, behavior: 'smooth' })
          break
        case 'navigate':
          if (typeof stepItem.to === 'function') await stepItem.to(context(stepItem, signal))
          else if (typeof config.navigate === 'function') await config.navigate(stepItem.to, context(stepItem, signal))
          else if (String(stepItem.to).startsWith('#')) global.location.hash = stepItem.to
          else { global.history.pushState(null, '', stepItem.to); global.dispatchEvent(new PopStateEvent('popstate')) }
          break
        case 'wait':
          await sleep(scaled(stepItem.ms || 1000), signal)
          break
        case 'call':
          await stepItem.run(context(stepItem, signal))
          break
        case 'waitFor':
        case 'caption':
          break
        default:
          throw new Error(`不支持的步骤动作：${action}`)
      }
      const duration = stepItem.duration != null ? stepItem.duration : DEFAULT_DURATION[action]
      await sleep(scaled(duration || 0), signal)
    }

    // waitFor 是对上一步结果的观察（如保存后的提示），与上一步连续执行；也可用 chain: true 显式连接。
    function chained (stepItem) {
      if (!stepItem || stepItem.chain === false) return false
      return stepItem.chain === true || (stepItem.action || '') === 'waitFor'
    }

    async function prepare (signal) {
      if (state.index === 0 && !prepared) await resetScenario(signal)
    }

    // 回到干净状态：有 setup 时交给它重置，否则依赖步骤本身可重放。
    async function resetScenario (signal) {
      const scenario = state.scenario
      if (!scenario) return
      state.index = 0
      if (typeof scenario.setup === 'function') await scenario.setup(context(null, signal))
      if (!signal.aborted) prepared = true
    }

    async function play () {
      if (destroyed || !state.scenario) return
      if (busy) {
        // 暂停后当前步骤（单步或回退）仍在执行时，记下续播意图，不丢弃这次点击。
        if (mode === 'play' && state.status === 'paused') { state.status = 'playing'; render() }
        else if (mode === 'step' || mode === 'rewind') resumeAfter = true
        return
      }
      if (state.status === 'done') { restart({ autoplay: true }); return }
      const mine = ++run
      if (overlaid()) sideOpen = false
      busy = true
      mode = 'play'
      state.status = 'playing'
      state.error = ''
      render()
      controller = new AbortController()
      const signal = controller.signal
      try {
        await prepare(signal)
        if (mine !== run) return
        const steps = stepsFor(state.scenario)
        while (state.index < steps.length &&
          (state.status === 'playing' || (state.index > 0 && chained(steps[state.index])))) {
          await runStep(steps[state.index], state.index + 1, steps.length, signal)
          if (mine !== run) return
          state.index++
          render()
        }
        if (state.index >= steps.length) finish(steps)
      } catch (error) {
        if (error.name !== 'AbortError' && mine === run) fail(error)
      } finally {
        if (mine === run) {
          busy = false
          mode = null
          controller = null
          render()
        }
      }
    }

    function pause () {
      if (state.status === 'playing') {
        state.status = 'paused'
        render()
      }
    }

    function stepBack () {
      if (destroyed || busy || !state.scenario) return
      const steps = stepsFor(state.scenario)
      if (state.index <= 0) return
      let target = state.index - 1
      while (target > 0 && chained(steps[target])) target--
      if (overlaid()) sideOpen = false
      seekToStep(target)
    }

    function seekToStep (target, focusTrack = false) {
      if (destroyed || !state.scenario || (busy && mode !== 'play')) return
      const wasPlaying = state.status === 'playing'
      stop()
      if (restartMode === 'reload') {
        if (wasPlaying) {
          state.status = 'paused'
          render()
          document.documentElement.dataset.demoResettingPlayback = 'true'
        }
        reload({ variant: state.variant, scenario: state.scenario.id, autoplay: false, speed: state.speed, rewindTo: target, focusTrack })
        return
      }
      resumeRewind(target, focusTrack)
    }

    // 快速重放目标步骤之前的动作，然后停在目标步骤。
    async function rewindRun (target, steps, mine, signal, focusTrack) {
      try {
        await resetScenario(signal)
        if (mine !== run) return
        while (state.index < target) {
          await runStep(steps[state.index], state.index + 1, steps.length, signal, true)
          if (mine !== run) return
          state.index++
        }
        if (target === 0) await previewFirstPage()
      } catch (error) {
        if (error.name !== 'AbortError' && mine === run) fail(error)
      } finally {
        if (mine === run) {
          busy = false
          mode = null
          controller = null
          rewindTarget = null
          clearHighlight()
          const resume = resumeAfter && state.status === 'paused'
          resumeAfter = false
          render()
          if (focusTrack && sideOpen) player.querySelector(`.seg[data-step="${state.index}"]`)?.focus({ preventScroll: true })
          if (resume) play()
        }
      }
    }

    // 重载后回到指定步骤。
    function resumeRewind (target, focusTrack) {
      const steps = stepsFor(state.scenario)
      if (!steps.length) return
      const mine = ++run
      busy = true
      mode = 'rewind'
      rewindTarget = Math.min(target, steps.length - 1)
      state.status = 'paused'
      state.error = ''
      render()
      controller = new AbortController()
      rewindRun(rewindTarget, steps, mine, controller.signal, focusTrack)
    }

    async function step () {
      if (destroyed || busy || !state.scenario) return
      const steps = stepsFor(state.scenario)
      if (state.index >= steps.length) return
      const mine = ++run
      if (overlaid()) sideOpen = false
      busy = true
      mode = 'step'
      resumeAfter = false
      state.status = 'paused'
      state.error = ''
      controller = new AbortController()
      const signal = controller.signal
      render()
      try {
        await prepare(signal)
        if (mine !== run) return
        do {
          await runStep(steps[state.index], state.index + 1, steps.length, signal)
          if (mine !== run) return
          state.index++
          if (state.index < steps.length && chained(steps[state.index])) render()
        } while (state.index < steps.length && chained(steps[state.index]))
        if (state.index >= steps.length) finish(steps)
      } catch (error) {
        if (error.name !== 'AbortError' && mine === run) fail(error)
      } finally {
        if (mine === run) {
          busy = false
          mode = null
          controller = null
          const resume = resumeAfter && state.status === 'paused'
          resumeAfter = false
          render()
          if (resume) play()
        }
      }
    }

    function finish (steps) {
      state.status = 'done'
      hideOverlay()
      if (!state.scenario.end) return
      showCaption(state.scenario.end, steps.length, steps.length, '演示结束')
      const hold = config.endDuration != null ? config.endDuration : 3000
      if (hold > 0) captionTimer = setTimeout(() => caption.classList.remove('on'), hold)
    }

    function fail (error) {
      state.status = 'error'
      state.error = error && error.message ? error.message : String(error)
      showCaption(`播放中断：${state.error}。可点击 ↺ 重播从头演示。`, state.index + 1, stepsFor(state.scenario).length)
      console.error('[demo-kit]', error)
    }

    function stop () {
      run++
      clearTimeout(autoplayTimer)
      if (controller) controller.abort()
      controller = null
      busy = false
      mode = null
      resumeAfter = false
      prepared = false
      rewindTarget = null
      hideOverlay()
    }

    function reload (next) {
      if (next.panel === undefined) next.panel = sideOpen
      const stored = storeSet(PENDING_KEY, JSON.stringify(next))
      // 单 HTML（file: 等非 http 协议）里应用用 pushState 改过地址，当前地址不是真实文件，刷新会加载失败；回到最初加载的地址。
      const url = new URL(/^https?:$/.test(global.location.protocol) ? global.location.href : entryHref)
      for (const key of ['variant', 'scenario', 'autoplay', 'speed', 'panel', 'layout', 'rewind', 'focusStep']) url.searchParams.delete(key)
      if (!stored) {
        // 无法使用 sessionStorage（如沙箱 iframe）时，把下一次的状态写进 URL。
        if (next.variant) url.searchParams.set('variant', next.variant)
        if (next.scenario) url.searchParams.set('scenario', next.scenario)
        if (next.autoplay) url.searchParams.set('autoplay', '1')
        if (next.speed && next.speed !== 1) url.searchParams.set('speed', String(next.speed))
        if (next.rewindTo !== undefined) url.searchParams.set('rewind', String(next.rewindTo))
        if (next.focusTrack) url.searchParams.set('focusStep', '1')
        url.searchParams.set('panel', next.panel ? '1' : '0')
        if (layout === 'float') url.searchParams.set('layout', 'float')
      }
      if (url.href.split('#')[0] === global.location.href.split('#')[0]) {
        // 文件演示切换 hash 只会重新路由，需要显式重载以重置 Mock。
        if (url.href !== global.location.href) global.history.replaceState(global.history.state, '', url.href)
        global.location.reload()
      } else global.location.replace(url.href)
    }

    function restart (options) {
      const autoplay = !options || options.autoplay !== false
      stop()
      if (restartMode === 'reload') {
        reload({ variant: state.variant, scenario: state.scenario && state.scenario.id, autoplay, speed: state.speed })
        return
      }
      state.index = 0
      state.status = 'idle'
      render()
      if (autoplay) play()
    }

    function setVariant (id) {
      if (id === state.variant || !variants.some(item => item.id === id)) return
      stop()
      storeSet(VARIANT_KEY, id)
      if (variantMode === 'reload') {
        const keep = pickScenarioFor(id, state.scenario && state.scenario.id)
        reload({ variant: id, scenario: keep, autoplay: false, speed: state.speed })
        return
      }
      state.variant = id
      state.scenario = pickScenario(state.scenario && state.scenario.id)
      state.index = 0
      state.status = 'idle'
      if (typeof config.onVariantChange === 'function') config.onVariantChange(id, api)
      render()
    }

    function pickScenarioFor (variant, id) {
      const list = scenarios.filter(item => !item.variants || item.variants.includes(variant))
      return (list.find(item => item.id === id) || list[0] || {}).id || null
    }

    function playScenario (id) {
      const target = scenariosFor(state.variant).find(item => item.id === id)
      if (!target) return
      if (state.scenario && target.id === state.scenario.id) {
        if (state.status === 'idle' || state.status === 'paused') play()
        else if (state.status !== 'playing') restart({ autoplay: true })
        return
      }
      stop()
      // 页面尚未被演示改动过（idle）时原地切换，否则按重播方式重置。
      if (restartMode === 'reload' && state.status !== 'idle') {
        reload({ variant: state.variant, scenario: target.id, autoplay: true, speed: state.speed })
        return
      }
      state.scenario = target
      state.index = 0
      state.status = 'idle'
      render()
      play()
    }

    function playTask (taskId) {
      const target = scenarioForTask(taskId)
      if (target) playScenario(target.id)
    }

    function setScenario (id) {
      stop()
      if (restartMode === 'reload' && state.status !== 'idle') {
        reload({ variant: state.variant, scenario: id, autoplay: false, speed: state.speed })
        return
      }
      state.scenario = pickScenario(id)
      state.index = 0
      state.status = 'idle'
      render()
      previewFirstPage()
    }

    // 选中场景后先停在第一步的页面：第一步是跳转时先执行跳转，不播放、不显示说明。
    function previewFirstPage () {
      const first = state.scenario && stepsFor(state.scenario)[0]
      if (!first || first.action !== 'navigate' || typeof first.to === 'function') return
      return Promise.resolve()
        .then(() => (typeof config.navigate === 'function'
          ? config.navigate(first.to, context(first, new AbortController().signal))
          : (String(first.to).startsWith('#') ? (global.location.hash = first.to) : (global.history.pushState(null, '', first.to), global.dispatchEvent(new PopStateEvent('popstate'))))))
        .catch(() => {})
    }

    // 演示时用户自己点击页面，视为接管：暂停自动播放。
    function onPointer (event) {
      if (!event.isTrusted || event.composedPath().includes(host)) return
      if (sideOpen && overlaid()) { setOpen(false); return }
      if (state.status === 'playing') pause()
    }
    function onKey (event) {
      if (!event.isTrusted || config.keyboard === false || event.metaKey || event.ctrlKey || event.altKey) return
      const path = event.composedPath()
      const target = path[0]
      if (path.includes(host)) return
      if (target && target.nodeType === 1 && target !== document.body && target !== document.documentElement) {
        if (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT|BUTTON|A|SUMMARY|VIDEO|AUDIO|IFRAME)$/.test(target.tagName)) return
        const role = target.getAttribute('role') || ''
        if (/^(button|link|tab|menuitem\w*|option|checkbox|radio|switch|slider|spinbutton|combobox|listbox|textbox|treeitem|gridcell)$/.test(role)) return
      }
      if (event.key === ' ') { event.preventDefault(); state.status === 'playing' ? pause() : play() }
      else if (event.key === 'ArrowRight') { event.preventDefault(); step() }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); stepBack() }
      else if (event.key === 'r' || event.key === 'R') { restart() }
    }
    function onResize () {
      setSideWidth(sideWidth)
      applyOffset()
      placeFloat()
      placeCaption(highlightRect())
    }
    global.addEventListener('pointerdown', onPointer, true)
    global.addEventListener('keydown', onKey, true)
    global.addEventListener('resize', onResize)
    // 弹窗可能由演示步骤、单步或用户手动操作打开 / 关闭，持续检查浮层所在的容器。
    const containerTimer = setInterval(ensureContainer, 250)

    const api = {
      get variant () { return state.variant },
      get scenario () { return state.scenario },
      get status () { return state.status },
      get stepIndex () { return state.index },
      get error () { return state.error },
      variants,
      play,
      pause,
      step,
      stepBack,
      restart,
      setVariant,
      setScenario,
      setLayout,
      get layout () { return layout },
      /** 设置侧栏宽度（像素），会限制在可调范围内；按当前形态记住。 */
      setSideWidth (width) {
        savedWidths[layout] = Number(width) || configuredWidth
        setSideWidth(savedWidths[layout])
        applyOffset()
        saveUi()
        placeCaption(highlightRect())
      },
      get sideWidth () { return sideWidth },
      playScenario,
      playTask,
      get plan () { return plan },
      subscribe (fn) { listeners.add(fn); return () => listeners.delete(fn) },
      destroy () {
        if (destroyed) return
        stop()
        destroyed = true
        clearTimeout(autoplayTimer)
        document.removeEventListener('DOMContentLoaded', mount)
        global.removeEventListener('pointerdown', onPointer, true)
        global.removeEventListener('keydown', onKey, true)
        global.removeEventListener('resize', onResize)
        clearInterval(containerTimer)
        host.remove()
        offsetStyle.remove()
        listeners.clear()
      }
    }

    function mount () {
      if (destroyed) return
      ensureContainer()
      render()
      const rewindTo = Number(params.get('rewind') ?? pending?.rewindTo ?? -1)
      if (Number.isInteger(rewindTo) && rewindTo >= 0 && state.scenario) {
        resumeRewind(rewindTo, params.get('focusStep') === '1' || pending?.focusTrack)
        return
      }
      const autoplay = params.get('autoplay') === '1' || (pending && pending.autoplay) || config.autoplay
      if (!autoplay && state.scenario && (params.get('scenario') || (pending && pending.scenario))) previewFirstPage()
      if (autoplay && state.scenario) autoplayTimer = setTimeout(play, config.autoplayDelay != null ? config.autoplayDelay : 600)
    }
    if (document.body) mount()
    else document.addEventListener('DOMContentLoaded', mount, { once: true })
    updateDataset()
    return api
  }

  global.DemoKit = { createDemo, getVariant, version: '1.2.0' }
})(typeof window !== 'undefined' ? window : globalThis)
