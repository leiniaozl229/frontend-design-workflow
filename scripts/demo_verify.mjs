#!/usr/bin/env node
// 无头回放 demo 场景并只输出结果：每个场景 通过 / 失败（含失败步骤和原因）。
// 零依赖：用本机 Chrome + 内置 CDP（需要 Node >= 22，自带 WebSocket）。
//
// 用法：
//   node demo_verify.mjs --url http://localhost:5190            # 开发服务器，回放全部场景
//   node demo_verify.mjs --url file:///path/to/demo.html        # 构建产物
//   node demo_verify.mjs --url http://localhost:5190 --ids a,b  # 只回放指定场景
//
// 回放期间同时收集页面异常、console.error 和失败请求，列在对应场景下（以 ! 开头），用于发现 demo 或应用本身的 bug。
// 选项：
//   --concurrency 4     并行页面数（每个页面独立浏览器上下文，内存 mock 互不影响）
//   --speed 10          播放倍速
//   --timeout 90        单场景超时秒数
//   --variant <id>      方案（多方案 demo）
//   --json              输出 JSON
//   --chrome <path>     Chrome 路径，默认自动查找
//   --viewport 1440x900
// 场景列表来源：window.__demoScenarios（数组）；没有时读侧栏里带 data-scenario 的按钮。
// 退出码：全部通过 0，有失败 1，环境问题 2。

import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const args = process.argv.slice(2)
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : fallback
}
const base = opt('url')
if (!base || base === true) { console.error('缺少 --url'); process.exit(2) }
const concurrency = Number(opt('concurrency', 4))
const speed = Number(opt('speed', 10))
const timeoutMs = Number(opt('timeout', 90)) * 1000
const variant = opt('variant')
const asJson = !!opt('json', false)
const [vw, vh] = String(opt('viewport', '1440x900')).split('x').map(Number)
const only = opt('ids') ? String(opt('ids')).split(',').filter(Boolean) : null

function findChrome() {
  const given = opt('chrome')
  const list = [given, process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].filter(item => typeof item === 'string')
  return list.find(path => existsSync(path))
}

const chromePath = findChrome()
if (!chromePath) { console.error('找不到 Chrome，请用 --chrome 或 CHROME_PATH 指定'); process.exit(2) }
if (typeof WebSocket === 'undefined') { console.error('需要 Node >= 22（内置 WebSocket）'); process.exit(2) }

const profile = mkdtempSync(join(tmpdir(), 'demo-verify-'))
const chrome = spawn(chromePath, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
  '--disable-gpu', '--mute-audio', `--window-size=${vw},${vh}`, 'about:blank',
], { stdio: 'ignore' })

async function cleanup() { try { chrome.kill() } catch { /* ignore */ } await new Promise(r => setTimeout(r, 200)); try { rmSync(profile, { recursive: true, force: true }) } catch { /* ignore */ } }
process.on('SIGINT', async () => { await cleanup(); process.exit(2) })

async function browserWsUrl() {
  const file = join(profile, 'DevToolsActivePort')
  for (let i = 0; i < 100; i++) {
    if (existsSync(file)) {
      const [port, path] = readFileSync(file, 'utf8').trim().split('\n')
      if (port && path) return `ws://127.0.0.1:${port}${path}`
    }
    await new Promise(r => setTimeout(r, 100))
  }
  throw new Error('Chrome 未能启动')
}

let ws, nextId = 1
const pending = new Map()
const listeners = new Map()
function send(method, params = {}, sessionId) {
  const id = nextId++
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
  })
}
async function connect() {
  ws = new WebSocket(await browserWsUrl())
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('CDP 连接失败')) })
  ws.onmessage = event => {
    const message = JSON.parse(event.data)
    if (message.method && message.sessionId) listeners.get(message.sessionId)?.(message)
    const waiter = message.id && pending.get(message.id)
    if (waiter) { pending.delete(message.id); message.error ? waiter.reject(new Error(message.error.message)) : waiter.resolve(message.result) }
  }
}

async function withPage(fn) {
  const { browserContextId } = await send('Target.createBrowserContext')
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId })
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
  await send('Emulation.setDeviceMetricsOverride', { width: vw, height: vh, deviceScaleFactor: 1, mobile: false }, sessionId)
  const problems = []
  listeners.set(sessionId, message => {
    const { method, params } = message
    if (method === 'Runtime.exceptionThrown') problems.push(`页面异常：${params.exceptionDetails.exception?.description?.split('\n')[0] || params.exceptionDetails.text}`)
    else if (method === 'Runtime.consoleAPICalled' && params.type === 'error') problems.push(`console.error：${params.args.map(arg => arg.value ?? arg.description ?? '').join(' ').slice(0, 200)}`)
    else if (method === 'Network.loadingFailed' && !params.canceled) problems.push(`请求失败：${params.errorText} ${params.requestId}`)
  })
  await send('Runtime.enable', {}, sessionId)
  await send('Network.enable', {}, sessionId)
  const evaluate = async expression => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId)
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text)
    return result.result.value
  }
  try { return await fn({ evaluate, problems, navigate: url => send('Page.navigate', { url }, sessionId) }) }
  finally {
    listeners.delete(sessionId)
    await send('Target.closeTarget', { targetId }).catch(() => {})
    await send('Target.disposeBrowserContext', { browserContextId }).catch(() => {})
  }
}

const sep = base.includes('?') ? '&' : '?'
const urlFor = id => `${base}${sep}demo-ui=0&${variant ? `variant=${variant}&` : ''}scenario=${encodeURIComponent(id)}&autoplay=1&speed=${speed}`
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function listScenarios() {
  return withPage(async ({ evaluate, navigate }) => {
    await navigate(`${base}${sep}demo-ui=0`)
    for (let i = 0; i < 60; i++) {
      await sleep(500)
      const ids = await evaluate(`(() => {
        if (Array.isArray(window.__demoScenarios)) return window.__demoScenarios
        const host = [...document.body.children].find(el => el.shadowRoot)
        return host ? [...host.shadowRoot.querySelectorAll('[data-scenario]')].map(el => el.dataset.scenario) : []
      })()`).catch(() => [])
      if (ids?.length) return [...new Set(ids)]
    }
    return []
  })
}

async function runScenario(id) {
  const started = Date.now()
  return withPage(async ({ evaluate, navigate, problems }) => {
    const errors = problems
    await navigate(urlFor(id))
    let last = {}
    while (Date.now() - started < timeoutMs) {
      await sleep(400)
      last = await evaluate(`({ scenario: document.documentElement.dataset.demoScenario || '', status: document.documentElement.dataset.demoStatus || '', step: Number(document.documentElement.dataset.demoStep || 0), error: (window.__demo && window.__demo.error) || '', caption: (window.__demo && window.__demo.scenario && window.__demo.scenario.steps && window.__demo.scenario.steps[Number(document.documentElement.dataset.demoStep || 0)] && window.__demo.scenario.steps[Number(document.documentElement.dataset.demoStep || 0)].caption) || '' })`).catch(() => ({}))
      if (last.scenario && last.scenario !== id) return { id, ok: false, ms: Date.now() - started, step: 0, caption: '', reason: `场景不存在（实际加载 ${last.scenario}）` }
      if (last.status === 'done') return { id, ok: true, ms: Date.now() - started, errors: [...new Set(errors)] }
      if (last.status === 'error') return { id, ok: false, ms: Date.now() - started, step: last.step + 1, caption: last.caption, reason: last.error || '未知错误', errors }
    }
    return { id, ok: false, ms: Date.now() - started, step: last.step + 1, caption: last.caption, reason: `超时（${timeoutMs / 1000}s），状态 ${last.status || '未知'}` }
  })
}

async function pool(items, size, worker) {
  const results = new Array(items.length)
  let cursor = 0
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++
      results[index] = await worker(items[index])
      const r = results[index]
      if (!asJson) {
        console.log(`${r.ok ? '✓' : '✗'} ${r.id}${r.ok ? '' : `  ← 第 ${r.step} 步「${r.caption || ''}」：${r.reason}`}`)
        for (const message of r.errors || []) console.log(`    ! ${message}`)
      }
    }
  }))
  return results
}

try {
  await connect()
  const ids = only || await listScenarios()
  if (!ids.length) { console.error('没有找到场景（需要 window.__demoScenarios 或侧栏 data-scenario 按钮）'); await cleanup(); process.exit(2) }
  const t0 = Date.now()
  const results = await pool(ids, concurrency, runScenario)
  const failed = results.filter(item => !item.ok)
  const noisy = results.filter(item => item.errors?.length)
  if (asJson) console.log(JSON.stringify({ total: results.length, failed: failed.length, results }, null, 2))
  else console.log(`\n${results.length - failed.length}/${results.length} 通过，${noisy.length} 个场景有控制台错误 / 请求失败，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s`)
  await cleanup()
  process.exit(failed.length ? 1 : 0)
} catch (error) {
  console.error(error.message)
  await cleanup()
  process.exit(2)
}
