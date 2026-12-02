# demo-kit

设计演示原型的外壳：页面左侧的演示侧栏中切换方案、按需求选择场景，按场景脚本在页面内自动演示（高亮、光标、步骤说明），支持播放、暂停、单步、重播和调速。侧栏让出自己的宽度，不覆盖页面。无依赖、不绑定框架，可被 `vite-plugin-singlefile` 内联进单 HTML。

- `demo-kit.js`：加载后提供 `window.DemoKit`。
- `demo-kit.d.ts`：TypeScript 类型。
- `example.html`：可直接打开的示例，两个方案、三个场景（「浏览列表」「新建智能体」两个方案都有，「批量删除」只在表格方案提供），并关联示例需求清单 `example-plan.md`（`example-plan.js` 由脚本生成）。

工作流规程见 [demo-prototype.md](../../references/demo-prototype.md)。

## 接入 Vite 项目（React / Vue 通用）

1. 复制 `demo-kit.js` 与 `demo-kit.d.ts` 到 demo 分支的工作区，例如 `src/demo/demo-kit/`。
2. 新建 `src/demo/config.ts`：

```ts
import './demo-kit/demo-kit.js'
import type {} from './demo-kit/demo-kit'

export const demo = window.DemoKit.createDemo({
  title: '智能体列表改版',
  variants: [
    { id: 'cards', name: '方案 A · 卡片', summary: '卡片网格，突出头像与描述' },
    { id: 'table', name: '方案 B · 表格', summary: '紧凑表格，便于对比与批量操作' }
  ],
  // 路由跳转交给应用路由；单 HTML 用 hash 路由
  navigate: async to => (await import('@/router')).default.push(String(to)),
  scenarios: [
    {
      id: 'create',
      name: '新建智能体',
      steps: [
        { caption: '从左侧导航进入智能体列表', action: 'navigate', to: '/agents' },
        { caption: '点击「新建智能体」', target: '[data-demo="agent-create"]' },
        { caption: '填写名称', action: 'fill', target: '[data-demo="agent-name"]', value: '客服助手' },
        { caption: '保存', target: '[data-demo="agent-save"]' },
        { caption: '列表顶部出现新智能体', action: 'waitFor', target: '[data-demo="agent-row-new"]' }
      ],
      end: '可切换方案后重播对比。'
    }
  ]
})
```

3. 在入口文件挂载应用之前引入：`import { demo } from './demo/config'`。
4. 在有差异的组件里按方案分支，其余代码共用：

```tsx
// React
return demo.variant === 'table' ? <AgentTable /> : <AgentCards />
```

```vue
<!-- Vue -->
<AgentTable v-if="demo.variant === 'table'" />
<AgentCards v-else />
```

5. 给场景中会操作或说明的元素加稳定标记 `data-demo="..."`，各方案使用相同的标记名。

## 场景与需求任务

- **方案（variant）**：同一需求的不同设计，在侧栏顶部切换，例如卡片 / 表格。
- **任务（task）**：`plan.md` 中的需求条目，侧栏按任务分组，点击任务展开需求原文、交付结果和验收场景。
- **场景（scenario）**：一段可播放的操作路径（入口 → 操作 → 结果），列在所演示的任务下面。点击场景只是选中，**不会自动播放**，需点击播放键（或按空格）才开始；选中后页面会先停在第一步的页面（第一步是 `navigate` 时先执行跳转，不显示说明）。

场景和任务是多对多关系：一个场景可以覆盖多个任务，会出现在每个任务下面（示例中「新建智能体」同时列在 T1、T2 下）；一个任务也可以有多个场景（T1 另有「浏览列表」）；任务在当前方案下没有场景时标为「当前方案暂无演示」（示例的卡片方案中的 T3）。没有关联任务的场景归入「其他场景」；没有需求清单时，侧栏直接列出全部场景。

## 关联需求清单（plan.md）

1. 用 Skill 脚本从 `plan.md` 的任务清单生成需求数据，plan 更新后重新生成：

```bash
python3 <skill>/scripts/plan_to_demo.py --plan <产物根>/requirements/<主题>/plan.md --output src/demo/plan.json
```

2. 在配置中传入 `plan`，并把场景和步骤关联到任务编号：

```ts
import plan from './plan.json'

export const demo = window.DemoKit.createDemo({
  plan,
  scenarios: [
    {
      id: 'create',
      name: '新建智能体',
      tasks: ['T2'],
      steps: [
        { caption: '点击「新建智能体」', target: '[data-demo="agent-create"]', req: 'PRD 3.2' }
      ]
    }
  ],
  // ...
})
```

- 侧栏按任务列出场景，点击任务展开需求与现状、交付结果、验收场景和前置依赖；播放时当前步骤所属的任务高亮。需求或场景较多时出现筛选框，可按编号、名称或状态筛选。
- 场景名以任务编号开头（如「A1-02 离开时放弃修改」）时，列在该任务下会省略编号。
- 每步说明旁显示需求来源标签，例如「T2 · PRD 3.2」。场景只关联一个任务时，步骤默认标注该任务；一个场景覆盖多个任务时，在步骤上用 `task` 标明。
- 不经打包直接用 `<script src>` 加载时，加 `--format global` 生成 `window.DEMO_PLAN = ...` 的脚本。

## 步骤动作

| action | 说明 | 关键字段 |
| --- | --- | --- |
| `click`（有 target 时默认） | 高亮并点击 | `target` |
| `fill` | 逐字输入，兼容 React / Vue 受控输入框 | `target`、`value`、`typing`、`append` |
| `select` | 选择原生下拉框 | `target`、`value` |
| `hover` / `focus` | 悬停 / 聚焦 | `target` |
| `press` | 按键，例如 Enter、Escape | `key`、可选 `target` |
| `navigate` | 跳转路由 | `to`（字符串或函数），或全局 `navigate` |
| `waitFor` | 等待元素出现并高亮 | `target`、`timeout` |
| `wait` | 停顿 | `ms` |
| `scroll` | 滚动到元素或纵坐标 | `target` 或 `y` |
| `call` | 执行应用内逻辑，如切换 Mock 状态、模拟推送 | `run(ctx)` |
| `caption`（无 target 时默认） | 只显示说明，可配合 `target` 高亮区域 | `caption` |

通用字段：`chain`（与上一步连续执行，见下文）、`caption`（步骤说明）、`task` / `req`（需求来源标注）、`variants`（仅在这些方案执行）、`before` / `duration`（停顿时长）、`timeout`。场景可设 `tasks`（关联的任务编号）、`setup(ctx)`（首步前执行）、`variants`（仅在这些方案提供）和 `end`（结束说明，停留 `endDuration` 毫秒后自动收起，默认 3000，设为 0 则一直显示）。

## 行为约定

- **界面**：页面左侧的深色侧栏（`dock: 'right'` 放到右侧，`sidebarWidth` 调整宽度），自上而下为标题与需求来源、方案切换、当前场景与播放控制、按需求分组的场景列表。进度条按步骤分段，相邻任务之间留出间隔，当前步骤闪烁提示正在执行。高亮时压暗其余页面（`spotlight: false` 关闭）。
- **两种形态**：侧栏标题右侧的按钮可在「停靠侧栏」和「悬浮窗」之间切换，选择和位置在本标签页内刷新后保留（`layout: 'float'` 或 `?layout=float` 指定初始形态）。
  - 停靠侧栏：页面整体让出宽度，不覆盖内容，适合边看需求边演示。
  - 悬浮窗：不占页面宽度，页面保持真实宽度；拖动标题栏移动位置，收起后变成可拖动的小播放条。演示目标被悬浮窗挡住时，悬浮窗自动变淡，鼠标移上去恢复。适合评审宽度敏感的布局。
- **不覆盖页面**：停靠时侧栏通过给 `<html>` 加外边距让页面整体让出宽度；收起后只剩 52px 宽的窄条，仍可播放、暂停、单步和重播。
- **调整宽度**：拖动侧栏内侧边缘可调整宽度（最小 240px）。停靠时最多把页面压到 `minContentWidth`（默认 1024px），悬浮窗最多到视口宽度；宽度按两种形态分别记住。手柄获得焦点后可用 ←/→（按住 Shift 步长 64px）、Home / End 调整。
- **宽度影响**：展开侧栏时应用可用宽度减少侧栏宽度（默认 320px，拖动后会改变），而 CSS 媒体查询仍按整个窗口判断，所以评审宽度敏感的布局时应改用悬浮窗或收起侧栏。让出宽度后不足 `minContentWidth`（默认 1024px）时，展开的侧栏改为浮在页面上，点击页面或开始播放时自动收起，页面保持原宽度。应用自身 `position: fixed` 的元素（如固定侧边导航）以整个窗口定位，可能被侧栏挡住，这时用 `pushContent: false` 或收起侧栏。
- **截图**：验收截图、视觉对比一律加 `?demo-ui=0`，此时不显示侧栏也不让出宽度，页面宽度与真实使用一致。

- **切换方案**默认带参数重新加载页面（`variantSwitch: 'reload'`），每个方案从干净状态开始；应用在挂载前读取 `demo.variant`。不想刷新时用 `variantSwitch: 'live'` 并在 `onVariantChange` 或 `demo.subscribe` 中重新渲染。
- **重播**默认重新加载页面（`restart: 'reload'`）；改为 `restart: 'setup'` 时由场景 `setup` 负责重置。
- **连续步骤**：`waitFor` 是对上一步结果的观察（如保存后出现的提示），默认与上一步连成一组，单步和暂停都不会在两者之间停下，避免短暂出现的提示在等待时消失。其他需要连续执行的步骤设 `chain: true`。
- 高亮目标被隐藏或移除（如弹窗关闭）时，高亮与压暗自动清除。
- 播放中用户点击页面会自动暂停，可直接手动操作。快捷键：空格播放 / 暂停，→ 单步，← 上一步，R 重播。
- **上一步**：回到干净状态后快速重放到上一步（不播放动画和说明）。场景有 `setup` 时由它重置状态；`restart: 'reload'` 时会先重载页面再快进，页面会闪一下、耗时略长。
- 原生模态 `<dialog>` 打开时，浮层会自动挂进弹窗，保证高亮和侧栏可见、可点击。

## URL 参数与自检

| 参数 | 作用 |
| --- | --- |
| `?variant=<id>` | 打开指定方案 |
| `&scenario=<id>` | 选中指定场景 |
| `&autoplay=1` | 打开后自动播放（默认不播放，仅用于自检或录屏） |
| `&speed=2` | 播放速度：0.5、1、1.5、2 |
| `&demo-ui=0` | 隐藏侧栏且不让出宽度，便于截取干净截图 |
| `&panel=1` / `&panel=0` | 展开 / 收起侧栏或悬浮窗 |
| `&layout=float` / `&layout=dock` | 以悬浮窗 / 停靠侧栏形态打开 |

播放状态同步在 `<html>` 上：`data-demo-variant`、`data-demo-scenario`、`data-demo-status`（`idle` / `playing` / `paused` / `done` / `error`）、`data-demo-step`、`data-demo-task`（当前步骤所属任务）。自动化检查可等待 `html[data-demo-status="done"]`。
