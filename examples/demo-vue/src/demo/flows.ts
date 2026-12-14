/** 演示与画布共用的单一声明式数据源（纯元数据，不引入页面组件以保持代码分割）。 */
import plan from './plan.json'

export type Side = 'left' | 'right' | 'top' | 'bottom'

export interface ScreenSpec {
  id: string
  item: string
  title: string
  variant?: string
  note: string
  path: string
  /** 播放态直达路由（可带 query 表达特殊状态）；省略时默认使用 path。 */
  href?: string
  match?: string
  col: number
  row: number
}

export interface EdgeSpec {
  from: string
  to: string
  fromSide: Side
  toSide: Side
  label?: string
  dashed?: boolean
}

export interface FlowSpec {
  id: string
  screens: ScreenSpec[]
  edges: EdgeSpec[]
}

export interface ChapterSpec {
  no: string
  title: string
  items: string[]
}

export const PRD_TITLE = plan.title

export const PRD_FEATURE_NO: Record<string, string> = {
  'Feature 1': '1.1',
  'Feature 2': '1.2',
}

export const PRD_CHAPTERS: Record<string, ChapterSpec[]> = {
  'Feature 1': [
    { no: '1.1.1', title: '服务列表与新建', items: ['1.1'] },
    { no: '1.1.2', title: '草稿配置与异常保护', items: ['1.2'] },
  ],
  'Feature 2': [
    { no: '1.2.1', title: '渠道接入绑定', items: ['2.1'] },
  ],
}

export const FEATURES = plan.tasks.map((task, index) => ({
  id: task.id,
  no: PRD_FEATURE_NO[task.id] ?? String(index + 1),
  label: `Feature-${index + 1}`,
  name: task.title.replace(/（P\d）/g, '').trim(),
  priority: task.title.match(/（(P\d)）/)?.[1] ?? '',
  status: task.status,
  requirement: task.requirement,
}))

export const CHAPTER_COUNT = FEATURES.reduce((sum, item) => sum + (PRD_CHAPTERS[item.id]?.length ?? 0), 0)

export const FLOWS: FlowSpec[] = [
  {
    id: 'Feature 1',
    screens: [
      {
        id: 'list',
        item: '1.1',
        title: '服务列表',
        note: '支持名称搜索、状态筛选与快速新建；点击任意行进入配置页。',
        path: '/services',
        col: 0,
        row: 0,
      },
      {
        id: 'draft',
        item: '1.2',
        title: '详情 · 未发布草稿',
        variant: '状态：草稿',
        note: '改动自动保存草稿，可直接点右上角「发布到线上」观察状态切换。',
        path: '/services/svc-alpha',
        match: '/services',
        col: 1,
        row: 0,
      },
      {
        id: 'save-error',
        item: '1.2',
        title: '详情 · 自动保存失败',
        variant: '状态：保存失败',
        note: '通过 URL query 直达异常态：保留本次输入，顶部提示原因并提供重试。',
        path: '/services/svc-alpha',
        href: '/services/svc-alpha?previewSaveState=error',
        match: '/services',
        col: 1,
        row: 1,
      },
    ],
    edges: [
      { from: 'list', to: 'draft', fromSide: 'right', toSide: 'left', label: '新建 / 编辑' },
      { from: 'draft', to: 'save-error', fromSide: 'bottom', toSide: 'top', label: '保存异常', dashed: true },
    ],
  },
  {
    id: 'Feature 2',
    screens: [
      {
        id: 'channels',
        item: '2.1',
        title: '渠道账号绑定',
        note: '新建或改绑仅可选「已发布」服务；未发布服务自动置灰并注明原因。',
        path: '/channels',
        col: 0,
        row: 0,
      },
    ],
    edges: [],
  },
]

export const screenHref = (screen: Pick<ScreenSpec, 'path' | 'href'>) => screen.href ?? screen.path
export const featureOf = (id: string) => FEATURES.find(item => item.id === id)
export const featureLabel = (id: string) => {
  const f = featureOf(id)
  return f ? `${f.no} ${f.label} · ${f.name}` : id
}
export const chapterOfItem = (featureId: string, item?: string) =>
  PRD_CHAPTERS[featureId]?.find(ch => !!item && ch.items.includes(item))

export function chapterScreens(flow: FlowSpec, chapter: ChapterSpec): ScreenSpec[] {
  return flow.screens.filter(screen => chapter.items.includes(screen.item))
}

export function orderedScreensForFlow(flow: FlowSpec): ScreenSpec[] {
  const seen = new Set<string>()
  const result: ScreenSpec[] = []
  for (const chapter of PRD_CHAPTERS[flow.id] ?? []) {
    for (const screen of chapterScreens(flow, chapter)) {
      if (!seen.has(screen.id)) {
        seen.add(screen.id)
        result.push(screen)
      }
    }
  }
  for (const screen of flow.screens) {
    if (!seen.has(screen.id)) result.push(screen)
  }
  return result
}

export function parseBrief(requirement: string) {
  return requirement
    .split(/(?=[①②③④⑤⑥⑦⑧⑨⑩])/u)
    .map(part => part.trim())
    .filter(Boolean)
    .map(part => {
      const m = part.match(/^([①②③④⑤⑥⑦⑧⑨⑩])\s*([^：:]+)[：:]\s*([\s\S]*)$/)
      return m ? { no: m[1], title: m[2].trim(), body: m[3].trim() } : { no: '', title: '', body: part }
    })
}

function splitHref(href: string) {
  const idx = href.indexOf('?')
  return idx === -1
    ? { pathname: href, query: new URLSearchParams() }
    : { pathname: href.slice(0, idx), query: new URLSearchParams(href.slice(idx + 1)) }
}

function queryMatches(expected: URLSearchParams, actual: URLSearchParams) {
  for (const [k, v] of expected.entries()) {
    if (actual.get(k) !== v) return false
  }
  return true
}

export function findScreenByLocation(pathname: string, search: string, preferredFeatureId?: string) {
  const sp = new URLSearchParams(search)
  const prioritized = preferredFeatureId
    ? [...FLOWS.filter(f => f.id === preferredFeatureId), ...FLOWS.filter(f => f.id !== preferredFeatureId)]
    : FLOWS

  for (const flow of prioritized) {
    const screens = orderedScreensForFlow(flow)
    for (const s of screens) {
      if (!s.href?.includes('?')) continue
      const parsed = splitHref(s.href)
      if (parsed.pathname === pathname && queryMatches(parsed.query, sp)) {
        return { featureId: flow.id, screen: s, exact: true }
      }
    }
    const plain = screens.find(s => s.path === pathname && !s.href?.includes('?'))
    if (plain) return { featureId: flow.id, screen: plain, exact: true }
    const fallback = screens.find(s => s.path === pathname)
    if (fallback) return { featureId: flow.id, screen: fallback, exact: true }
  }
  for (const flow of prioritized) {
    const byPrefix = orderedScreensForFlow(flow).find(
      s => s.match && (pathname === s.match || pathname.startsWith(`${s.match}/`)),
    )
    if (byPrefix) return { featureId: flow.id, screen: byPrefix, exact: false }
  }
  return null
}
