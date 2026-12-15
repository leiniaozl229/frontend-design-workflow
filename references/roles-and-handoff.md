# 角色协作与调度规程

本文件定义五个专业角色的职责边界、跨场景调度策略与委派规范。

## 角色矩阵

| 角色名 | 核心职责 | 业务源码写权 | 允许写入目录 | 适用场景 |
| --- | --- | --- | --- | --- |
| `design_architect` | 交互与视觉架构、核心页面方案、状态与响应式规范、可观察验收条目 | **只读（`read_only: true`）** | 仅返回方案，由主控写入设计目录 | `design`、`iterate`（首轮）、`plan` / `implement`（可选） |
| `frontend_builder` | 依据冻结契约与缺陷清单实现页面、交互、构建自检与修复 | **唯一写入者** | 任务允许的业务源码路径 + 本轮证据目录；制作功能 demo 时仅限 demo 分支与 demo 目录 | `implement`、`iterate`、`design` / `plan`（功能 demo） |
| `visual_reviewer` | 真实浏览器多视口截图、视觉一致性对照、响应式布局与视觉建议 | **只读（职责约束）** | 分配的视觉证据目录（如 `evidence/visual/`） | `review(visual/all)`、`iterate`、`implement`（可选） |
| `qa_reviewer` | 构建/类型/测试执行、核心路径交互验收、键盘焦点与基础可访问性 | **只读（职责约束）** | 分配的 QA 证据目录（如 `evidence/qa/`） | `review(qa/all)`、`iterate`、`implement`（可选） |
| `code_reviewer` | 静态代码与 Git diff 审核（状态副作用、复用、样式、性能安全、回归面） | **只读（`read_only: true`）** | 仅返回审核报告，由主控写入 `evidence/code/` | `review(code/all)` |

> 职责边界与单一事实源：`references/roles/<角色>.md` 是角色的唯一定义，frontmatter 中 `read_only: true` 的角色在装配时转换为各 harness 的只读限制——Codex 为 `sandbox_mode = "read-only"`，OpenCode 为禁止 `edit` 的权限规则；Antigravity 角色文件不限制工具，只读边界由规程约束。`visual_reviewer` 与 `qa_reviewer` 需保存截图和日志，其不改源码属于流程约束。

---

## 调度规则（关键）

### A. 角色委派方式（所有场景通用）
1. **优先调用原生角色**：当前 harness 已加载同名自定义角色（例如通过 `scripts/setup_workflow.py --mode agents` 安装到 Codex、OpenCode 或 Antigravity）时，直接按角色名委派。
2. **未安装时使用通用子智能体**：**不要因此阻塞或要求先跑安装脚本**——直接拉起当前 harness 的通用子智能体，并在任务提示词开头完整附带对应角色规程（`iterate` 场景使用业务仓库内 `.design-flow/roles/<角色>.md`，其他场景使用本 Skill 内的文件）：
   - [design_architect 规程](roles/design_architect.md)
   - [frontend_builder 规程](roles/frontend_builder.md)
   - [visual_reviewer 规程](roles/visual_reviewer.md)
   - [qa_reviewer 规程](roles/qa_reviewer.md)
   - [code_reviewer 规程](roles/code_reviewer.md)
3. **子智能体标识**：记录工具实际返回的线程、会话或对话 ID（结果 JSON 中统一填入 `thread_id` 字段），**严禁编造**。

### B. 轻量与单轮场景（`plan` / `design` / `review` / `implement`）
- 当前环境完全没有子智能体工具时，如实告知用户无法隔离角色，征得确认或说明后由主控严格按对应角色规程与边界分步执行（其中 `plan` / `design` / `review` 保持业务源码只读，`implement` 遵循“先完成单轮实现并停写源码，再执行构建与浏览器校验”门禁）。

### C. 完整迭代场景（`iterate`）——严格校验
- `.design-flow/iterate.py` 要求真实委派子智能体并保存真实标识（首轮需 `design_architect`、`frontend_builder`、`visual_reviewer`、`qa_reviewer` 四角色；后续轮次需 `frontend_builder`、`visual_reviewer`、`qa_reviewer`）。原生角色与「通用子智能体 + 角色规程」均可。
- 最多同时保持 **3 个**活动子智能体（典型只在审查阶段并行 `visual_reviewer` 与 `qa_reviewer`），前序角色完成后及时释放或按轮复用。
- 当前环境完全没有子智能体能力时**必须返回 `blocked`**，不得由主控扮演多个角色。
- `--executor cli` 由 Codex CLI 按角色名启动子智能体，需要先用 `setup_workflow.py --harness codex` 安装原生角色。

---

## 委派 5 要素（每次派发必含）

主控向任何子智能体派发任务时，只传递必要上下文，不要倾倒无关历史或整仓日志，必须明确：
1. **目标与任务范围**：本次要解决什么场景/缺陷、对应验收编号或 diff 范围。
2. **目录与输入文件**：明确业务项目根目录与证据根目录（工作台模式下两者不同）、需要读取的需求/契约/参考/视觉规范路径。
3. **允许写入的路径**：明确只读范围与允许写入的具体目录（例如“禁止修改业务源码，仅允许写入 `reviews/<主题>/evidence/code/`”）。
4. **工程与浏览器协调约束**：构建/开发服务端口及启动顺序；若使用浏览器，声明使用独立 context 还是串行交接共享标签页；若启用控制器 `--browser-check`，禁止子智能体自行启动或直连浏览器。
5. **完成条件与返回格式**：要求返回实际观察到的事实、文件:行号或截图/命令日志路径、阻塞项与未验证事项（全部中文）。

---

## 并发与浏览器协调

- **源码停写门禁**：开始任何审查（`visual` / `qa` / `code`）前，必须先确认 `frontend_builder` 已停止写入源码，并记录当前 Git commit / 工作区状态。源码一经改动，受影响的审查结论失效，必须重新验证。
- **开发服务统一管理**：由主控统一协调开发服务的启动、端口和关闭；会覆盖构建目录的命令须先执行完毕再开始浏览器访问。
- **浏览器访问方式**：具有独立浏览器 context 时，`visual_reviewer` 与 `qa_reviewer` 可并行；共享浏览器标签页时必须串行交接，严禁两个角色同时抢占同一标签页或私自重启开发服务。
