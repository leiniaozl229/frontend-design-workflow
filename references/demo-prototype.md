# 功能 Demo 与双形态演示规程（React / Vue）

用户需要在真实前端项目中演示完整页面、按需求清单逐页体验交互、鸟瞰功能流程画布或对比多个候选方案时，按本规程制作。主要用于 [纯 UI/UX 设计](mode-design.md)，也可用于 [需求拆分](mode-plan.md) 中的核心交互验证。

**核心原则**：不再制作原生 HTML + DOM 自动化脚本播放外壳（无 `click`/`fill`/`waitFor` 编排、无元素级 highlight 框、无假鼠标、无翻页进度条）。直接在业务项目（或 demo 仓库）内用 **React 或 Vue** 编写，**同一份声明式数据同时驱动「交互（默认主形态）」与「画布（辅助总览）」**，打包与产物形态交由具体项目自行处理。

## 1. 是否制作与规模

在项目分支上制作可交互功能 demo 仍有一定研发与数据准备成本。开始前先判断是否值得做、做到哪一档，把判断和建议告诉用户确认。

不建议制作，改用设计文档、截图或轻量草图的情况：

- 方向尚未确定的早期探索；
- 简单的单页静态展示，设计契约和截图已能说清；
- 需求核心规则仍在剧烈变动。

适合制作的情况：多页面链路、状态分支较多、评审方需要 1:1 上手操作，或有 2–3 个候选方案需要同数据对比拍板。

| 档位 | 内容 | 适用 |
| --- | --- | --- |
| 轻量（默认） | 单一方案，覆盖 1–3 个核心功能点的关键页面与状态 | 演示主流程、验证关键交互与异常态 |
| 完整 | 覆盖多模块或 2–3 个候选方案对比，按需求清单成体系组织页面与画布链路 | 跨模块重构、多方异步评审、多方案拍板 |

- 有 `plan.md` 时，两档都通过 `scripts/plan_to_demo.py` 关联需求清单。
- 边缘状态（保存失败、冲突、发送失败、空态、无权限、加载失败等）用**种子数据、路由 query 参数或少量 preview props 直达**，不写任何 DOM 自动操作脚本。
- 需要超出档位上限，或从轻量升级为完整时，先与用户确认。

## 2. 工作位置：单独的 demo 分支

demo 代码写在单独的分支（如 `design/<主题>`）上，不混进用户的开发分支，也不自动合并。按用户当前工作区的状态选择检出方式，开始前把选择、分支名和基线一起向用户确认：

| 情况 | 做法 | 说明 |
| --- | --- | --- |
| 工作区干净，用户此时不在这个仓库并行开发（默认） | 在业务仓库直接新建并切换到 demo 分支：`git -C <业务仓库> switch -c design/<主题> <基线>` | 复用现有依赖和开发服务，成本最低。完成后切回原分支前先告知用户 |
| 工作区有未提交改动，或用户需要在原分支继续开发、同时做多个 demo | 新建独立 worktree：`git -C <业务仓库> worktree add -b design/<主题> <业务仓库>-<主题>-design <基线>` | 互不干扰，但需按项目约定安装依赖 |
| 已有可复用的 demo 分支或专用 demo 仓库 | 直接在对应分支上迭代 | 先记录 `git status`，确认无无关改动 |

- 不使用 `stash`、`reset`、`checkout -- .` 清理用户改动。
- 边界：只在 demo 分支与 `<场景目录>/demo/` 写入，不合并、不推送，是否提交由用户决定。进入 [完整迭代](mode-iterate.md) 时由 `frontend_builder` 按冻结契约在业务分支实现，不直接合并 demo 分支。

## 3. 框架原生实现与双形态架构

直接在项目既有的 **React** 或 **Vue** 技术栈内实现，复用真实页面组件、路由、设计 token 与 Mock 数据层，禁止单独拼一份脱离项目组件库的原生 HTML 假页面。

本 Skill 内置两份**零第三方 UI 库依赖、可直接运行并打包为单 HTML 的预设参考样例**：
- **React 预设 Demo**：[examples/demo-react](../examples/demo-react/package.json)（`pnpm install && pnpm dev` 本地预览，`pnpm build:single` 产出可 `file://` 双击打开的 `dist-demo/demo-react.html`）
- **Vue 3 预设 Demo**：[examples/demo-vue](../examples/demo-vue/package.json)（`pnpm install && pnpm dev` 本地预览，`pnpm build:single` 产出 `dist-demo/demo-vue.html`）

接入具体项目时，可直接参考或拷贝对应样例里的 `src/demo/`（`flows.ts`、`shell-context.ts`、`DemoShell`、`demo-shell.css`）与 `DesignOverview`，并把颜色 token 替换为项目自身的设计变量。

### 3.1 单一声明式数据源（零 DOM 耦合）

在 `src/demo/flows.ts` 中维护唯一数据源（**纯元数据，不引入页面组件**，避免破坏业务路由的代码分割）：

- `FLOWS`：按功能点（对应 `plan.json` 的任务 id）组织的页面清单 `screens` 与流向连线 `edges`。
- 每条 `ScreenSpec` 同时服务交互态与画布态，核心字段：
  - `id`、`item`（需求条目编号）、`title`、`variant`（可选状态标签，如「状态：保存失败」）、`note`（一句话说明）
  - `path`（路由路径）、`href`（可选，带 query 的状态直达链接，如 `?previewSaveState=error`、`?mock=forbidden`）、`match`（详情类路由前缀匹配）
  - `col`、`row`、`height`（仅画布排布使用）
- 导出纯函数：`orderedScreensForFlow`（严格对齐左侧章节顺序）与 `findScreenByLocation`（根据当前真实路由反向定位所属功能点与页面，优先留在当前功能点）。

### 3.2 演示壳形态（仅保留两种状态）

用外层持久化组件 `DemoShell`（React 组件或 Vue 组件，包裹应用路由 `<Routes>` / `<RouterView>`；禁止用 `iframe` 套自己），**只保留「深色左侧停靠侧栏」与「左上角自动隐去收起胶囊」两种形态**（不做拖动悬浮窗、不做自动翻页进度条）：

1. **深色左侧停靠侧栏（默认展开，可拖拽调整宽度）**
   - 视觉：挂载项目暗色 token（如 `data-theme="dark"`），无外阴影（`box-shadow: none`，以 1px 细边框与右侧亮色业务界面清晰分隔）；侧栏展开时允许右侧应用容器适当放宽 `min-width`，避免 1280 窄屏裁切右上角操作。
   - 宽度调整：默认宽 `276px`，右侧边缘提供可拖拽手柄（`role="separator"`、`aria-orientation="vertical"`，范围 `220–520px` 并保证右侧舞台保留至少 `360px`）；支持双击手柄或按 `Home` 恢复默认宽、键盘 `ArrowLeft` / `ArrowRight` 微调（`±16px`），并用 `sessionStorage` 记住当前会话宽度；拖拽期间为外壳加 `.is-resizing`（`cursor: col-resize; user-select: none` 且舞台 `pointer-events: none`），避免误选文字或吞事件。
   - 顶部：文档标题 + 「收起侧栏」按钮 + `[ 交互 | 画布 ]` 分段切换。
   - 主体与缩进层级：需求清单（功能点卡片 → 交互态可按需展开的「需求原文」→ 章节 → 页面列表）。无翻页卡片，目录区保留充足纵向空间；章节编号设固定最小列宽（使章节标题左边界对齐），页面项圆点与章节标题起始位置精确对齐、页面标题再向内缩进一级（存在子分组时再缩进一级），避免页面文字探出到章节标题左侧破坏树形层级；悬停页面项可看一句话说明 `note`。
2. **左上角收起胶囊（自动隐去 + 悬停唤出）**
   - 收起侧栏后，右侧页面占满 100% 视口宽度。
   - 胶囊固定在左上角，仅保留「展开侧栏」与「切换交互 / 画布」两个按钮；收起后短暂显示（约 2 秒）提示位置，随后淡出并置 `pointer-events: none` 放行底层点击；监听指针移入左上角热区（如 `116×56`）或获得键盘焦点时重新浮现，移出约 0.9 秒后再次隐去。
   - 支持 URL 参数 `?demo-ui=0` 完全隐藏壳层，便于干净截图。

### 3.3 交互态（主形态）与画布态（辅助形态）

- **交互态（默认，对应真实业务路由）**
  - 右侧 1:1 渲染真实可交互业务页面，路由、链接、表单、弹窗、Mock API 全部原生生效，用户可随时自由点击体验。
  - 点击左侧目录中的页面项直接跳转至对应 `href`；边缘状态通过种子实体、URL query（如 `?previewSaveState=error`、`?preview=send-error`、`?mock=load-error`）直达。
  - 不做 DOM 自动操作脚本、不做元素级 highlight 红框、不做假鼠标指针、不做上下页自动翻页。
- **画布态（辅助全局视角，挂载独立懒加载路由如 `/design-overview`）**
  - 左侧继续由 `DemoShell` 承载，不重复渲染导航；右侧顶部展示当前功能点标题、PRD 章节标签与可展开的需求正文，下方渲染当前功能点的 1920 桌面宽缩略画板与 SVG 流向连线。
  - 缩放与平移只写 `transform`（不触发框架重渲染），画板内容按页面组件懒加载映射渲染一次。
- **交互 ↔ 画布的自然空间缩放切换**
  - **交互 → 画布（轻微退后）**：镜头先对齐刚才所在页面的 1:1 位置，再平滑退后到**局部可读比例**（当前画板约占视口宽 60%–65%、约 100% 缩放，而非直接缩成全局小图），正文清晰且露出相邻画板与连线；需要全局俯瞰所有画板时，通过右下角「铺满」按钮或双击画布空白处主动触发。
  - **画布 → 交互（平滑钻入）**：双击画板任意位置、点击画板右上角「进入交互」胶囊、点侧栏「交互」Tab，或在画布态二次点击左侧已聚焦页面，目标画板平滑放大对齐舞台，周边画板与画布顶栏淡出，随后无缝切到 1:1 真实路由。
  - **层级保护**：常规浏览与拉远过渡期间，画布视口严格保持 `overflow: hidden`，顶栏与缩放控件显式高于画布视口层级，禁止上方画板或连线溢出遮挡顶栏。

## 4. 离线数据与多方案

- **数据层**：优先复用项目已有的 Mock / 内存数据层；缺失时在 demo 分支补充演示种子数据，并在页面或说明中标明为演示数据。
- **多方案（仅完整档按需使用）**：一般 2–3 个方案；轻量档只做一个方案，不显示方案切换。
  - 每个方案有稳定 `id`、名称与一句话 `summary`，通过 URL 参数（如 `?variant=<id>`）或上下文状态在差异组件处分支，数据、路由与公共页面共享。

## 5. 关联需求清单

- 有 `plan.md` 时，用 `<skill>/scripts/plan_to_demo.py` 生成需求 JSON 供 `DemoShell` 与 `flows.ts` 消费，不在源码中手抄任务正文：
  ```bash
  python3 <skill>/scripts/plan_to_demo.py --plan <归档目录>/requirements/<主题>/plan.md --output <demo 工作区>/src/demo/plan.json
  ```
- 在 `plan.md` 任务表的「演示方式」列记录每个任务对应的落点（如 `交互 <screen_id>`、`预览态 <screen_id>`、`部分 <screen_id>`、`无`）；未进 demo 的本期任务在 demo README 中一句话说明原因。

### 5.1 演示中心卡片

每个 React 或 Vue 功能 demo 都要在 **demo 分支的 Git 仓库根目录** 创建或更新 `demo.json`。交互和画布共用一张卡片。即使没有 `plan.md` 也要根据实际演示内容填写。直接参考 [示例文件](../assets/templates/demo.example.json)，不要把示例内容带入交付。

1. 运行 `git branch --show-current` 确认所属分支。新需求从其他分支切出时，重写继承的描述、链接、方案和状态。沿用同一需求时保留用户手写内容，只同步有变化的字段。若原文件属于其他工具，先确认其用途，避免覆盖。
2. 用评审人员能看懂的语言写明“在哪里、能做什么、结果如何”。使用已确认的资料及实际可操作的页面。不要写入详细验收任务、Git 记录、内部文件路径、密钥或登录参数。
3. 更新需求范围、方案选择或评审结论时，同步维护卡片。交付前对照实际页面核验。生成卡片本身不会提交源码或发布站点。

| 字段 | 取值与规则 |
| --- | --- |
| `branch`、`title` | 当前完整分支名、简短需求名称。工作流始终填写两项 |
| `description`、`features` | 一句话简介和 2–4 个简短功能名称。功能不足时按实际数量填写 |
| `platform`、`framework` | 产品名和交付框架。框架选 `react`、`vue` 或 `both`。只有两套都需要展示时才用 `both` |
| `status` | 可选。草稿 `draft`、评审中 `review`、已通过 `approved`、已归档 `archived`。没有明确依据就省略，不能从构建成功推断评审通过 |
| `prd` | 可选的 `{title, url}`。从来源登记中取面向该受众的 HTTP(S) 文档链接。只有本地文档、链接未确认或不宜分享时省略 |
| `variants` | 多方案时填写 `{id, name}` 数组。每个 id 唯一，与主入口实际支持的 `?variant=` 值一致。单方案用空数组，避免沿用旧方案 |

在根目录运行 `python3 -m json.tool demo.json` 校验语法。有 `scripts/pages-card.mjs` 时再运行 `node scripts/pages-card.mjs` 核对字段和分支。逐一核实需求文档、方案直达和实际框架入口，记录未能验证的链接。保留 `plan.json` 给演示壳使用。

## 6. 构建与打包

**优先遵循具体项目既有的构建与交付习惯**（如内部预览服务、静态部署或项目已有的 `build:demo` / `build:single` 脚本）。

当项目需要**产出可离线双击（`file://`）直接分享的单个 HTML 文件**，且尚未配置打包流程时，按以下 React / Vue 通用方案在 demo 分支接入（新增构建依赖前先向用户确认）：

### 6.1 路由兼容 `file://` 与子路径静态托管

非 `http(s):` 协议打开时 pathname 不由应用控制；单文件包以 `base: './'` 部署在跨项目演示中心子路径（如 `/demo-hub/demos/<repo>/<slug>/`）下时同样没有固定的根路径，需自动退回 Hash 路由：

- **React Router**：
  ```ts
  const isHttp = /^https?:$/.test(location.protocol)
  const useHash = !isHttp || import.meta.env.BASE_URL === './' || (window as any).__DEMO_HASH_ROUTER__ === true
  const router = (useHash ? createHashRouter : createBrowserRouter)([{ path: '*', element: <App /> }], useHash ? undefined : { basename: import.meta.env.BASE_URL })
  ```
- **Vue Router**：
  ```ts
  const isHttp = /^https?:$/.test(location.protocol)
  const useHash = !isHttp || import.meta.env.BASE_URL === './' || window.__DEMO_HASH_ROUTER__ === true
  const history = useHash ? createWebHashHistory() : createWebHistory(import.meta.env.BASE_URL)
  ```

### 6.2 Vite 单文件构建配置（React / Vue 通用）

在 `vite.config.ts` 中为 `--mode demo`（或 `single`）开启 `vite-plugin-singlefile` 并关闭分包：

```ts
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig(({ mode }) => {
  const isDemo = mode === 'demo'
  return {
    base: './',
    plugins: [/* react() 或 vue() */, ...(isDemo ? [viteSingleFile()] : [])],
    build: isDemo ? {
      outDir: 'dist-demo',
      cssCodeSplit: false,
      assetsInlineLimit: 100 * 1024 * 1024,
      sourcemap: false,
      rollupOptions: { output: { inlineDynamicImports: true } },
    } : {},
  }
})
```

### 6.3 单文件收口脚本（内置）

`vite-plugin-singlefile` 仅内联打包后的 JS/CSS，`public/` 下按 URL 引用的图片/图标/字体仍会残留在输出目录，且部分浏览器在 `file://` 下直接加载 `<script type="module">` 会触发 CORS 拦截。使用本 Skill 内置的零依赖脚本收口并导出：

```bash
vite build --mode demo && node <skill>/scripts/finalize_single_html.mjs --dir dist-demo --output <目标目录>/<主题>-demo.html
```

- 自动将输出目录中的图片/字体资产内联为 `data:` URI 并清理旁文件；
- 将内联的 `<script type="module">` 转为 classic `<script>` 移至 `</body>` 前（确保 `#root` / `#app` 已存在），替换 `import.meta.url` 为 `document.baseURI`，并用 `node:vm` 提前校验语法；
- 支持 `--keep-module`（仅内联静态资产、保留 module 脚本）与 `--strict-assets`（存在无法内联的外部资产时报错退出）。

### 6.4 发布到跨项目演示中心（`design/demo-hub`）

需要把当前分支的静态目录或单文件 HTML 汇总到团队统一演示中心（`https://design.pages.infini-ai.com/demo-hub/`）时，使用内置桥接脚本（自动按 `<repo>/<branch-slug>` 命名空间隔离，支持按项目筛选与按 PRD 分组）：

```bash
# 本地预览验证（不推送远端）
node <skill>/scripts/publish_to_demo_hub.mjs --no-push --out-dir ../demo-hub/.local-preview \
  --source-repo <demo 工作区> --input <静态目录或单文件 HTML>

# 推送到 design/demo-hub 的 pages-hub 分支
node <skill>/scripts/publish_to_demo_hub.mjs \
  --source-repo <demo 工作区> --input <静态目录或单文件 HTML>
```

> 仅在用户明确要求发布/推送时执行推送；默认可先 `--no-push` 本地校验。

## 7. 交付前验证

不再使用无头浏览器重放 DOM 自动化脚本；改为「静态校验 + 快速人工/浏览器走查」：

1. **类型、Lint 与构建**：运行项目既有的类型检查、Lint、设计 token 检查及构建命令，确认全部通过。
2. **数据覆盖单测**：为 `flows.ts` 编写轻量纯逻辑单测（无需启动浏览器），钉死：
   - 每个功能点与章节都至少关联一个页面，无空章节；
   - 页面 `id` 在功能点内唯一；
   - 路由与 query 预览态反向匹配（`findScreenByLocation`）准确命中目标帧。
3. **浏览器走查**：
   - 检查默认进入的交互态页面、关键交互与边缘状态直达路由无报错、无白屏；
   - 验证「交互 ↔ 画布」往返缩放切换自然、顶栏不被上方画板/连线遮挡、1280 窄屏下侧栏展开不裁切页面操作；
   - 验证侧栏右缘拖拽改宽（`220–520px`）、双击恢复默认宽度、章节与页面项层级缩进对齐，以及侧栏收起后左上角胶囊按时隐去、鼠标移至左上角正常唤出并可展开；
   - 若项目产出独立构建包（如单 HTML 或静态包），按项目实际打开方式验证一次。

## 8. 产物与回写

在 demo 分支交付根目录 `demo.json`，向用户说明卡片标题、框架及验证结果。

`<场景目录>/demo/` 下记录：

- `README.md`：按 [demo 说明模板](../assets/templates/demo-readme.md) 填写启动/打开方式、页面与状态清单、多方案说明（如有）、项目构建命令与验证记录；若项目产出可分享构建文件，一并记录产物路径。
- `evidence/`：按需保存关键验证截图或记录。

设计阶段在 `design-contract.md`、需求拆分阶段在 `plan.md` 的「方案对比与选择」中记录方案取舍、评审结论与 demo 分支/基线信息；迭代期小改只跑类型检查与覆盖单测，攒批或交付前再做完整构建与走查。
