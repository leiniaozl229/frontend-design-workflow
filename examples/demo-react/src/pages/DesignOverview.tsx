import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  FLOWS,
  PRD_CHAPTERS,
  chapterOfItem,
  featureLabel,
  featureOf,
  parseBrief,
  screenHref,
  type EdgeSpec,
  type FlowSpec,
  type ScreenSpec,
  type Side,
} from '../demo/flows'
import { useDemoShell } from '../demo/shell-context'
import { ChannelsPage, ServiceDetailPage, ServicesListPage } from './SamplePages'

const RENDERERS: Record<string, () => JSX.Element> = {
  list: () => <ServicesListPage previewMode />,
  draft: () => <ServiceDetailPage serviceId="svc-alpha" previewStatus="draft" />,
  'save-error': () => <ServiceDetailPage serviceId="svc-alpha" previewStatus="draft" previewSaveState="error" />,
  channels: () => <ChannelsPage previewMode />,
}

const BOARD_W = 1280
const BOARD_SCALE = 0.45
const BOARD_PX_W = BOARD_W * BOARD_SCALE
const HEADER_H = 36
const FOOTER_H = 72
const DEFAULT_BOARD_H = 620
const COL_GAP = 104
const ROW_GAP = 64
const GROUP_PAD = 40

const MIN_SCALE = 0.2
const MAX_SCALE = 3
const STEP_BACK_WIDTH_RATIO = 0.62
const STEP_BACK_MIN_SCALE = 0.72
const STEP_BACK_MAX_SCALE = 1.15
const FOCUS_TOP = 28
const CAMERA_MS = 280
const ENTER_PLAY_MS = 260

interface ViewState {
  s: number
  x: number
  y: number
}

interface NodeBox {
  x: number
  y: number
  w: number
  h: number
  boardH: number
}

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max)
const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

function buildLayout(flow: FlowSpec, heights: Record<string, number>) {
  const cols = Math.max(...flow.screens.map(s => s.col)) + 1
  const nodes = new Map<string, NodeBox>()
  const colCursor = new Array<number>(cols).fill(GROUP_PAD)
  let bottom = GROUP_PAD

  for (const screen of [...flow.screens].sort((a, b) => a.row - b.row || a.col - b.col)) {
    const boardH = Math.max(heights[screen.id] ?? DEFAULT_BOARD_H, 480) * BOARD_SCALE
    const y = colCursor[screen.col] ?? GROUP_PAD
    const h = HEADER_H + boardH + FOOTER_H
    nodes.set(screen.id, { x: GROUP_PAD + screen.col * (BOARD_PX_W + COL_GAP), y, w: BOARD_PX_W, h, boardH })
    colCursor[screen.col] = y + h + ROW_GAP
    bottom = Math.max(bottom, y + h)
  }

  return {
    nodes,
    width: cols * BOARD_PX_W + (cols - 1) * COL_GAP + GROUP_PAD * 2,
    height: bottom + GROUP_PAD,
  }
}

const NORMALS: Record<Side, { x: number; y: number }> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
}

function edgePath(layout: ReturnType<typeof buildLayout>, edge: EdgeSpec) {
  const from = layout.nodes.get(edge.from)
  const to = layout.nodes.get(edge.to)
  if (!from || !to) return { d: '', label: { x: 0, y: 0 } }
  const anchor = (n: NodeBox, side: Side) => {
    const cx = n.x + n.w / 2
    const cy = n.y + HEADER_H + n.boardH / 2
    if (side === 'left') return { x: n.x - 2, y: cy }
    if (side === 'right') return { x: n.x + n.w + 2, y: cy }
    if (side === 'top') return { x: cx, y: n.y - 2 }
    return { x: cx, y: n.y + n.h + 2 }
  }
  const p1 = anchor(from, edge.fromSide)
  const p2 = anchor(to, edge.toSide)
  const n1 = NORMALS[edge.fromSide]
  const n2 = NORMALS[edge.toSide]
  const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y)
  const k = Math.max(24, Math.min(100, dist * 0.38))
  const c1 = { x: p1.x + n1.x * k, y: p1.y + n1.y * k }
  const c2 = { x: p2.x + n2.x * k, y: p2.y + n2.y * k }
  return {
    d: `M ${p1.x} ${p1.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`,
    label: { x: (p1.x + 3 * c1.x + 3 * c2.x + p2.x) / 8, y: (p1.y + 3 * c1.y + 3 * c2.y + p2.y) / 8 },
  }
}

const BoardContent = memo(function BoardContent({
  screen,
  onMeasure,
}: {
  screen: ScreenSpec
  onMeasure: (id: string, height: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let raf = 0
    const report = () => onMeasure(screen.id, el.scrollHeight)
    report()
    const obs = new ResizeObserver(() => {
      if (raf) window.cancelAnimationFrame(raf)
      raf = window.requestAnimationFrame(() => {
        raf = 0
        report()
      })
    })
    obs.observe(el)
    return () => {
      if (raf) window.cancelAnimationFrame(raf)
      obs.disconnect()
    }
  }, [screen.id, onMeasure])

  return (
    <div ref={ref} className="canvas-board-inner" style={{ width: BOARD_W, transform: `scale(${BOARD_SCALE})` }}>
      {RENDERERS[screen.id]?.() ?? null}
    </div>
  )
})

export default function DesignOverview() {
  const navigate = useNavigate()
  const shell = useDemoShell()
  const [params] = useSearchParams()
  const stageRef = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const world = useRef<HTMLDivElement>(null)
  const zoomLabel = useRef<HTMLSpanElement>(null)

  const [heights, setHeights] = useState<Record<string, number>>({})
  const [enteringId, setEnteringId] = useState<string | null>(null)
  const [panning, setPanning] = useState(false)
  const [briefExpanded, setBriefExpanded] = useState(false)

  const active = featureOf(params.get('feature') ?? '')?.id ?? shell?.activeFeatureId ?? FLOWS[0].id
  const flow = useMemo(() => FLOWS.find(f => f.id === active) ?? FLOWS[0], [active])
  const layout = useMemo(() => buildLayout(flow, heights), [flow, heights])
  const brief = useMemo(() => parseBrief(featureOf(flow.id)?.requirement ?? ''), [flow.id])
  const briefFullText = useMemo(
    () => brief.map(item => `${item.no}${item.title ? `${item.title}：` : ''}${item.body}`).join(' '),
    [brief],
  )
  const focusedId = shell?.focusedScreenId ?? flow.screens[0]?.id ?? null

  const view = useRef<ViewState>({ s: 1, x: 0, y: 0 })
  const cameraMode = useRef<'stepBack' | 'fit' | 'manual'>('stepBack')
  const anchorId = useRef<string | null>(null)
  const zoomingOut = useRef(false)
  const dragMoved = useRef(false)
  const animTimer = useRef<number | null>(null)
  const enterTimer = useRef<number | null>(null)

  const stopAnim = useCallback(() => {
    if (animTimer.current !== null) {
      window.clearTimeout(animTimer.current)
      animTimer.current = null
    }
    world.current?.classList.remove('is-animating')
  }, [])

  const applyView = useCallback((animate = false) => {
    const el = world.current
    if (!el) return
    if (animate && !prefersReducedMotion()) {
      el.classList.add('is-animating')
      if (animTimer.current !== null) window.clearTimeout(animTimer.current)
      animTimer.current = window.setTimeout(() => {
        el.classList.remove('is-animating')
        animTimer.current = null
      }, CAMERA_MS + 40)
    } else {
      stopAnim()
    }
    const { s, x, y } = view.current
    el.style.transform = `translate(${x}px, ${y}px) scale(${s})`
    if (zoomLabel.current) zoomLabel.current.textContent = `${Math.round(s * 100)}%`
  }, [stopAnim])

  const measure = useCallback((id: string, h: number) => {
    if (h < 1) return
    setHeights(cur => (Math.abs((cur[id] ?? 0) - h) <= 1 ? cur : { ...cur, [id]: h }))
  }, [])

  const fullStageViewOf = useCallback((id: string, coverToolbar = true): ViewState | null => {
    const node = layout.nodes.get(id)
    const vp = viewport.current
    const stage = stageRef.current
    if (!node || !vp || !stage) return null
    const vpRect = vp.getBoundingClientRect()
    const stageRect = stage.getBoundingClientRect()
    if (vpRect.width < 1 || stageRect.width < 1) return null
    const s = stageRect.width / node.w
    const topOffset = coverToolbar ? stageRect.top - vpRect.top : 0
    return { s, x: -node.x * s, y: topOffset - (node.y + HEADER_H) * s }
  }, [layout])

  const stepBackTo = useCallback((id?: string | null, animate = false) => {
    const targetId = (id && layout.nodes.has(id) ? id : null) ?? flow.screens[0]?.id ?? null
    const node = targetId ? layout.nodes.get(targetId) : null
    const vp = viewport.current
    if (!targetId || !node || !vp) return
    const { width, height } = vp.getBoundingClientRect()
    if (width < 1 || height < 1) return
    const s = clamp((width * STEP_BACK_WIDTH_RATIO) / node.w, STEP_BACK_MIN_SCALE, STEP_BACK_MAX_SCALE)
    const topMargin = node.h * s < height - FOCUS_TOP * 2
      ? Math.max(FOCUS_TOP, (height - node.h * s) * 0.42)
      : FOCUS_TOP
    anchorId.current = targetId
    cameraMode.current = 'stepBack'
    view.current = { s, x: (width - node.w * s) / 2 - node.x * s, y: topMargin - node.y * s }
    applyView(animate)
  }, [layout, flow.screens, applyView])

  const fit = useCallback((animate = false) => {
    const vp = viewport.current
    if (!vp) return
    const { width, height } = vp.getBoundingClientRect()
    if (width < 1 || height < 1) return
    const s = clamp(Math.min((width - 72) / layout.width, (height - 72) / layout.height), MIN_SCALE, 1)
    cameraMode.current = 'fit'
    view.current = { s, x: (width - layout.width * s) / 2, y: (height - layout.height * s) / 2 }
    applyView(animate)
  }, [layout, applyView])

  const stepBackRef = useRef(stepBackTo)
  stepBackRef.current = stepBackTo
  const fitRef = useRef(fit)
  fitRef.current = fit
  const fullStageRef = useRef(fullStageViewOf)
  fullStageRef.current = fullStageViewOf
  const applyViewRef = useRef(applyView)
  applyViewRef.current = applyView
  const clearZoomOutRef = useRef(shell?.clearZoomOut)
  clearZoomOutRef.current = shell?.clearZoomOut

  const zoomOutId = shell?.zoomOutFromScreenId ?? null
  useLayoutEffect(() => {
    if (!zoomOutId || prefersReducedMotion()) return
    const start = fullStageRef.current(zoomOutId, false)
    if (!start) {
      clearZoomOutRef.current?.()
      return
    }
    anchorId.current = zoomOutId
    cameraMode.current = 'stepBack'
    zoomingOut.current = true
    view.current = start
    applyViewRef.current(false)

    let raf2 = 0
    let doneTimer = 0
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        zoomingOut.current = false
        stepBackRef.current(zoomOutId, true)
        doneTimer = window.setTimeout(() => clearZoomOutRef.current?.(), CAMERA_MS)
      })
    })
    return () => {
      window.cancelAnimationFrame(raf1)
      window.cancelAnimationFrame(raf2)
      if (doneTimer) window.clearTimeout(doneTimer)
      zoomingOut.current = false
    }
  }, [zoomOutId])

  const latestFocused = useRef(shell?.focusedScreenId ?? null)
  latestFocused.current = shell?.focusedScreenId ?? null
  useEffect(() => {
    setBriefExpanded(false)
    cameraMode.current = 'stepBack'
    anchorId.current = latestFocused.current ?? flow.screens[0]?.id ?? null
  }, [flow.id, flow.screens])

  useLayoutEffect(() => {
    if (zoomingOut.current || enteringId) return
    if (cameraMode.current === 'fit') fit(false)
    else if (cameraMode.current === 'stepBack') stepBackTo(anchorId.current, false)
  }, [fit, stepBackTo, enteringId])

  // 监听视口尺寸变化（如收起/展开侧栏或窗口缩放），保持自动居中
  useEffect(() => {
    const el = viewport.current
    if (!el) return
    let raf = 0
    const obs = new ResizeObserver(() => {
      if (raf) window.cancelAnimationFrame(raf)
      raf = window.requestAnimationFrame(() => {
        raf = 0
        if (zoomingOut.current || enterTimer.current !== null) return
        if (cameraMode.current === 'fit') fitRef.current(false)
        else if (cameraMode.current === 'stepBack') stepBackRef.current(anchorId.current, false)
      })
    })
    obs.observe(el)
    return () => {
      if (raf) window.cancelAnimationFrame(raf)
      obs.disconnect()
    }
  }, [])

  useEffect(() => () => {
    if (animTimer.current !== null) window.clearTimeout(animTimer.current)
    if (enterTimer.current !== null) window.clearTimeout(enterTimer.current)
  }, [])

  const openInPlay = useCallback((targetFeatureId: string, screen: ScreenSpec) => {
    if (enterTimer.current !== null) return
    const finish = () => (shell ? shell.playScreen(targetFeatureId, screen) : navigate(screenHref(screen)))
    const target = fullStageViewOf(screen.id, true)
    if (!target || prefersReducedMotion()) {
      finish()
      return
    }
    cameraMode.current = 'manual'
    setEnteringId(screen.id)
    view.current = target
    applyView(true)
    enterTimer.current = window.setTimeout(() => {
      enterTimer.current = null
      finish()
    }, ENTER_PLAY_MS)
  }, [shell, navigate, fullStageViewOf, applyView])

  const registerEnter = shell?.registerCanvasEnterPlay
  useEffect(() => {
    if (!registerEnter) return
    registerEnter(openInPlay)
    return () => registerEnter(null)
  }, [registerEnter, openInPlay])

  const lastTick = useRef(shell?.focusTick ?? 0)
  useEffect(() => {
    const tick = shell?.focusTick ?? 0
    if (tick === lastTick.current) return
    lastTick.current = tick
    if (shell?.focusedScreenId) stepBackTo(shell.focusedScreenId, true)
  }, [shell?.focusTick, shell?.focusedScreenId, stepBackTo])

  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      cameraMode.current = 'manual'
      stopAnim()
      const rect = el.getBoundingClientRect()
      const px = event.clientX - rect.left
      const py = event.clientY - rect.top
      const { s, x, y } = view.current
      const next = clamp(s * Math.exp(-event.deltaY * 0.0015), MIN_SCALE, MAX_SCALE)
      const ratio = next / s
      view.current = { s: next, x: px - (px - x) * ratio, y: py - (py - y) * ratio }
      applyView(false)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [applyView, stopAnim])

  const zoomBy = (factor: number) => {
    const el = viewport.current
    if (!el) return
    cameraMode.current = 'manual'
    const { width, height } = el.getBoundingClientRect()
    const { s, x, y } = view.current
    const next = clamp(s * factor, MIN_SCALE, MAX_SCALE)
    const ratio = next / s
    view.current = { s: next, x: width / 2 - (width / 2 - x) * ratio, y: height / 2 - (height / 2 - y) * ratio }
    applyView(true)
  }

  return (
    <div className={`canvas-page${enteringId ? ' is-entering' : ''}`}>
      <div ref={stageRef} className="canvas-stage">
        <header className="canvas-toolbar">
          <div className="canvas-toolbar-row">
            <span>{featureLabel(flow.id)}</span>
            {(PRD_CHAPTERS[flow.id] ?? []).map(ch => (
              <span key={ch.no} className="canvas-ref">PRD {ch.no}</span>
            ))}
            <span className="canvas-toolbar-meta">{flow.screens.length} 个页面</span>
          </div>
          {briefFullText && (
            <div className="canvas-brief-row">
              <p className={`canvas-brief-line${briefExpanded ? '' : ' is-clamped'}`}>{briefFullText}</p>
              {briefFullText.length > 68 && (
                <button
                  type="button"
                  className="canvas-brief-expand"
                  onClick={() => setBriefExpanded(v => !v)}
                >
                  {briefExpanded ? '收起' : '展开'}
                </button>
              )}
            </div>
          )}
        </header>

        <div
          ref={viewport}
          className={`canvas-viewport${panning ? ' is-dragging' : ''}`}
          onPointerDown={event => {
            if (event.button !== 0 || (event.target as HTMLElement).closest('button, a')) return
            dragMoved.current = false
            const vpEl = event.currentTarget
            const pointerId = event.pointerId
            const start = { x: event.clientX, y: event.clientY, vx: view.current.x, vy: view.current.y }
            let captured = false
            const onMove = (m: PointerEvent) => {
              const dx = m.clientX - start.x
              const dy = m.clientY - start.y
              if (!dragMoved.current) {
                if (Math.hypot(dx, dy) < 5) return
                dragMoved.current = true
                cameraMode.current = 'manual'
                stopAnim()
                setPanning(true)
                try {
                  vpEl.setPointerCapture(pointerId)
                  captured = true
                } catch {}
              }
              view.current = { ...view.current, x: start.vx + dx, y: start.vy + dy }
              applyView(false)
            }
            const detach = () => {
              window.removeEventListener('pointermove', onMove)
              window.removeEventListener('pointerup', detach)
              window.removeEventListener('pointercancel', detach)
              if (captured) {
                try {
                  vpEl.releasePointerCapture(pointerId)
                } catch {}
              }
              setPanning(false)
            }
            window.addEventListener('pointermove', onMove)
            window.addEventListener('pointerup', detach)
            window.addEventListener('pointercancel', detach)
          }}
          onDoubleClick={event => {
            if ((event.target as HTMLElement).closest('button, .canvas-node')) return
            fit(true)
          }}
        >
          <div
            ref={world}
            className="canvas-world"
            style={{ width: layout.width, height: layout.height }}
          >
            <svg className="canvas-edges" width={layout.width} height={layout.height} aria-hidden="true">
              <defs>
                <marker id="fdw-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="#94a3b8" />
                </marker>
              </defs>
              {flow.edges.map(edge => (
                <path
                  key={`${edge.from}-${edge.to}`}
                  className={`canvas-edge${edge.dashed ? ' is-dashed' : ''}`}
                  d={edgePath(layout, edge).d}
                  markerEnd="url(#fdw-arrow)"
                />
              ))}
            </svg>

            {flow.edges.filter(e => e.label).map(edge => {
              const { label } = edgePath(layout, edge)
              return (
                <span key={`${edge.from}-${edge.to}-lbl`} className="canvas-edge-label" style={{ left: label.x, top: label.y }}>
                  {edge.label}
                </span>
              )
            })}

            {flow.screens.map(screen => {
              const node = layout.nodes.get(screen.id)
              if (!node) return null
              const isFocused = focusedId === screen.id
              const isErrorVariant = screen.variant?.includes('失败') || screen.variant?.includes('异常')
              return (
                <article
                  key={screen.id}
                  className={`canvas-node${isFocused ? ' is-focused' : ''}${enteringId === screen.id ? ' is-entering-target' : ''}`}
                  style={{ left: node.x, top: node.y, width: node.w, height: node.h }}
                  onClick={event => {
                    if (dragMoved.current || (event.target as HTMLElement).closest('button, a')) return
                    anchorId.current = screen.id
                    shell?.syncFocusedScreen(screen.id)
                  }}
                  onDoubleClick={event => {
                    if ((event.target as HTMLElement).closest('button, a')) return
                    event.stopPropagation()
                    openInPlay(flow.id, screen)
                  }}
                >
                  <header className="canvas-node-head">
                    <span className="canvas-node-item">{chapterOfItem(flow.id, screen.item)?.no ?? screen.item}</span>
                    <span className="canvas-node-title">{screen.title}</span>
                    {screen.variant && (
                      <span className={`canvas-node-variant${isErrorVariant ? ' is-error' : ''}`}>
                        {screen.variant}
                      </span>
                    )}
                    <button type="button" className="canvas-enter-btn" onClick={() => openInPlay(flow.id, screen)}>
                      <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M3.6 2.6 12.4 7.8l-3.8.9-1.7 3.7-3.3-9.8Z" />
                        <path d="m9.4 9.4 2.8 2.8" />
                      </svg>
                      <span>进入交互</span>
                    </button>
                  </header>
                  <div className="canvas-board" style={{ width: BOARD_PX_W, height: node.boardH }}>
                    <BoardContent screen={screen} onMeasure={measure} />
                  </div>
                  <footer className="canvas-node-foot">
                    <p>{screen.note}</p>
                    <code>{screenHref(screen)}</code>
                  </footer>
                </article>
              )
            })}
          </div>
        </div>

        <div className="canvas-controls" role="toolbar" aria-label="画布缩放控制">
          <button type="button" title="缩小" aria-label="缩小画布" onClick={() => zoomBy(0.82)}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <path d="M3.5 8h9" />
            </svg>
          </button>
          <button
            type="button"
            className="canvas-zoom"
            title="回到当前画板视角"
            aria-label="重置为当前画板视角"
            onClick={() => stepBackTo(focusedId, true)}
          >
            <span ref={zoomLabel}>100%</span>
          </button>
          <button type="button" title="放大" aria-label="放大画布" onClick={() => zoomBy(1.22)}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
              <path d="M8 3.5v9M3.5 8h9" />
            </svg>
          </button>
          <span className="canvas-controls-sep" />
          <button type="button" title="铺满全部画板" aria-label="铺满全部画板" onClick={() => fit(true)}>
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2.5 6V3.5a1 1 0 0 1 1-1H6M10 2.5h2.5a1 1 0 0 1 1 1V6M13.5 10v2.5a1 1 0 0 1-1 1H10M6 13.5H3.5a1 1 0 0 1-1-1V10" />
            </svg>
          </button>
        </div>
        <p className="canvas-hint">滚轮缩放 · 拖拽平移 · 双击画板进入交互 · 双击空白铺满</p>
      </div>
    </div>
  )
}
