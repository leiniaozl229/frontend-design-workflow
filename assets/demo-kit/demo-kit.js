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

    /* 播放条 */
    .bar { position: fixed; left: 50%; transform: translateX(-50%); width: min(1040px, calc(100vw - 24px));
      padding: 8px 10px 8px; border-radius: 16px; background: rgba(23,24,47,.95); color: #ecebff; font-size: 13px;
      box-shadow: 0 14px 40px rgba(10,10,40,.32); pointer-events: auto; transition: opacity .2s ease; }
    .bar.bottom { bottom: 12px; }
    .bar.top { top: 12px; }
    .track { display: flex; gap: 2px; height: 4px; margin: 0 4px 8px; }
    .seg { flex: 1; border-radius: 2px; background: rgba(255,255,255,.16); transition: background .2s ease; }
    .seg.boundary { margin-left: 5px; }
    .seg.in-task { background: rgba(124,124,255,.35); }
    .seg.done { background: var(--accent); }
    .seg.current { background: #fff; }
    .bar.playing .seg.current { animation: pulse 1s ease-in-out infinite; }
    @keyframes pulse { 50% { opacity: .35; } }
    @media (prefers-reduced-motion: reduce) { .bar.playing .seg.current { animation: none; } .ring, .cursor, .dim { transition: opacity .2s ease; } }
    .row { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .zone { display: flex; align-items: center; gap: 4px; min-width: 0; }
    .info { flex: 1 1 auto; }
    .title { font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 220px; padding-left: 4px; }
    .now { flex: none; padding: 1px 8px; border-radius: 999px; background: rgba(124,124,255,.28); color: #fff; font-size: 12px; white-space: nowrap; }
    .controls { flex: none; gap: 6px; }
    .meta-zone { flex: none; justify-content: flex-end; }
    .divider { flex: none; width: 1px; height: 20px; background: var(--line); }
    button, select { border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; border-radius: 9px;
      padding: 6px 9px; white-space: nowrap; display: inline-flex; align-items: center; justify-content: center; gap: 4px; }
    button:hover, select:hover { background: rgba(255,255,255,.1); }
    button:focus-visible, select:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
    button:disabled { opacity: .35; cursor: default; background: transparent; }
    select { max-width: 200px; overflow: hidden; text-overflow: ellipsis; color: #fff; padding-right: 6px; }
    .scenario-name { max-width: 200px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: rgba(255,255,255,.62); padding: 0 6px; }
    option { color: #17182f; background: #fff; }
    .icon { width: 34px; height: 34px; padding: 0; }
    .play { width: 40px; height: 40px; padding: 0; border-radius: 50%; background: #fff; color: var(--ink); }
    .play:hover { background: #e4e4ff; }
    .play svg { width: 20px; height: 20px; }
    .variants { display: flex; gap: 2px; padding: 3px; border-radius: 11px; background: rgba(255,255,255,.08); }
    .variants button { padding: 5px 11px; color: var(--muted); }
    .variants button[aria-pressed="true"] { background: #fff; color: var(--ink); font-weight: 600; }
    .counter { min-width: 46px; text-align: center; color: var(--muted); font-variant-numeric: tabular-nums; }
    .toggle-plan[aria-pressed="true"] { background: rgba(124,124,255,.3); color: #fff; }
    .status { color: #ff9aa2; white-space: nowrap; }
    .bar.collapsed { width: auto; padding: 4px; border-radius: 999px; left: auto; right: 12px; transform: none; }
    .bar.collapsed .row { gap: 0; }
    .yield { opacity: .14; }
    .yield:hover { opacity: 1; }

    /* 需求面板 */
    .panel { position: fixed; right: 12px; top: var(--top-space, 12px); bottom: var(--bottom-space, 12px);
      width: min(360px, calc(100vw - 24px)); display: flex; flex-direction: column; border-radius: 16px; overflow: hidden;
      background: #fff; color: var(--ink-2); font-size: 13px; line-height: 1.55; border: 1px solid #e2e2f1;
      box-shadow: 0 18px 48px rgba(20,20,60,.22); pointer-events: auto; transition: opacity .2s ease; }
    .panel[hidden] { display: none; }
    .panel-head { flex: none; display: flex; align-items: flex-start; gap: 8px; padding: 14px 14px 10px; border-bottom: 1px solid #eeeef7; }
    .panel-head > div { flex: 1; min-width: 0; }
    .panel-title { font-weight: 700; font-size: 15px; color: var(--ink); }
    .panel-source { color: #7b7da5; font-size: 11px; word-break: break-all; margin-top: 2px; }
    .panel-stats { color: #7b7da5; font-size: 12px; margin-top: 6px; }
    .panel .close { color: #6b6d94; padding: 4px 8px; }
    .panel .close:hover { background: #f0f0fa; }
    .tasks { flex: 1; overflow: auto; padding: 8px 10px 12px; }
    .task { border-radius: 12px; border: 1px solid #ececf6; background: #fff; margin-top: 8px; transition: border-color .2s ease, box-shadow .2s ease; }
    .task.related { border-color: #d6d6f5; }
    .task.active { border-color: var(--accent-strong); box-shadow: 0 0 0 3px rgba(91,91,214,.14); }
    .task-head { display: flex; align-items: center; gap: 6px; padding: 6px 6px 6px 4px; }
    .task-toggle { flex: 1; min-width: 0; justify-content: flex-start; text-align: left; color: var(--ink); padding: 4px 6px; }
    .task-toggle:hover, .task-play:hover { background: #f2f2fb; }
    .task-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
    .chip { flex: none; padding: 0 7px; border-radius: 999px; background: var(--ink-2); color: #fff; font-size: 11px; font-weight: 650; line-height: 18px; }
    .task.active .chip:first-child { background: var(--accent-strong); }
    .state { flex: none; padding: 0 7px; border-radius: 999px; background: #f0f0f8; color: #55577f; font-size: 11px; line-height: 18px; }
    .task-play { flex: none; width: 30px; height: 30px; padding: 0; color: var(--accent-strong); }
    .task-play svg { width: 16px; height: 16px; }
    .task-none { flex: none; color: #9a9cbd; font-size: 11px; padding-right: 6px; }
    .task-body { padding: 0 14px 12px; }
    .task-body dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 4px 10px; }
    .task-body dt { color: #7b7da5; white-space: nowrap; }
    .task-body dd { margin: 0; white-space: pre-line; }

    @media (max-width: 720px) {
      .title, .divider { display: none; }
      .row { flex-wrap: wrap; row-gap: 6px; }
      .info { flex-basis: 100%; }
      .controls { order: 2; }
      .variants { order: 1; }
      .meta-zone { order: 3; margin-left: auto; }
      .panel { left: 8px; right: 8px; width: auto; top: auto; height: min(52vh, calc(100vh - var(--bottom-space, 12px) - 20px)); }
    }
  `
  const ICONS = {
    play: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6.5 4.2v11.6L15.8 10z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 4h3.2v12H5.5zM11.3 4h3.2v12h-3.2z" fill="currentColor"/></svg>',
    step: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.5 4.5v11l8-5.5z" fill="currentColor"/><path d="M13.6 4.5h2.1v11h-2.1z" fill="currentColor"/></svg>',
    restart: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4.6 11.2a5.6 5.6 0 1 0 1.6-5.1" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M5.2 2.8v3.8H9" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    list: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7.5 5.5h9M7.5 10h9M7.5 14.5h9" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="4" cy="5.5" r="1.2" fill="currentColor"/><circle cx="4" cy="10" r="1.2" fill="currentColor"/><circle cx="4" cy="14.5" r="1.2" fill="currentColor"/></svg>',
    minimize: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 8l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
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
    let destroyed = false
    let autoplayTimer = 0
    let captionTimer = 0
    let highlighted = null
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

    // ---------- 浮层与工具栏 ----------
    const host = document.createElement('div')
    host.setAttribute('data-demo-kit', '')
    const root = host.attachShadow({ mode: 'open' })
    root.innerHTML = `<style>${STYLE}</style>
      <div class="layer">
        <div class="dim"></div>
        <div class="ring"></div>
        <div class="cursor">${CURSOR_SVG}</div>
        <div class="caption" role="status" aria-live="polite"></div>
        <aside class="panel" aria-label="需求清单" hidden></aside>
        <div class="bar" role="toolbar" aria-label="演示控制"></div>
      </div>`
    const ring = root.querySelector('.ring')
    const dim = root.querySelector('.dim')
    const cursor = root.querySelector('.cursor')
    const caption = root.querySelector('.caption')
    const bar = root.querySelector('.bar')
    const panel = root.querySelector('.panel')
    const layer = root.querySelector('.layer')
    const barPosition = config.toolbarPosition === 'top' ? 'top' : 'bottom'
    bar.classList.add(barPosition)
    const spotlight = config.spotlight !== false
    if (!showUI) bar.style.display = 'none'
    const expanded = new Set()
    const plan = config.plan && Array.isArray(config.plan.tasks) ? config.plan : null
    let panelOpen = false
    if (plan && showUI) {
      if (params.get('panel') === '1' || params.get('panel') === '0') panelOpen = params.get('panel') === '1'
      else if (pending && typeof pending.panel === 'boolean') panelOpen = pending.panel
      else panelOpen = config.planPanel === 'open'
    }
    if (plan) {
      const ids = new Set(plan.tasks.map(task => task.id))
      for (const item of scenarios) {
        for (const id of item.tasks || []) {
          if (!ids.has(id)) console.warn(`[demo-kit] 场景 ${item.id} 关联的任务 ${id} 不在需求清单中`)
        }
      }
    }
    let collapsed = false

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

    function renderBar () {
      const steps = stepsFor(state.scenario)
      const playing = state.status === 'playing'
      const showProgress = state.status !== 'idle'
      bar.classList.toggle('collapsed', collapsed)
      bar.classList.toggle('playing', playing)
      bar.innerHTML = ''
      if (collapsed) {
        const row = document.createElement('div')
        row.className = 'row'
        row.appendChild(makeButton({ html: ICONS.demo }, '展开演示控制', () => { collapsed = false; render() },
          el => el.classList.add('icon')))
        bar.appendChild(row)
        return
      }

      if (steps.length) {
        const track = document.createElement('div')
        track.className = 'track'
        track.setAttribute('role', 'progressbar')
        track.setAttribute('aria-label', '演示进度')
        track.setAttribute('aria-valuemin', '0')
        track.setAttribute('aria-valuemax', String(steps.length))
        track.setAttribute('aria-valuenow', String(Math.min(state.index, steps.length)))
        const active = activeTask()
        let previous
        steps.forEach((item, i) => {
          const seg = document.createElement('div')
          seg.className = 'seg'
          const task = stepTask(item)
          if (i > 0 && task !== previous) seg.classList.add('boundary')
          previous = task
          if (i < state.index || state.status === 'done') seg.classList.add('done')
          else if (i === state.index && showProgress) seg.classList.add('current')
          else if (active && task === active) seg.classList.add('in-task')
          seg.title = `步骤 ${i + 1}${task ? ` · ${task}` : ''}：${item.caption || item.action || ''}`
          track.appendChild(seg)
        })
        bar.appendChild(track)
      }

      const row = document.createElement('div')
      row.className = 'row'
      bar.appendChild(row)
      const zone = (name) => { const el = document.createElement('div'); el.className = `zone ${name}`; row.appendChild(el); return el }
      const divider = () => { const el = document.createElement('div'); el.className = 'divider'; row.appendChild(el) }

      const info = zone('info')
      if (config.title) {
        const title = document.createElement('span')
        title.className = 'title'
        title.textContent = config.title
        title.title = config.title
        info.appendChild(title)
      }
      const list = scenariosFor(state.variant)
      if (list.length === 1) {
        const name = document.createElement('span')
        name.className = 'scenario-name'
        name.textContent = list[0].name || list[0].id
        name.title = '演示场景'
        info.appendChild(name)
      } else if (list.length) {
        const select = document.createElement('select')
        select.title = '选择演示场景'
        select.setAttribute('aria-label', '演示场景')
        for (const item of list) {
          const option = document.createElement('option')
          option.value = item.id
          option.textContent = item.name || item.id
          option.selected = Boolean(state.scenario && item.id === state.scenario.id)
          select.appendChild(option)
        }
        select.addEventListener('change', () => setScenario(select.value))
        info.appendChild(select)
      }
      const nowTask = activeTask()
      if (nowTask) {
        const now = document.createElement('span')
        now.className = 'now'
        now.textContent = `正在演示 ${nowTask}`
        info.appendChild(now)
      }

      if (variants.length > 1) {
        const group = document.createElement('div')
        group.className = 'variants'
        group.setAttribute('role', 'group')
        group.setAttribute('aria-label', '方案')
        for (const item of variants) {
          const label = String(item.name || item.id)
          const el = makeButton(label, item.summary ? `${label}：${item.summary}` : label,
            () => setVariant(item.id), b => b.setAttribute('aria-pressed', String(item.id === state.variant)))
          el.setAttribute('aria-label', label)
          group.appendChild(el)
        }
        row.appendChild(group)
      }

      if (list.length) {
        divider()
        const controls = zone('controls')
        controls.appendChild(makeButton({ html: ICONS.restart }, '重播（R）', () => restart(), b => b.classList.add('icon')))
        controls.appendChild(makeButton({ html: playing ? ICONS.pause : ICONS.play },
          playing ? '暂停（空格）' : (state.status === 'done' ? '重播（空格）' : '播放（空格）'),
          () => (playing ? pause() : play()), b => b.classList.add('play')))
        controls.appendChild(makeButton({ html: ICONS.step }, '单步（→）', () => step(),
          b => { b.classList.add('icon'); b.disabled = busy || state.index >= steps.length }))
        divider()
      }

      const meta = zone('meta-zone')
      if (list.length) {
        const counter = document.createElement('span')
        counter.className = 'counter'
        counter.textContent = `${Math.min(state.index, steps.length)} / ${steps.length}`
        meta.appendChild(counter)
        meta.appendChild(makeButton(`${state.speed}×`, '播放速度', () => {
          state.speed = SPEEDS[(SPEEDS.indexOf(state.speed) + 1) % SPEEDS.length]; renderBar()
        }))
      }
      if (state.error) {
        const status = document.createElement('span')
        status.className = 'status'
        status.textContent = '播放出错'
        status.title = state.error
        meta.appendChild(status)
      }
      if (plan) {
        meta.appendChild(makeButton({ html: `${ICONS.list}<span>需求 ${plan.tasks.length}</span>` }, '显示 / 隐藏需求清单',
          () => { panelOpen = !panelOpen; render() }, b => {
            b.classList.add('toggle-plan')
            b.setAttribute('aria-pressed', String(panelOpen))
          }))
      }
      meta.appendChild(makeButton({ html: ICONS.minimize }, '收起演示控制', () => { collapsed = true; render() }, b => b.classList.add('icon')))
    }

    function scenarioForTask (id) {
      return scenariosFor(state.variant).find(item => (item.tasks || []).includes(id)) || null
    }

    function taskName (task) {
      const text = task.title || task.requirement || task.deliverable || ''
      return text.split('\n')[0]
    }

    function renderPanel () {
      if (!plan) return
      panel.hidden = !panelOpen || collapsed || !showUI
      if (panel.hidden) return
      const active = activeTask()
      const related = new Set((state.scenario && state.scenario.tasks) || [])
      const scrollTop = panel.querySelector('.tasks') ? panel.querySelector('.tasks').scrollTop : 0
      panel.innerHTML = ''

      const head = document.createElement('div')
      head.className = 'panel-head'
      const titles = document.createElement('div')
      const title = document.createElement('div')
      title.className = 'panel-title'
      title.textContent = plan.title || '需求清单'
      titles.appendChild(title)
      if (plan.source) {
        const source = document.createElement('div')
        source.className = 'panel-source'
        source.textContent = `来源：${plan.source}${plan.generated_at ? ` · ${plan.generated_at}` : ''}`
        titles.appendChild(source)
      }
      const covered = plan.tasks.filter(task => scenarioForTask(task.id)).length
      const stats = document.createElement('div')
      stats.className = 'panel-stats'
      stats.textContent = `${plan.tasks.length} 个任务 · 当前方案已演示 ${covered} 个`
      titles.appendChild(stats)
      head.append(titles, makeButton('×', '收起需求清单', () => { panelOpen = false; render() }, b => b.classList.add('close')))
      panel.appendChild(head)

      const body = document.createElement('div')
      body.className = 'tasks'
      panel.appendChild(body)
      const fields = config.planFields || [['requirement', '需求与现状'], ['deliverable', '交付结果'], ['acceptance', '验收场景'], ['dependency', '前置依赖']]
      let activeEl = null
      for (const task of plan.tasks) {
        const open = task.id === active || expanded.has(task.id)
        const card = document.createElement('section')
        card.className = 'task'
        if (task.id === active) { card.classList.add('active'); activeEl = card }
        else if (related.has(task.id)) card.classList.add('related')

        const top = document.createElement('div')
        top.className = 'task-head'
        const toggle = makeButton('', open ? '收起详情' : '展开详情', () => {
          if (expanded.has(task.id)) expanded.delete(task.id); else expanded.add(task.id)
          renderPanel()
        }, b => {
          b.classList.add('task-toggle')
          b.setAttribute('aria-expanded', String(open))
          b.setAttribute('aria-label', `${task.id} ${taskName(task)}`)
          const chip = document.createElement('span')
          chip.className = 'chip'
          chip.textContent = task.id
          const name = document.createElement('span')
          name.className = 'task-name'
          name.textContent = taskName(task)
          b.append(chip, name)
        })
        top.appendChild(toggle)
        if (task.status) {
          const status = document.createElement('span')
          status.className = 'state'
          status.textContent = task.status
          top.appendChild(status)
        }
        const linked = scenarioForTask(task.id)
        if (linked) {
          top.appendChild(makeButton({ html: ICONS.play }, `播放「${linked.name || linked.id}」`, () => playTask(task.id),
            b => b.classList.add('task-play')))
        } else {
          const none = document.createElement('span')
          none.className = 'task-none'
          none.textContent = '暂无演示'
          none.title = '当前方案没有关联这个任务的演示场景'
          top.appendChild(none)
        }
        card.appendChild(top)

        if (open) {
          const detail = document.createElement('div')
          detail.className = 'task-body'
          const dl = document.createElement('dl')
          for (const [key, label] of fields) {
            if (!task[key]) continue
            const dt = document.createElement('dt')
            dt.textContent = label
            const dd = document.createElement('dd')
            dd.textContent = task[key]
            dl.append(dt, dd)
          }
          detail.appendChild(dl)
          card.appendChild(detail)
        }
        body.appendChild(card)
      }
      body.scrollTop = scrollTop
      if (activeEl && state.status === 'playing') activeEl.scrollIntoView({ block: 'nearest' })
    }

    // 记录播放条占用的高度，供需求面板和步骤说明避让。
    function measure () {
      const visibleBar = showUI && bar.style.display !== 'none' && bar.isConnected
      const rect = visibleBar ? bar.getBoundingClientRect() : null
      const space = rect && rect.height ? rect.height + 22 : 12
      layer.style.setProperty('--bottom-space', `${barPosition === 'bottom' ? space : 12}px`)
      layer.style.setProperty('--top-space', `${barPosition === 'top' ? space : 12}px`)
    }

    function render () {
      ensureContainer()
      updateDataset()
      renderBar()
      renderPanel()
      measure()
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
        const rect = highlighted.getBoundingClientRect()
        const key = [rect.left, rect.top, rect.width, rect.height, global.innerWidth, global.innerHeight]
          .map(v => Math.round(v)).join(',')
        if (key !== lastKey) {
          lastKey = key
          applyRing(rect)
          yieldTo(rect)
          placeCaption(rect)
        }
        frame = requestAnimationFrame(loop)
      }
      loop()
    }

    // 高亮元素被播放条或需求面板挡住时，让它们暂时变淡。
    function yieldTo (rect) {
      const result = [bar, panel].map(el => {
        if (!rect || el.hidden || el.style.display === 'none') return false
        const box = el.getBoundingClientRect()
        return rect.right > box.left && rect.left < box.right && rect.bottom > box.top && rect.top < box.bottom
      })
      bar.classList.toggle('yield', result[0])
      panel.classList.toggle('yield', result[1])
    }

    function safeArea () {
      const vw = global.innerWidth
      const vh = global.innerHeight
      const area = { top: 8, bottom: vh - 8, left: 8, right: vw - 8 }
      if (showUI && bar.style.display !== 'none' && !bar.classList.contains('yield')) {
        const box = bar.getBoundingClientRect()
        if (box.height) {
          if (barPosition === 'bottom') area.bottom = Math.min(area.bottom, box.top - 10)
          else area.top = Math.max(area.top, box.bottom + 10)
        }
      }
      if (!panel.hidden && !panel.classList.contains('yield')) {
        const box = panel.getBoundingClientRect()
        if (box.left > vw / 2) area.right = Math.min(area.right, box.left - 10)
        else if (box.top > vh / 3) area.bottom = Math.min(area.bottom, box.top - 10)
      }
      return area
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

    function highlight (el) {
      ensureContainer()
      highlighted = el
      ring.classList.add('on')
      cursor.classList.add('on')
      const rect = el.getBoundingClientRect()
      const x = rect.left + Math.min(rect.width * 0.6, rect.width - 6)
      const y = rect.top + rect.height * 0.6
      cursor.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`
      lastKey = ''
      track()
    }

    function clearHighlight () {
      highlighted = null
      cancelAnimationFrame(frame)
      ring.classList.remove('on')
      ring.classList.remove('press')
      dim.classList.remove('on')
      cursor.classList.remove('on')
      yieldTo(null)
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
      placeCaption(highlighted ? highlighted.getBoundingClientRect() : null)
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

    async function runStep (stepItem, position, total, signal) {
      const action = stepItem.action || (stepItem.target ? 'click' : 'caption')
      const scaled = ms => ms / state.speed
      if (action !== 'press' && TARGET_ACTIONS.has(action) && !stepItem.target) {
        throw new Error(`步骤 ${position}（${action}）缺少 target`)
      }
      let el = null
      if (stepItem.target && (TARGET_ACTIONS.has(action) || action === 'scroll' || action === 'caption')) {
        el = await waitForElement(stepItem.target, stepItem.timeout || 5000, signal)
        el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'smooth' })
        await sleep(scaled(260), signal)
        highlight(el)
      } else {
        clearHighlight()
      }
      showCaption(stepItem.caption, position, total, null, stepRef(stepItem))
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
          if (stepItem.typing === false) {
            setNativeValue(el, text)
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
      if (state.index === 0 && state.scenario && typeof state.scenario.setup === 'function') {
        await state.scenario.setup(context(null, signal))
      }
    }

    async function play () {
      if (destroyed || !state.scenario) return
      if (busy) {
        // 暂停后当前步骤（或单步）仍在执行时，记下续播意图，不丢弃这次点击。
        if (mode === 'play' && state.status === 'paused') { state.status = 'playing'; render() }
        else if (mode === 'step') resumeAfter = true
        return
      }
      if (state.status === 'done') { restart({ autoplay: true }); return }
      const mine = ++run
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

    async function step () {
      if (destroyed || busy || !state.scenario) return
      const steps = stepsFor(state.scenario)
      if (state.index >= steps.length) return
      const mine = ++run
      busy = true
      mode = 'step'
      resumeAfter = false
      state.status = 'paused'
      state.error = ''
      controller = new AbortController()
      const signal = controller.signal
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
      if (controller) controller.abort()
      controller = null
      busy = false
      mode = null
      resumeAfter = false
      hideOverlay()
    }

    function reload (next) {
      if (next.panel === undefined) next.panel = panelOpen
      const stored = storeSet(PENDING_KEY, JSON.stringify(next))
      const url = new URL(global.location.href)
      for (const key of ['variant', 'scenario', 'autoplay', 'speed', 'panel']) url.searchParams.delete(key)
      if (!stored) {
        // 无法使用 sessionStorage（如沙箱 iframe）时，把下一次的状态写进 URL。
        if (next.variant) url.searchParams.set('variant', next.variant)
        if (next.scenario) url.searchParams.set('scenario', next.scenario)
        if (next.autoplay) url.searchParams.set('autoplay', '1')
        if (next.speed && next.speed !== 1) url.searchParams.set('speed', String(next.speed))
        if (plan) url.searchParams.set('panel', next.panel ? '1' : '0')
      }
      if (url.href === global.location.href) global.location.reload()
      else global.location.replace(url.href)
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

    function playTask (taskId) {
      const target = scenarioForTask(taskId)
      if (!target) return
      if (state.scenario && target.id === state.scenario.id && state.status === 'idle') { play(); return }
      stop()
      if (restartMode === 'reload') {
        reload({ variant: state.variant, scenario: target.id, autoplay: true, speed: state.speed, panel: panelOpen })
        return
      }
      state.scenario = target
      state.index = 0
      state.status = 'idle'
      render()
      play()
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
    }

    // 演示时用户自己点击页面，视为接管：暂停自动播放。
    function onPointer (event) {
      if (!event.isTrusted || state.status !== 'playing') return
      if (event.composedPath().includes(host)) return
      pause()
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
      else if (event.key === 'r' || event.key === 'R') { restart() }
    }
    function onResize () {
      measure()
      placeCaption(highlighted ? highlighted.getBoundingClientRect() : null)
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
      restart,
      setVariant,
      setScenario,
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
        listeners.clear()
      }
    }

    function mount () {
      if (destroyed) return
      ensureContainer()
      render()
      const autoplay = params.get('autoplay') === '1' || (pending && pending.autoplay) || config.autoplay
      if (autoplay && state.scenario) autoplayTimer = setTimeout(play, config.autoplayDelay != null ? config.autoplayDelay : 600)
    }
    if (document.body) mount()
    else document.addEventListener('DOMContentLoaded', mount, { once: true })
    updateDataset()
    return api
  }

  global.DemoKit = { createDemo, getVariant, version: '1.0.0' }
})(typeof window !== 'undefined' ? window : globalThis)
