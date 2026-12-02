export interface DemoVariant {
  /** 稳定 ID，用于 URL 参数 ?variant= 与代码分支。 */
  id: string
  /** 侧栏方案切换中显示的方案名。 */
  name?: string
  /** 一句话设计思路，鼠标悬停在方案按钮上时显示。 */
  summary?: string
}

export type DemoAction =
  | 'click' | 'fill' | 'select' | 'hover' | 'focus' | 'press'
  | 'scroll' | 'navigate' | 'wait' | 'waitFor' | 'call' | 'caption'

export interface DemoContext {
  demo: DemoController
  variant: string | null
  scenario: DemoScenario | null
  step: DemoStep | null
  signal: AbortSignal
  /** 按当前播放速度缩放的等待。 */
  sleep(ms: number): Promise<void>
  $(selector: string): Element | null
  waitFor(selector: string, timeout?: number): Promise<Element>
}

export interface DemoStep {
  /** 面向评审者的步骤说明，使用产品语言。 */
  caption?: string
  /** 省略时：有 target 为 click，否则为 caption。 */
  action?: DemoAction
  /** CSS 选择器，建议使用 [data-demo="..."]。 */
  target?: string
  /** fill / select 的值。 */
  value?: string
  /** fill：false 时一次性填入，默认逐字输入。 */
  typing?: boolean
  typeDelay?: number
  append?: boolean
  /** press 的按键，例如 Enter、Escape。 */
  key?: string
  /** navigate 的目标：'#/path'、'/path' 或自定义函数。 */
  to?: string | ((ctx: DemoContext) => unknown)
  /** scroll 无 target 时滚动到的纵坐标。 */
  y?: number
  /** wait 的毫秒数。 */
  ms?: number
  /** call 动作执行的函数，可调用应用自身的状态或 Mock 切换。 */
  run?: (ctx: DemoContext) => unknown
  /** 仅在这些方案中执行该步骤。 */
  variants?: string[]
  /** 该步骤对应的需求清单任务编号，显示在步骤说明旁并高亮面板中的任务。 */
  task?: string
  /** 需求来源，例如「PRD 3.1」，与任务编号一起显示。 */
  req?: string
  /** 等待 target 出现的上限，默认 5000ms。 */
  timeout?: number
  /** 显示说明后、执行动作前的停顿，默认 350ms。 */
  before?: number
  /** 动作完成后的停留时间，默认按动作类型。 */
  duration?: number
  /** 与上一步连续执行，单步和暂停不会在两者之间停下。waitFor 默认为 true，可设 false 关闭。 */
  chain?: boolean
}

export interface DemoScenario {
  id: string
  name?: string
  /** 仅在这些方案中提供该场景，省略表示全部方案。 */
  variants?: string[]
  /** 该场景演示的需求清单任务编号；侧栏把场景列在这些任务下面。只关联一个任务时，各步骤默认标注该任务。 */
  tasks?: string[]
  /** 第一步之前执行，例如回到起始路由、重置 Mock 状态。 */
  setup?: (ctx: DemoContext) => unknown
  steps: DemoStep[]
  /** 播放结束后的总结说明。 */
  end?: string
}

export interface DemoPlanTask {
  id: string
  requirement?: string
  deliverable?: string
  dependency?: string
  acceptance?: string
  status?: string
  brief?: string
  [key: string]: unknown
}

/** 由 scripts/plan_to_demo.py 从 plan.md 的任务清单生成。 */
export interface DemoPlan {
  title?: string
  source?: string
  generated_at?: string
  tasks: DemoPlanTask[]
}

export interface DemoConfig {
  title?: string
  /** 需求清单；提供后侧栏按需求列出场景，没有关联需求的场景归入「其他场景」。 */
  plan?: DemoPlan
  /** 展开需求详情时显示的字段及标签，默认需求与现状、交付结果、验收场景、前置依赖。 */
  planFields?: Array<[string, string]>
  variants: DemoVariant[]
  scenarios?: DemoScenario[]
  /** reload（默认）：切换方案时带参数重新加载页面；live：不刷新，调用 onVariantChange。 */
  variantSwitch?: 'reload' | 'live'
  onVariantChange?: (id: string, demo: DemoController) => void
  /** reload（默认）：重播时重新加载页面，保证初始状态干净；setup：不刷新，依赖场景 setup 重置。 */
  restart?: 'reload' | 'setup'
  /** 自定义路由跳转，例如 to => router.push(to)。 */
  navigate?: (to: unknown, ctx: DemoContext) => unknown
  /** 打开页面时是否自动播放。默认 false：需点击播放键才播放；仅自检或录屏时开启。 */
  autoplay?: boolean
  autoplayDelay?: number
  /** 结束说明的停留时长，到时自动收起；0 表示一直显示。默认 3000ms。 */
  endDuration?: number
  /** false 时不显示侧栏；也可用 URL 参数 ?demo-ui=0 隐藏。 */
  toolbar?: boolean
  /** dock（默认）：停靠在页面一侧并让出宽度；float：可拖动的悬浮窗，不占页面宽度。用户在界面上切换后会记住选择；也可用 URL 参数 ?layout=float。 */
  layout?: 'dock' | 'float'
  /** 停靠时的位置，默认 left。 */
  dock?: 'left' | 'right'
  /** 侧栏展开宽度，默认 320，最小 240。用户在界面上拖动侧栏边缘调整后，以拖动的宽度为准。 */
  sidebarWidth?: number
  /** collapsed：默认收起为窄条；也可用 URL 参数 ?panel=1 / ?panel=0 控制。 */
  sidebar?: 'open' | 'collapsed'
  /** 默认 true：页面整体让出侧栏宽度，不被覆盖。false 时侧栏覆盖在页面上。 */
  pushContent?: boolean
  /** 让出宽度后页面至少保留的宽度，默认 1024；不足时展开的侧栏改为浮在页面上，开始播放时自动收起。 */
  minContentWidth?: number
  /** @deprecated 1.1 起改为侧栏，此项不再生效。 */
  planPanel?: 'open' | 'closed'
  /** @deprecated 1.1 起改为侧栏，此项不再生效，使用 dock。 */
  toolbarPosition?: 'bottom' | 'top'
  /** false 时关闭高亮时的背景压暗。 */
  spotlight?: boolean
  /** false 时关闭空格 / → / R 快捷键。 */
  keyboard?: boolean
}

export interface DemoController {
  readonly variant: string | null
  readonly scenario: DemoScenario | null
  readonly status: 'idle' | 'playing' | 'paused' | 'done' | 'error'
  readonly stepIndex: number
  readonly error: string
  readonly variants: DemoVariant[]
  play(): Promise<void>
  pause(): void
  step(): Promise<void>
  /** 回退一步：恢复到干净状态后快速重放到上一步，不播放动画。`restart: 'reload'` 时会重载页面再快进。 */
  stepBack(): void
  restart(options?: { autoplay?: boolean }): void
  setVariant(id: string): void
  setScenario(id: string): void
  /** 侧栏点击场景的行为：只选中场景，不播放；已选中时无操作。 */
  selectScenario(id: string): void
  /** 切换停靠侧栏 / 悬浮窗。 */
  setLayout(layout: 'dock' | 'float'): void
  readonly layout: 'dock' | 'float'
  /** 设置侧栏展开宽度（像素），会限制在可调范围内，并按形态记住。 */
  setSideWidth(width: number): void
  /** 当前侧栏展开宽度。 */
  readonly sideWidth: number
  /** 选中并立即播放指定场景（供自检或脚本调用；侧栏点击不会调用它）：当前场景未开始或已暂停时继续，否则从头播放。 */
  playScenario(id: string): void
  /** 播放关联到该任务的第一个场景。 */
  playTask(taskId: string): void
  readonly plan: DemoPlan | null
  subscribe(listener: (demo: DemoController) => void): () => void
  destroy(): void
}

export interface DemoKitGlobal {
  createDemo(config: DemoConfig): DemoController
  /** 同步读取当前方案（URL ?variant=、上次选择或第一个方案），在应用挂载前调用。 */
  getVariant(variants?: Array<string | DemoVariant>): string | null
  version: string
}

declare global {
  interface Window {
    DemoKit: DemoKitGlobal
  }
}
