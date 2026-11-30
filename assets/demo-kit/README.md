# demo-kit

设计演示原型的外壳：顶部切换方案，按场景脚本在页面内自动演示（高亮、光标、步骤说明），支持播放、暂停、单步、重播和调速。无依赖、不绑定框架，可被 `vite-plugin-singlefile` 内联进单 HTML。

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

- **方案（variant）**：同一需求的不同设计，工具栏中间切换，例如卡片 / 表格。
- **场景（scenario）**：一段可播放的操作路径（入口 → 操作 → 结果），工具栏左侧选择。只有一个场景时显示为场景名，多个时显示为下拉框。
- **任务（task）**：`plan.md` 中的需求条目，在需求面板中列出，用于核对覆盖情况。

场景和任务是多对多关系：一个场景可以覆盖多个任务（示例中「新建智能体」覆盖 T1、T2），一个任务也可以有多个场景（T1 另有单独的「浏览列表」），还可能在当前方案下没有场景（示例的卡片方案中 T3 显示「暂无演示」）。需求面板里的「播放」是快捷入口，播放关联该任务的第一个场景，并从场景第一步开始。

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
  planPanel: 'open',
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

- 工具栏出现「需求 N」按钮，展开后按任务列出需求与现状、交付结果、验收场景和状态；有关联场景的任务可直接「播放」，当前步骤所属的任务高亮。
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

- **界面**：底部深色播放条（`toolbarPosition: 'top'` 可移到顶部），从左到右为标题与场景、方案切换、重播 / 播放 / 单步、进度与速度、需求清单、收起。进度条按步骤分段，相邻任务之间留出间隔，当前步骤闪烁提示正在执行。高亮时压暗其余页面（`spotlight: false` 关闭）；高亮元素被播放条或需求面板挡住时，它们会自动变淡。窄屏下播放条换行，需求面板改为底部抽屉。

- **切换方案**默认带参数重新加载页面（`variantSwitch: 'reload'`），每个方案从干净状态开始；应用在挂载前读取 `demo.variant`。不想刷新时用 `variantSwitch: 'live'` 并在 `onVariantChange` 或 `demo.subscribe` 中重新渲染。
- **重播**默认重新加载页面（`restart: 'reload'`）；改为 `restart: 'setup'` 时由场景 `setup` 负责重置。
- **连续步骤**：`waitFor` 是对上一步结果的观察（如保存后出现的提示），默认与上一步连成一组，单步和暂停都不会在两者之间停下，避免短暂出现的提示在等待时消失。其他需要连续执行的步骤设 `chain: true`。
- 高亮目标被隐藏或移除（如弹窗关闭）时，高亮与压暗自动清除。
- 播放中用户点击页面会自动暂停，可直接手动操作。快捷键：空格播放 / 暂停，→ 单步，R 重播。
- 原生模态 `<dialog>` 打开时，浮层会自动挂进弹窗，保证高亮和工具栏可见。

## URL 参数与自检

| 参数 | 作用 |
| --- | --- |
| `?variant=<id>` | 打开指定方案 |
| `&scenario=<id>` | 选中指定场景 |
| `&autoplay=1` | 打开后自动播放 |
| `&speed=2` | 播放速度：0.5、1、1.5、2 |
| `&demo-ui=0` | 隐藏工具栏与需求面板，便于截取干净截图 |
| `&panel=1` / `&panel=0` | 展开 / 收起需求面板 |

播放状态同步在 `<html>` 上：`data-demo-variant`、`data-demo-scenario`、`data-demo-status`（`idle` / `playing` / `paused` / `done` / `error`）、`data-demo-step`、`data-demo-task`（当前步骤所属任务）。自动化检查可等待 `html[data-demo-status="done"]`。
