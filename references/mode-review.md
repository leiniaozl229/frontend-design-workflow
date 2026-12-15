# 场景 3：独立审查（`review`）

本模式用于对既有代码、页面或重构成果执行**单次只读审查**，支持按需单独运行或组合运行。
**硬边界**：所有审查角色与主控在本模式下**只读业务源码**（严禁顺手修改业务代码、依赖或测试预期），**不启动 `.design-flow/iterate.py` 循环**，只输出真实证据与可执行修复建议，由用户决定后续如何处理。

## 子模式选择

| 子模式 | 触发场景 | 负责角色 | 核心输入 | 必需条件 |
| --- | --- | --- | --- | --- |
| **`visual`** | 单独视觉与响应式走查 | `visual_reviewer` | 目标路由/页面、可选参考图或基线图、视觉规范 | 可访问页面并真实保存与查看截图 |
| **`code`** | 单独前端代码 / Git diff 审核 | `code_reviewer` | 指定文件/目录或 Git diff 范围、业务 `AGENTS.md` | **无需浏览器、无需 `references.json`** |
| **`qa`** | 单独构建、交互路径与可访问性 QA | `qa_reviewer` | 构建/测试命令、核心用户路径、验收条件 | 命令行环境（交互与键盘检查需浏览器） |
| **`all`** | 全方位联合验收体检 | 组合上述角色 | 上述全部适用输入 | 浏览器工具（若共享 tab 须串行） |

> 角色调用遵循 [角色协作与调度规程](roles-and-handoff.md)：当前 harness 已安装对应原生角色时优先使用；未安装时拉起通用子智能体并注入 `references/roles/<角色>.md`。

## 执行步骤

### 1. 固定审查版本与证据目录
1. 在业务项目根目录记录当前源码状态（`git rev-parse --short HEAD` 与 `git status -sb`，如非 Git 目录记录文件范围），确保所有审查针对同一份未变动的实现。
2. 创建本轮证据目录：`reviews/<主题>/` 及对应子目录 `evidence/visual/`、`evidence/code/`、`evidence/qa/`。审查依据的需求、设计说明或验收标准来自本地文件或飞书等在线文档时，按 [需求输入来源与快照规程](input-sources.md) 保存到 `reviews/<主题>/sources/`，报告中引用快照与原文链接。
3. 若涉及浏览器审查（`visual` / `qa`），由主控统一协调开发服务启动、端口和浏览器访问权：有独立浏览器 context 时可并行，共享同一标签页时必须串行交接。

### 2. 按子模式执行独立审查

#### 子模式 A：视觉与响应式审查（`visual`）
向 `visual_reviewer` 传入：目标路由、视口列表（桌面与窄屏）、页面状态/测试数据、视觉规范（业务 `DESIGN.md` 或 [通用视觉设计原则](visual-principles.md)）及可选参考资料。
- **支持三种对比基准**：
  1. 有 `reproduce` / `inspiration` / `competitor` 参考：按各自 `mode`、`target` 和 `focus` 对照。
  2. 有 `baseline` 改前截图：按约定同一角色、数据、状态、视口与区域复拍并记录可见变化。
  3. **无参考稿**：对照 `DESIGN.md` / 通用视觉原则，以及业务仓既有页面的一致性进行视觉走查。
- **强制要求**：必须保存本轮真实非空截图到 `reviews/<主题>/evidence/visual/` 并**实际打开查看**；不能用代码推断或构建通过代替视觉结论。同时输出「视觉设计建议」（不混入阻断缺陷）。

#### 子模式 B：静态代码与 Diff 审核（`code`）
1. 先运行只读上下文采集脚本，生成当前分支、commit、`git status` 与 diff 摘要并存入证据目录（不修改 Git 仓库）：
   ```bash
   python3 <skill>/scripts/collect_review_context.py --project <业务根目录> --output <归档目录>/reviews/<主题>/evidence/code/context.md
   # 如需对比分支，加 --base main（包含相对合并基点的已提交与未提交改动）；限定目录加 --paths src/pages/foo
   ```
2. 向 `code_reviewer`（对应规程：[code_reviewer 规程](roles/code_reviewer.md)，只读角色）传入：上述 `context.md`、业务 `AGENTS.md`、需求或设计契约（如有）与目标文件列表。
- 围绕**正确性与状态/副作用、组件结构与复用、样式与设计系统一致性、性能与安全、回归面与测试风险**五维度逐项审查。
- 每条问题必须提供 `文件:行号` 与真实代码/diff 片段依据，按 `blocker` / `major` / `minor` / `suggestion` 分级；由 `code_reviewer` 返回完整结构化报告，主控落盘至 `reviews/<主题>/evidence/code/report.md`。

#### 子模式 C：功能、构建与基础可访问性 QA（`qa`）
向 `qa_reviewer`（对应规程：[qa_reviewer 规程](roles/qa_reviewer.md)）传入：业务项目检查命令（build/typecheck/lint/test）、核心用户路径、关键状态与键盘焦点检查范围。
- 记录每条命令的完整命令行、工作目录、实际退出码和输出日志到 `reviews/<主题>/evidence/qa/`。
- 在真实浏览器走完核心路径（含加载、空、错误、成功状态）与约定范围的键盘/焦点/语义检查；缺少浏览器时，交互与需浏览器的可访问性条目标为 `not_run` 并写明原因。

#### 子模式 D：联合审查（`all`）
- `code` 静态审核与浏览器审查可并行；`visual` 与 `qa` 仅在具有独立浏览器 context 时并行，否则串行交接浏览器；影响构建产物目录的 `build` 命令先完成，再启动开发服务做浏览器采证。

### 3. 汇总输出独立审查报告
主控核对各审查者返回的证据文件真实存在且非空后，参照 [独立审查报告模板](../assets/templates/review-report.md) 写入 `reviews/<主题>/review-report.md`，内容包括：
- 审查范围、子模式与固定源码版本；
- 各项审查结果汇总（`passed` / `failed` / `not_run`）及证据链接；
- 合并去重后的分级问题清单（稳定编号、严重级、位置/路径、复现步骤或代码依据、预期表现与可执行建议）；
- 若有改前基线，并排嵌入改前与改后截图对照表；
- 视觉设计建议（非阻断）与未验证事项清单。

## 后续衔接

审查结束后交由用户决定：
- 只需完成一轮定向修复与验收后交回对话，转入[单轮实现模式](mode-implement.md)；或
- 将审查报告与问题清单作为输入，进入[完整迭代模式](mode-iterate.md)系统收敛。
