# 角色协作与调度规程

本文件定义五个专业角色的职责边界、跨场景调度策略与委派规范。

## 角色矩阵

| 角色名 | 核心职责 | 业务源码写权 | 允许写入目录 | 适用场景 |
| --- | --- | --- | --- | --- |
| `design_architect` | 交互与视觉架构、核心页面方案、状态与响应式规范、可观察验收条目 | **只读（`sandbox_mode = "read-only"`）** | 仅返回方案，由主控写入设计目录 | `design`、`iterate`（首轮）、`plan`（可选） |
| `frontend_builder` | 依据冻结契约与缺陷清单实现页面、交互、构建自检与修复 | **唯一写入者** | 任务允许的业务源码路径 + 本轮证据目录 | `iterate` |
| `visual_reviewer` | 真实浏览器多视口截图、视觉一致性对照、响应式布局与视觉建议 | **只读（职责约束）** | 分配的视觉证据目录（如 `evidence/visual/`） | `review(visual/all)`、`iterate` |
| `qa_reviewer` | 构建/类型/测试执行、核心路径交互验收、键盘焦点与基础可访问性 | **只读（职责约束）** | 分配的 QA 证据目录（如 `evidence/qa/`） | `review(qa/all)`、`iterate` |
| `code_reviewer` | 静态代码与 Git diff 审核（状态副作用、复用、样式、性能安全、回归面） | **只读（`sandbox_mode = "read-only"`）** | 仅返回审核报告，由主控写入 `evidence/code/` | `review(code/all)` |

> 职责边界与单一事实源：`design_architect` 与 `code_reviewer` 已在 `.toml` 中配置 `sandbox_mode = "read-only"`；`visual_reviewer` 与 `qa_reviewer` 需保存截图和日志，其不改源码仍属流程约束。`references/roles/*.md` 由 `scripts/setup_workflow.py` 直接从 `.codex/agents/*.toml` 自动生成，保持单一事实源同步。

---

## 双模式调度规则（关键）

### A. 轻量场景（`plan` / `design` / `review`）——零配置可用
1. **优先调用原生自定义角色**：如果当前运行环境的 `.codex/agents/` 或 `~/.codex/agents/` 已加载对应的自定义角色（如 `design_architect`、`visual_reviewer`、`qa_reviewer`、`code_reviewer`），直接按角色名委派。
2. **未安装 `.toml` 时自动降级**：如果目标仓库或当前工具尚未配置这些自定义角色，**不要因此阻塞或要求先跑安装脚本**——直接拉起通用子智能体，并在任务提示词开头完整附带本 Skill 内对应角色的规程文件：
   - [design_architect 规程](roles/design_architect.md)
   - [visual_reviewer 规程](roles/visual_reviewer.md)
   - [qa_reviewer 规程](roles/qa_reviewer.md)
   - [code_reviewer 规程](roles/code_reviewer.md)
3. **无任何子智能体工具时**：如实告知用户当前会话不支持子智能体并行/隔离，并征得确认或说明后由主控严格按对应角色规程与只读边界分步执行，**严禁编造 `thread_id`**。

### B. 完整迭代场景（`iterate`）——严格校验
- `.design-flow/iterate.py` 要求真实调用原生子智能体并保存工具返回的真实 `thread_id`（首轮需 `design_architect`、`frontend_builder`、`visual_reviewer`、`qa_reviewer` 四角色；后续轮次需 `frontend_builder`、`visual_reviewer`、`qa_reviewer`）。
- 最多同时保持 **3 个**活动子智能体线程（典型只在审查阶段并行 `visual_reviewer` 与 `qa_reviewer`），前序角色完成后及时释放或按轮复用。
- 若环境不支持原生子智能体或无法加载目标仓库 `.codex/agents/*.toml`，**必须返回 `blocked`**（或先引导运行 `scripts/setup_workflow.py --mode agents` 补齐配置）。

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
