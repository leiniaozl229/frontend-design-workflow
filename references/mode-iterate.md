# 场景 5：完整有界迭代（`iterate`）

本模式用于**需要设计 → 实现 → 真实页面截图 → 独立双审查 → 多轮自动收敛**的完整开发交付，由外层 Python 控制器 `.design-flow/iterate.py` 管理预算、冻结基准、进度比较与源码快照。

> 若只需按明确需求/设计完成**一轮实现 + 一次构建与浏览器验收**后立即交回对话微调，无需启动 `iterate.py`，改用[单轮实现模式 (`implement`)](mode-implement.md)。若仍希望保留 `iterate.py` 的基准冻结与源码快照但只跑 1 轮，可传入 `--max-rounds 1`。

## 前置检查（Python 与装配）

1. **Python 版本**：默认的对话执行支持 **Python 3.9+**；只有 `--executor cli` 需要 3.11+。
2. **控制器检查**：工作流根目录（工作台根目录或业务仓库根目录）需已有 `.design-flow/iterate.py` 与 `.design-flow/roles/`。若尚未装配，先运行装配脚本预览并安装；如需原生角色，同时传入当前 harness（可省略，省略时用通用子智能体 + 角色规程）：
   ```bash
   python3 <skill>/scripts/setup_workflow.py --mode full --harness <codex|opencode|antigravity> --target /path/to/repo --dry-run
   python3 <skill>/scripts/setup_workflow.py --mode full --harness <codex|opencode|antigravity> --target /path/to/repo
   ```
3. **输入准备与场景衔接**：
   - 确保已有需求文件 `brief.md` 和 `references.json`（工作台模式在 `.design-flow/projects/<项目名>/` 下；单仓模式在 `.design-flow/` 下）。参考清单可以为空，为空时以需求、项目根目录 `DESIGN.md` 和既有页面的设计系统为视觉依据。
   - 需求原文来自本地文档或飞书等在线文档时，先按 [需求输入来源与快照规程](input-sources.md) 落成快照（未经过需求拆分时放在 `requirements/<主题>/sources/`）。控制器只冻结 `brief.md`、`references.json` 与参考图片，实现和验收所需的需求必须写进 `brief.md` 正文并附快照路径与原文链接；在线文档中的设计图先下载为本地图片再登记为参考。
   - 如果此前已走过[需求拆分模式](mode-plan.md)或[纯 UI/UX 设计模式](mode-design.md)：
     - 将拆好的任务 `brief.md` 覆盖或通过 `--brief` 指定；
     - **直接传入 `--design-dir <设计目录>`**（工作台模式 `designs/<主题>`，单仓模式 `.design-flow/designs/<主题>`）：控制器会自动将 `design-contract.md`、`acceptance.md`（及 `reference-analysis.md`）复制到本周期根目录和 `inputs/design-seed/` 冻结；若三份基准文档齐全，首轮可直接复用既有设计进入实现与双审查，无需重复调用 `design_architect`；
     - 设计目录做过多方案对比（`design-contract.md` 含「方案对比与选择」）时，先确认用户已选定方案，再把设计契约和验收条目收敛为选定方案（未选方案只保留在对比记录中并标明不实现），然后再传入 `--design-dir`；评审结论仍为「待定」时向用户确认，不自行冻结。控制器只冻结三份设计文档，因此需在 `brief.md` 中写明功能 demo 的分支、基线提交和单 HTML 路径，供 `frontend_builder` 参考；选定方案的关键截图可作为 `kind: "image"` 参考登记到 `references.json`。demo 分支不直接合并，由 `frontend_builder` 在业务分支按冻结契约实现。
     - 将改前截图登记在 `references.json` 中（`mode: "baseline"`）。
   - 如需启用控制器浏览器采证，可基于 [Playwright 采证模板](../assets/templates/browser-check.example.mjs) 配置项目专属 `.mjs` 脚本并通过 `--browser-check` 传入。

## 执行流程

### 1. 需求确认与 `--dry-run` 预检
1. 核对本轮交付形态、入口路由、用户角色、验收环境和 Mock 范围；仅对改变业务范围或验收的关键缺口向用户集中确认。
2. 使用与正式运行相同的参数加 `--dry-run` 做预检：
   ```bash
   # 工作台模式示例
   python3 .design-flow/iterate.py --workspace-project <项目名> --dry-run

   # 单仓模式示例
   python3 .design-flow/iterate.py --brief .design-flow/brief.md --references .design-flow/references.json --dry-run
   ```
   - 如使用自定义主题 Brief/清单，显式传入 `--brief` 和 `--references`（相对证据根目录解析）。
   - 如需接入项目自带的浏览器采证脚本，附加 `--browser-check <相对.mjs路径>`。
   - 如需延续上一周期上下文，附加 `--history <旧周期目录>`（工作台模式 `iterations/<旧运行ID>`，单仓模式 `.design-flow/iterations/<旧运行ID>`）。

### 2. 启动控制器并在当前对话接手交接（默认 `--executor desktop`）
1. 在后台启动正式命令（移除 `--dry-run`），等待控制器输出每轮的 `desktop-handoff.json` 路径。当前对话担任主控，适用于任何能运行后台命令并调用子智能体的 harness。
2. 依次读取 `desktop-handoff.json` 和其中 `prompt` 指向的 `prompt.txt`，按交接提示词和 [角色协作与调度规程](roles-and-handoff.md) 执行：
   - **首轮**：真实委派 `design_architect`、`frontend_builder`、`visual_reviewer`、`qa_reviewer` 四个角色（原生角色，或通用子智能体 + `.design-flow/roles/<角色>.md`），并把工具返回的子智能体标识记入 `thread_id`。
   - **后续轮次**：按开放缺陷优先级（`blocker` > `major` > `minor`）挑选不超过 `fixes_per_round`（默认 3）项交给唯一写入者 `frontend_builder`，停写源码后再交 `visual_reviewer` 与 `qa_reviewer` 独立复查。
   - **每轮只做一次实现 + 一次独立审查**，不在单轮内部私自启动第二轮修复循环。
3. 严格遵守交接中的 `deadline` 与 `desktop-stop.json` 信号：收到停止信号或临近截止时，立即停止子智能体、确认停写并创建空的 `desktop-stopped` 确认文件。
4. 全部角色完成且源码停写后，将符合冻结 `iteration.schema.json` 的 JSON 写入临时文件，再原子重命名为 `desktop-result.json`。
5. 若当前环境完全没有子智能体能力（无法获得真实子智能体标识）或关键工具受阻，按 schema 提交 `blocked`，不得由主控扮演多个角色或编造线程记录。

### 3. 跟进至终态并汇报
控制器持续评估 `(blocker, major, minor)` 未通过计数、回归检查、预算与停滞条件，直到产出终态（`completed` / `stalled` / `budget_exhausted` / `blocked` / `needs_input` 等）。终态后检查 `loop.json` 与 `history.md`，向用户汇报：
- 最终状态与停止原因；
- `best_round` 及对应的 `round-report.md`、截图对照与证据目录路径；
- 最佳轮次的源码快照目录（`source/files/`）与 `manifest.json`（不自动回滚或覆盖工作区）；
- 仍未解决的缺陷或阻塞清单。

> 使用 Codex CLI 无人值守执行时，可显式传入 `--executor cli`（需 Python 3.11+、已安装并登录 `codex` CLI，并已用 `--harness codex` 安装原生角色）。完整控制器参数见 `python3 .design-flow/iterate.py --help`。
