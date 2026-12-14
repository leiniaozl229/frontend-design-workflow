#!/usr/bin/env node
/**
 * 将 Vite + vite-plugin-singlefile 构建产物收口为可双击 file:// 打开的单 HTML 文件。
 * 适用于 React / Vue 等前端项目，零外部依赖（Node >= 18）。
 *
 * 主要处理：
 * 1. 将 outDir 中仍以 URL 引用的静态资源（如 public/ 下的图标、图片、字体）内联为 data URI 并清理旁文件；
 * 2. 将内联的 <script type="module"> 转为 classic script 并移至 </body> 前（规避 file:// 下 ESM CORS 限制），
 *    同时将 import.meta.url 替换为 document.baseURI 并用 node:vm 校验语法；
 * 3. 可选将最终单 HTML 复制到指定交付路径（--output）。
 *
 * 用法：
 *   node scripts/finalize_single_html.mjs --dir dist-demo
 *   node scripts/finalize_single_html.mjs --dir dist-demo --output outputs/app-demo.html
 *   node scripts/finalize_single_html.mjs dist-demo --keep-module
 */
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, extname, join, relative, resolve } from 'node:path'
import { Script } from 'node:vm'

const MIME_BY_EXT = {
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

function parseArgs(argv) {
  let dir = ''
  let output = ''
  let keepModule = false
  let strictAssets = false
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') {
      console.log(
        '用法：node finalize_single_html.mjs --dir <构建输出目录> [--output <目标.html>] [--keep-module] [--strict-assets]',
      )
      process.exit(0)
    } else if (arg === '--dir' || arg === '-d') {
      dir = argv[++i] || ''
    } else if (arg === '--output' || arg === '-o') {
      output = argv[++i] || ''
    } else if (arg === '--keep-module') {
      keepModule = true
    } else if (arg === '--strict-assets') {
      strictAssets = true
    } else if (!arg.startsWith('-') && !dir) {
      dir = arg
    } else {
      throw new Error(`未知参数：${arg}`)
    }
  }
  if (!dir) throw new Error('缺少构建输出目录，请传入 --dir <outDir>')
  return { dir: resolve(dir), output: output ? resolve(output) : '', keepModule, strictAssets }
}

async function collectFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = await Promise.all(
    entries.map(async entry => {
      const fullPath = join(directory, entry.name)
      return entry.isDirectory() ? collectFiles(fullPath) : [fullPath]
    }),
  )
  return files.flat()
}

async function pruneEmptyDirs(directory, root) {
  const entries = await readdir(directory, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.isDirectory()) {
      await pruneEmptyDirs(join(directory, entry.name), root)
    }
  }
  if (directory !== root) {
    const remaining = await readdir(directory)
    if (remaining.length === 0) await rm(directory, { recursive: true })
  }
}

const escapeRegExp = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function main() {
  const { dir, output, keepModule, strictAssets } = parseArgs(process.argv.slice(2))
  const indexPath = join(dir, 'index.html')
  let html = await readFile(indexPath, 'utf8')

  const assets = (await collectFiles(dir)).filter(path => path !== indexPath)
  const inlined = []
  const skipped = []

  for (const assetPath of assets) {
    const rel = relative(dir, assetPath).replaceAll('\\', '/')
    const ext = extname(assetPath).toLowerCase()
    if (ext === '.html') {
      await rm(assetPath)
      continue
    }
    const mime = MIME_BY_EXT[ext]
    if (!mime) {
      if (strictAssets) throw new Error(`存在无法内联的外部资产：${rel}`)
      skipped.push(rel)
      continue
    }
    const encoded = (await readFile(assetPath)).toString('base64')
    const dataUri = `data:${mime};base64,${encoded}`
    const pattern = new RegExp(`(["'(])(?:\\.?/)?${escapeRegExp(rel)}(["')])`, 'g')
    let hits = 0
    html = html.replace(pattern, (_match, open, close) => {
      hits += 1
      return `${open}${dataUri}${close}`
    })
    if (hits > 0 || strictAssets) {
      await rm(assetPath)
      inlined.push(hits > 0 ? `${rel} (×${hits})` : `${rel} (未引用已清理)`)
    } else {
      skipped.push(rel)
    }
  }

  await pruneEmptyDirs(dir, dir)

  if (!keepModule) {
    const moduleTag = /<script\b[^>]*\btype=["']module["'][^>]*>/i
    const match = html.match(moduleTag)
    if (match && match.index !== undefined) {
      const scriptStart = match.index
      const openTagEnd = scriptStart + match[0].length
      const closeTagStart = html.indexOf('</script>', openTagEnd)
      if (closeTagStart < 0) {
        throw new Error('未在 index.html 中找到匹配的应用脚本结束标签')
      }
      const appSource = html
        .slice(openTagEnd, closeTagStart)
        .replaceAll('import.meta.url', 'document.baseURI')
      // 提前校验 classic script 语法，避免 file:// 打开后静默白屏
      new Script(appSource, { filename: 'single-demo-bundle.js' })
      const appScript = `<script>${appSource}</script>`
      html = html.slice(0, scriptStart) + html.slice(closeTagStart + '</script>'.length)
      html = html.replace(/<\/body>/i, () => `  ${appScript}\n  </body>`)
    }
  }

  await writeFile(indexPath, html, 'utf8')

  if (output && output !== indexPath) {
    await mkdir(dirname(output), { recursive: true })
    await copyFile(indexPath, output)
  }

  console.log(`[finalize-single-html] 已内联 ${inlined.length} 项资产${inlined.length ? `：${inlined.join('、')}` : ''}`)
  if (skipped.length) {
    console.log(`[finalize-single-html] 保留未处理文件：${skipped.join('、')}`)
  }
  console.log(`[finalize-single-html] 输出完成：${output || indexPath}`)
}

main().catch(error => {
  console.error(`[finalize-single-html] 失败：${error.message}`)
  process.exit(1)
})
