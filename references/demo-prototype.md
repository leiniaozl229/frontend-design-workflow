# 功能 Demo 与多方案演示规程

用户需要可点击、可自动播放、可切换多个方案的设计 demo，并以**单个 HTML 文件**交付时，按本规程制作。主要用于 [纯 UI/UX 设计](mode-design.md)，也可用于 [需求拆分](mode-plan.md) 中的核心交互验证。

## 1. 工作位置：单独的 demo 分支

demo 代码写在单独的分支（如 `design/<主题>`）上，不混进用户的开发分支，也不合并。按用户当前工作区的状态选择检出方式，开始前把选择、分支名和基线一起向用户确认：

| 情况 | 做法 | 说明 |
| --- | --- | --- |
| 工作区干净，用户此时不在这个仓库并行开发（默认） | 在业务仓库直接新建并切换到 demo 分支：`git -C <业务仓库> switch -c design/<主题> <基线>` | 复用现有依赖和开发服务，成本最低。完成后切回原分支前先告知用户；切换会影响正在运行的开发服务和编辑器中打开的文件 |
| 工作区有未提交改动，或用户需要在原分支继续开发、同时做多个 demo | 新建独立 worktree：`git -C <业务仓库> worktree add -b design/<主题> <业务仓库>-<主题>-design <基线>` | 互不干扰，但需要重新安装依赖、占用额外磁盘 |
| 已有可复用的 demo 分支或 worktree | 直接使用 | 先记录 `git status`，确认没有不属于本次 demo 的改动 |

- 不使用 `stash`、`reset`、`checkout -- .` 等方式清理用户的改动来腾出工作区；工作区不干净时只能选 worktree，或请用户先自行处理。
- 下文「demo 工作区」指 demo 分支所在的检出目录：直接切换时就是业务仓库本身，使用 worktree 时是 worktree 目录。
- 工作台模式：worktree 可放在 `projects/<项目名>-<主题>-design`，方便浏览器验证和后续单独审查。无论哪种方式，demo 产物和设计文档都写回原项目归档目录下的 `<场景目录>/demo/`。
- 依赖：worktree 需按项目约定安装依赖（如 `pnpm install`）。添加 `vite-plugin-singlefile` 等构建依赖只改动 demo 分支的 `package.json` 与 lock 文件；需要联网安装时先向用户确认。
- 产物目录：下文 `<场景目录>` 指设计阶段的 `designs/<主题>/` 或需求拆分阶段的 `requirements/<主题>/`。
- 边界：只在 demo 分支上写代码，另外只写 `<场景目录>/demo/`；不合并、不推送，是否提交由用户决定。demo 代码是设计参考，进入 [完整迭代](mode-iterate.md) 时由 `frontend_builder` 按冻结契约在业务分支实现，不直接合并 demo 分支。

## 2. 离线数据与路由

- 单 HTML 以 `file://` 打开，没有后端。优先使用项目已有的 Mock 或离线数据层；没有时在 demo 分支中添加演示专用数据，并在页面或 README 中标明为演示数据。
- 覆盖演示需要的状态（正常、空、加载、错误等），与设计契约的状态要求一致。
- 路由使用 hash 或内存模式，保证 `file://` 下可用。

## 3. 多方案

- 一般 2–3 个方案。每个方案有稳定 `id`、方案名和一句话 `summary`（设计思路与适用场景）。
- 只在有差异的组件处按 `demo.variant` 分支，数据、路由和其余页面共用，便于公平对比。
- 各方案中场景会用到的元素使用相同的 `data-demo` 标记，使同一个场景能在所有方案上播放；方案特有的步骤用 `variants` 限定。

## 4. 功能播放

- 播放外壳使用本 Skill 的 [demo-kit](../assets/demo-kit/README.md)：复制 `demo-kit.js` 与 `demo-kit.d.ts` 到 demo 工作区，按其 README 接入。
- 场景来自需求的核心用户路径和验收条目（设计阶段为 `acceptance.md` 的交互条目，需求拆分阶段为 `plan.md` 任务清单的「验收场景」），一个场景对应一条完整路径（入口 → 操作 → 结果），通常 4–10 步。
- 每步 `caption` 用产品语言写「用户做什么、看到什么」，不写实现细节。
- 短暂出现的反馈（提示、加载态）用紧跟在操作后的 `waitFor` 步骤展示，它会与上一步连续执行；不要把它和触发它的操作拆成需要分别点击的两步。
- 目标元素用 `data-demo="..."` 定位，不依赖样式类名或文案。需要应用内部动作（重置数据、切换 Mock 状态、模拟服务端推送）时用 `call` 步骤。

## 5. 关联需求清单

- 有需求拆分产出的 `plan.md` 时，demo 必须关联它：用 `<skill>/scripts/plan_to_demo.py` 从任务清单生成需求数据放进 demo 工作区，不在 demo 中手抄任务内容。`plan.md` 更新后重新生成并重新打包。
  ```bash
  python3 <skill>/scripts/plan_to_demo.py --plan <归档目录>/requirements/<主题>/plan.md --output <demo 工作区>/src/demo/plan.json
  ```
- 每个场景用 `tasks` 标明演示的任务编号；覆盖多个任务的场景在步骤上用 `task` 标明，需要指向需求原文时用 `req` 写章节或条目（如 `PRD 3.2`）。
- 每个处于本期范围的任务至少有一个场景演示，或在 demo README 中写明不演示的原因（如纯后端、待排期）。需求面板会把没有场景的任务标为「当前方案暂无演示」。
- 评审时展开需求面板（`planPanel: 'open'` 或 `?panel=1`），逐个任务点击「播放」，按任务对照需求、现状差距和交付结果。

## 6. 打包单 HTML

- 优先使用项目已有的单文件构建命令（如 `build:single`）。没有时在 demo 分支中添加：Vite 项目使用 `vite-plugin-singlefile`，并设置 `base: './'`、足够大的 `assetsInlineLimit`、`cssCodeSplit: false`、`inlineDynamicImports: true`；`public/` 下仍以 URL 引用的图片、字体再内联为 data URI。
- 构建产物应只剩一个 `index.html`，复制为 `<场景目录>/demo/<主题>-demo.html`。

## 7. 交付前自检

1. 以 `file://` 直接打开产物：无白屏，控制台无错误，无失败的网络请求。
2. 每个「场景 × 适用方案」组合用 `?variant=<id>&scenario=<id>&autoplay=1&speed=2` 播放到结束，确认 `html[data-demo-status="done"]`；再用工具栏「单步」逐步走完一遍，确认弹窗、抽屉打开时工具栏仍可点击。出现 `error` 时记录原因并修复。
3. 桌面和窄屏视口各检查一次工具栏、需求面板、高亮和说明是否遮挡关键内容。
4. 关联了需求清单时，确认需求数据由当前版本的 `plan.md` 生成，面板中每个本期任务都有场景或在 README 写明原因。
5. 关键状态截图（可加 `&demo-ui=0` 隐藏工具栏）保存到 `<场景目录>/demo/evidence/`，并实际查看。
6. 未能完成的检查如实写入 README，不声称已通过。

## 8. 产物与回写

`<场景目录>/demo/` 下：

- `<主题>-demo.html`：单文件 demo。
- `README.md`：按 [demo 说明模板](../assets/templates/demo-readme.md) 填写打开方式、方案与场景、URL 参数、构建来源和自检结果。
- `evidence/`：自检截图与记录。

设计阶段在 `design-contract.md` 中增加「方案对比与选择」，需求拆分阶段写入 `plan.md` 的「方案对比与选择」小节：各方案思路、关键差异、优缺点、推荐方案及理由、评审结论（待定 / 已选），以及 demo 的分支、基线提交和单 HTML 路径。评审选定后记录结论；进入迭代前把设计契约与验收收敛为选定方案（见 [完整迭代](mode-iterate.md) 的输入准备）。
