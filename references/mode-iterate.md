# 场景 4：完整有界迭代（`iterate`）

本模式用于**需要设计 → 实现 → 真实页面截图 → 独立双审查 → 多轮自动收敛**的完整开发交付，由外层 Python 控制器 `.design-flow/iterate.py` 管理预算、冻结基准、进度比较与源码快照。

## 前置检查（Python 与装配）

1. **Python 版本**：`.design-flow/iterate.py` 需要 **Python 3.11+**（用于标准库 `tomllib`）。运行前先确认可用的 3.11+ 命令（如 `python3 --version`、`python3.12` 或 `uv run python`）。
2. **自定义角色与控制器检查**：
   - 工作台模式：工作台根目录已有 `.codex/agents/`（含 `design_architect`、`frontend_builder`、`visual_reviewer`、`qa_reviewer`）与 `.design-flow/iterate.py`。
   - 独立业务仓库模式：若目标仓库尚未安装 `.design-flow/iterate.py` 或 `.codex/agents/*.toml`，先运行装配脚本预览并安装：
     ```bash
     python3 scripts/setup_workflow.py --mode full --target /path/to/repo --dry-run
     python3 scripts/setup_workflow.py --mode full --target /path/to/repo
     ```
3. **输入准备与场景衔接**：
   - 确保已有需求文件 `brief.md` 和至少包含 1 项真实参考的 `references.json`（工作台模式在 `.design-flow/projects/<项目名>/` 下；单仓模式在 `.design-flow/` 下）。
   - 如果此前已走过[需求拆分模式](mode-plan.md)或[纯 UI/UX 设计模式](mode-design.md)：
     - 将拆好的任务 `brief.md` 覆盖或通过 `--brief` 指定；
     - **直接传入 `--design-dir designs/<主题>`**：控制器会自动将 `design-contract.md`、`acceptance.md`（及 `reference-analysis.md`）复制到本周期根目录和 `inputs/design-seed/` 冻结；若三份基准文档齐全，首轮可直接复用既有设计进入实现与双审查，无需重复调用 `design_architect`；
     - 将改前截图登记在 `references.json` 中（`mode: "baseline"`）。
   - 如需启用控制器浏览器采证，可基于 [Playwright 采证模板](../assets/templates/browser-check.example.mjs) 配置项目专属 `.mjs` 脚本并通过 `--browser-check` 传入。

## 执行流程

### 1. 需求确认与 `--dry-run` 预检
1. 核对本轮交付形态、入口路由、用户角色、验收环境和 Mock 范围；仅对改变业务范围或验收的关键缺口向用户集中确认。
2. 使用与正式运行相同的参数加 `--dry-run` 做预检：
   ```bash
   # 工作台桌面模式示例（使用本机 Python 3.11+ 可执行文件）
   python3.12 .design-flow/iterate.py --workspace-project <项目名> --dry-run

   # 单仓桌面模式示例
   python3.12 .design-flow/iterate.py --brief .design-flow/brief.md --references .design-flow/references.json --dry-run
   ```
   - 如使用自定义主题 Brief/清单，显式传入 `--brief` 和 `--references`（相对证据根目录解析）。
   - 如需接入项目自带的浏览器采证脚本，附加 `--browser-check <相对.mjs路径>`。
   - 如需延续上一周期上下文，附加 `--history iterations/<旧运行ID>`。

### 2. 启动控制器并接手桌面交接（默认 `--executor desktop`）
1. 在后台启动正式命令（移除 `--dry-run`），等待控制器输出每轮的 `desktop-handoff.json` 路径。
2. 依次读取 `desktop-handoff.json` 和其中 `prompt` 指向的 `prompt.txt`，按交接提示词和 [角色协作与调度规程](roles-and-handoff.md) 执行：
   - **首轮**：真实调用 `design_architect`、`frontend_builder`、`visual_reviewer`、`qa_reviewer` 四个自定义角色并保存真实 `thread_id`。
   - **后续轮次**：按开放缺陷优先级（`blocker` > `major` > `minor`）挑选不超过 `fixes_per_round`（默认 3）项交给唯一写入者 `frontend_builder`，停写源码后再交 `visual_reviewer` 与 `qa_reviewer` 独立复查。
   - **每轮只做一次实现 + 一次独立审查**，不在单轮内部私自启动第二轮修复循环。
3. 严格遵守交接中的 `deadline` 与 `desktop-stop.json` 信号：收到停止信号或临近截止时，立即停止子智能体、确认停写并创建空的 `desktop-stopped` 确认文件。
4. 全部角色完成且源码停写后，将符合冻结 `iteration.schema.json` 的 JSON 写入临时文件，再原子重命名为 `desktop-result.json`。
5. 若当前聊天环境缺失原生子智能体能力（无法获得真实 `thread_id`）或关键工具受阻，按 schema 提交 `blocked`，不得由主控扮演多个角色或编造线程记录。

### 3. 跟进至终态并汇报
控制器持续评估 `(blocker, major, minor)` 未通过计数、回归检查、预算与停滞条件，直到产出终态（`completed` / `stalled` / `budget_exhausted` / `blocked` / `needs_input` 等）。终态后检查 `loop.json` 与 `history.md`，向用户汇报：
- 最终状态与停止原因；
- `best_round` 及对应的 `round-report.md`、截图对照与证据目录路径；
- 最佳轮次的源码快照目录（`source/files/`）与 `manifest.json`（不自动回滚或覆盖工作区）；
- 仍未解决的缺陷或阻塞清单。

> CLI 独立无人值守执行时，可显式传入 `--executor cli`（需已安装并登录支持独立 `.toml` 代理的 `codex` CLI）。完整控制器参数与退出码说明见工作流仓库 `README.md` 或打包资产 `assets/design-flow/`。
