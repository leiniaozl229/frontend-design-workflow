---
name: frontend-design-workflow
description: >-
  多场景前端 UI/UX 设计、需求拆分、独立审查与参考驱动迭代工作流。
  当用户请求拆分前端 PRD 需求、核实现状并生成任务清单（plan），或仅输出 UI/UX 设计契约、交互原型，
  或制作功能演示 demo / 多方案对比原型（React / Vue 播放与画布双形态、关联需求清单）（design），
  或单独执行视觉走查、前端代码/diff 审核、功能/构建 QA 验收（review），
  或启动有预算的多智能体持续迭代闭环（iterate）时使用；需求可来自本地 Markdown、飞书文档或其他在线文档。
  当用户仅要求修改单行文案、修复简单明确 Bug、回答普通前端技术问题，或制作与现有前端项目无关的独立落地页、幻灯片，且未要求走需求拆分、设计、独立审查或迭代流程时不要触发。
---

# 前端设计工作流（Frontend Design Workflow）

本 Skill 将前端 UI/UX 工程拆分为四个独立场景，**轻量场景不写业务源码、不启动 `iterate.py` 循环、也不需要预先安装原生角色文件**。本 Skill 不绑定特定智能体工具（harness），在 Codex、OpenCode、Antigravity 等支持子智能体的环境中通用。接到请求后，先匹配下表场景，读取对应的场景规程，再按需读取通用护栏中引用的规程（输入来源、功能 demo、角色调度）。

## 场景路由表

| 场景 | 典型用户意图 | 是否启动 `iterate.py` | 业务源码权限 | 必读规程 |
| --- | --- | --- | --- | --- |
| **1. 需求拆分 (`plan`)** | 拆 PRD、核实现状、拍改前基线图、生成任务清单和 Brief | **否** | **只读**（原型放需求目录；经确认的功能 demo 只写单独的 demo 分支） | [references/mode-plan.md](references/mode-plan.md) |
| **2. 纯 UI/UX 设计 (`design`)** | 出设计方案、设计契约、验收条目、参考分析、交互原型，或基于 React / Vue 的播放 + 画布双形态功能 demo（可按需对比多方案） | **否** | **只读**（原型放设计目录；功能 demo 只写单独的 demo 分支） | [references/mode-design.md](references/mode-design.md) |
| **3. 独立审查 (`review`)** | 单独视觉审查（`visual`）、代码/diff 审核（`code`）、功能/构建 QA（`qa`）或联合审查（`all`） | **否** | **只读**（只出报告，不顺手改代码） | [references/mode-review.md](references/mode-review.md) |
| **4. 完整迭代 (`iterate`)** | 按流程设计、实现、截图并持续多轮验收直到收敛 | **是** | 仅 `frontend_builder` 可写 | [references/mode-iterate.md](references/mode-iterate.md) |

### 意图判定与默认保守原则

1. **只读优先**：只要用户没有明确要求修改业务源码或启动迭代循环，默认落入 `plan`、`design` 或 `review`，**严禁**擅自修改业务源码或运行 `iterate.py`。唯一例外是经用户确认后在单独的 demo 分支上制作功能 demo，不改动、不带走用户未提交的改动。
2. **审查子模式细分**：匹配到 `review` 时，根据目标判断子模式——关注页面布局/配色/截图走查用 `visual`；关注 Git diff / 组件实现 / 逻辑隐患用 `code`；关注构建/单测/交互路径/可访问性用 `qa`；要求全面体检用 `all`。
3. **歧义先确认**：如果用户需求在“只出设计还是直接改代码”、“只做代码审核还是同时做浏览器视觉验收”上存在关键歧义，集中一次向用户确认后再执行。

## 目录与路径解析

先确认当前处于哪种仓库形态：

- **工作台模式**（当前目录下存在 `projects/<项目名>/` 与 `.design-flow/projects/<项目名>/`）：
  - **业务项目根目录**：`projects/<项目名>/`（读取业务 `AGENTS.md`、`DESIGN.md`、源码，执行构建和开发服务）。
  - **证据与设计产物根目录**：`.design-flow/projects/<项目名>/`。
- **单仓库模式**（直接在已接入或待接入的业务仓库内执行）：
  - **业务项目根目录**与**产物根目录**均为业务仓库根目录，工作流产物置于 `.design-flow/` 下。

**路径约定**（各场景规程与命令均按此解析）：

- **归档目录**：工作台模式为 `.design-flow/projects/<项目名>/`，单仓模式为业务仓库下的 `.design-flow/`。下文 `requirements/`、`designs/`、`reviews/`、`iterations/` 均位于归档目录内。
- **传给 `iterate.py` 的相对路径**（`--brief`、`--references`、`--design-dir`、`--history`、参考图 `source`）以**产物根目录**为基准：工作台模式下就是归档目录，写 `designs/<主题>`；单仓模式下是业务仓库根目录，写 `.design-flow/designs/<主题>`。
- **`<skill>`** 指本 `SKILL.md` 所在目录；`scripts/...` 均以它为前缀调用，例如 `python3 <skill>/scripts/setup_workflow.py`。

各场景默认归档位置（相对于归档目录）：

- `plan`：`requirements/<主题>/`（含 `sources/`、`plan.md`、改前截图、`brief.md`、`references.json`）
- `design`：`designs/<主题>/`（含 `sources/`、`design-contract.md`、`acceptance.md`、`reference-analysis.md`、可选 `prototype/` 或 `demo/`）
- `review`：`reviews/<主题>/`（含 `sources/`、`review-report.md`、`evidence/{visual,code,qa}/`）
- `iterate`：`iterations/<run_id>/`（由 `iterate.py` 创建与管理）

## 跨场景通用护栏

1. **保留用户既有改动**：运行前记录工作区状态，绝不自动 `git reset`、`clean`、`stash`、`commit` 或 `push`。
2. **角色隔离与零依赖降级**：子智能体职责边界、委派 5 要素与原生/通用子智能体降级策略见 [references/roles-and-handoff.md](references/roles-and-handoff.md)。
3. **证据真实性**：实际打开浏览器、查看截图或执行命令后，才能声明通过；截图与日志必须真实非空。未运行或工具受阻的项目如实标为未验证/阻塞，不编造线程 ID、截图或日志。
4. **产品语言表达**：需求清单、设计契约、验收条目与审查报告正文使用产品与设计语言；仅当技术事实改变用户可见行为、范围、依赖或验收条件时写入正文说明影响，其余工程细节留在交接与证据目录。
5. **输入来源可追溯**：需求、PRD 或设计说明来自本地 Markdown、飞书文档、其他在线文档或对话时，先按 [需求输入来源与快照规程](references/input-sources.md) 落成场景目录下的 `sources/` 快照并登记来源与版本，再开始拆分、设计或审查。
6. **功能 demo**：需要在真实项目里用 React / Vue 制作播放 + 画布双形态（可按需多方案对比）的功能 demo 时，按 [功能 Demo 与双形态演示规程](references/demo-prototype.md) 执行：先判断是否值得做、做到哪一档（默认轻量），与用户确认后再在单独 demo 分支开工。同一份声明式页面清单同时驱动播放态（默认，1:1 真实可交互）与画布态（辅助总览），不写 DOM 脚本与元素高亮；有 `plan.md` 时用 `scripts/plan_to_demo.py` 生成 `plan.json`；构建/打包优先遵循项目约定，需要离线单 HTML 交付包时可参考规程并用内置 `scripts/finalize_single_html.mjs` 收口。
7. **视觉依据**：设计或视觉审查时，优先遵循业务仓库根目录的 `DESIGN.md`；业务仓库没有 `DESIGN.md` 时，参考本 Skill 内置的 [references/visual-principles.md](references/visual-principles.md)。

## 新项目装配（可选）

5 个角色的唯一定义是 [references/roles/](references/roles/) 下的 Markdown（frontmatter + 执行指令）。不安装任何文件也能使用：委派时启动通用子智能体并注入对应角色规程即可（见 [roles-and-handoff.md](references/roles-and-handoff.md)）。需要原生角色或在业务仓库部署 `.design-flow/` 迭代控制器时，使用内置装配脚本（先加 `--dry-run` 预览）：

| `--harness` | 项目内角色文件 | `--scope global` 位置 |
| --- | --- | --- |
| `codex` | `.codex/agents/<角色>.toml`，并合并 `.codex/config.toml` 的 `[agents]` | `~/.codex/agents/` |
| `opencode` | `.opencode/agents/<角色>.md` | `~/.config/opencode/agents/` |
| `antigravity` | `.agents/agents/<角色>.md` | `~/.gemini/config/agents/` |

```bash
# 仅安装 5 个原生角色（--harness 可重复或用 all；--merge-config 为 Codex 安全追加 [agents]）
python3 <skill>/scripts/setup_workflow.py --mode agents --harness opencode --target /path/to/repo --dry-run

# 完整装配 .design-flow/ 控制器、角色规程、模板、DESIGN.md 与 .gitignore（不覆盖已有 brief/references/plan；--harness 可省略）
python3 <skill>/scripts/setup_workflow.py --mode full --harness codex --target /path/to/repo --merge-config --update-gitignore --dry-run
```

版本号唯一来源是仓库根目录的 `VERSION`，用 `python3 <skill>/scripts/setup_workflow.py --version` 查看。`--mode full` 会在 `.design-flow/version.json` 记录版本号、装配时间、Skill 路径与本次 `--harness`：重复装配时同版本提示「一致」，版本不同只提示、不覆盖，加 `--force` 才更新版本戳与运行脚本。版本戳建议随项目提交，事后可据此判断某个 `.design-flow/` 由哪一版 Skill 装配。

> 所有脚本及 `iterate.py` 默认的对话执行支持 Python 3.9+；仅 `iterate.py --executor cli`（Codex CLI 无人值守执行）需要 Python 3.11+。
