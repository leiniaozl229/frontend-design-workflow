#!/usr/bin/env node
// frontend-design-workflow 快捷发布桥接脚本：
// 将任意业务仓库的静态构建目录或单文件 HTML 推送到统一的 design/demo-hub 演示中心。
//
// 查找 demo-hub 顺序：
//   1. --hub-dir <path>
//   2. 环境变量 DEMO_HUB_DIR
//   3. 与本 Skill 同级的 ../demo-hub 目录
//   4. 从 DEMO_HUB_REPO_URL（默认 https://gitlab.infini-ai.com/design/demo-hub.git）临时拉取 main
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const skillRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DEFAULT_HUB_REPO = 'https://gitlab.infini-ai.com/design/demo-hub.git'

const rawArgs = process.argv.slice(2)
let hubDir = process.env.DEMO_HUB_DIR ? resolve(process.env.DEMO_HUB_DIR) : ''
const passthrough = []

for (let i = 0; i < rawArgs.length; i++) {
  if (rawArgs[i] === '--hub-dir') {
    hubDir = resolve(rawArgs[++i] || '')
  } else {
    passthrough.push(rawArgs[i])
  }
}

const siblingHub = resolve(skillRoot, '..', 'demo-hub')
if (!hubDir && existsSync(join(siblingHub, 'scripts/publish-demo.mjs'))) {
  hubDir = siblingHub
}

let tempCloneDir = ''
try {
  if (!hubDir || !existsSync(join(hubDir, 'scripts/publish-demo.mjs'))) {
    const repoUrl = process.env.DEMO_HUB_REPO_URL || DEFAULT_HUB_REPO
    tempCloneDir = mkdtempSync(join(tmpdir(), 'fdw-demo-hub-'))
    execFileSync('git', ['clone', '--depth', '1', '--branch', 'main', repoUrl, tempCloneDir], {
      stdio: 'inherit',
    })
    hubDir = tempCloneDir
  }

  const scriptPath = join(hubDir, 'scripts/publish-demo.mjs')
  const result = spawnSync(process.execPath, [scriptPath, ...passthrough], {
    stdio: 'inherit',
    env: process.env,
  })
  process.exitCode = result.status ?? 1
} finally {
  if (tempCloneDir) rmSync(tempCloneDir, { recursive: true, force: true })
}
