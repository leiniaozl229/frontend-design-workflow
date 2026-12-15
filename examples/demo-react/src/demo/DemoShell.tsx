import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  CHAPTER_COUNT,
  FEATURES,
  FLOWS,
  PRD_CHAPTERS,
  PRD_TITLE,
  chapterScreens,
  featureOf,
  findScreenByLocation,
  orderedScreensForFlow,
  parseBrief,
  screenHref,
  type ScreenSpec,
} from './flows'
import { DemoShellContext, type CanvasEnterPlayHandler } from './shell-context'
import './demo-shell.css'

const COLLAPSED_KEY = 'fdw-demo-shell-collapsed'
const WIDTH_KEY = 'fdw-demo-shell-width'
const DEFAULT_SIDEBAR_WIDTH = 276
const MIN_SIDEBAR_WIDTH = 220
const MAX_SIDEBAR_WIDTH = 520
const MIN_STAGE_WIDTH = 360
const KEYBOARD_RESIZE_STEP = 16
const RAIL_INITIAL_HIDE_MS = 2200
const RAIL_LEAVE_HIDE_MS = 900
const RAIL_HOTZONE_X = 116
const RAIL_HOTZONE_Y = 56

function clampSidebarWidth(width: number): number {
  const viewportCap = typeof window !== 'undefined'
    ? Math.max(MIN_SIDEBAR_WIDTH, window.innerWidth - MIN_STAGE_WIDTH)
    : MAX_SIDEBAR_WIDTH
  const upper = Math.min(MAX_SIDEBAR_WIDTH, viewportCap)
  return Math.round(Math.min(Math.max(width, MIN_SIDEBAR_WIDTH), upper))
}

function readSidebarWidth(): number {
  try {
    const raw = Number(window.sessionStorage.getItem(WIDTH_KEY))
    if (Number.isFinite(raw) && raw > 0) return clampSidebarWidth(raw)
  } catch {}
  return DEFAULT_SIDEBAR_WIDTH
}

function readCollapsed() {
  try {
    return window.sessionStorage.getItem(COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

function SidebarIcon({ collapsed }: { collapsed?: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="2.5" width="12" height="11" rx="2" />
      <path d="M6 2.5v11" />
      {collapsed ? <path d="M9.5 6.2 11.3 8l-1.8 1.8" /> : <path d="M11.1 6.2 9.3 8l1.8 1.8" />}
    </svg>
  )
}

function InteractiveIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3.6 2.6 12.4 7.8l-3.8.9-1.7 3.7-3.3-9.8Z" />
      <path d="m9.4 9.4 2.8 2.8" />
    </svg>
  )
}

function CanvasIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.2" y="2.2" width="4.6" height="4.6" rx="1" />
      <rect x="9.2" y="2.2" width="4.6" height="4.6" rx="1" />
      <rect x="2.2" y="9.2" width="4.6" height="4.6" rx="1" />
      <rect x="9.2" y="9.2" width="4.6" height="4.6" rx="1" />
    </svg>
  )
}

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg className={className} width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m6 4 4 4-4 4" />
    </svg>
  )
}

export default function DemoShell({ children }: { children: ReactNode }) {
  const location = useLocation()
  const navigate = useNavigate()
  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search])

  const hidden = searchParams.get('demo-ui') === '0'
  const isCanvas = location.pathname === '/design-overview'

  const [collapsed, setCollapsed] = useState(readCollapsed)
  const [sidebarWidth, setSidebarWidth] = useState(readSidebarWidth)
  const [resizing, setResizing] = useState(false)
  const [railVisible, setRailVisible] = useState(true)
  const [rememberedFeatureId, setRememberedFeatureId] = useState(FEATURES[0]?.id ?? 'Feature 1')
  const [focusedScreenId, setFocusedScreenId] = useState<string | null>(null)
  const [focusTick, setFocusTick] = useState(0)
  const [zoomOutFromScreenId, setZoomOutFromScreenId] = useState<string | null>(null)
  const [briefOpen, setBriefOpen] = useState(false)

  const canvasEnterPlayRef = useRef<CanvasEnterPlayHandler | null>(null)
  const railHoveredRef = useRef(false)
  const railFocusedRef = useRef(false)
  const railVisibleRef = useRef(true)
  const railHideTimer = useRef<number | null>(null)

  const updateRailVisible = useCallback((visible: boolean) => {
    railVisibleRef.current = visible
    setRailVisible(visible)
  }, [])

  const clearRailTimer = useCallback(() => {
    if (railHideTimer.current !== null) {
      window.clearTimeout(railHideTimer.current)
      railHideTimer.current = null
    }
  }, [])

  const scheduleRailHide = useCallback((delay: number) => {
    clearRailTimer()
    railHideTimer.current = window.setTimeout(() => {
      railHideTimer.current = null
      if (!railHoveredRef.current && !railFocusedRef.current) updateRailVisible(false)
    }, delay)
  }, [clearRailTimer, updateRailVisible])

  useEffect(() => {
    if (!collapsed || hidden) {
      clearRailTimer()
      railHoveredRef.current = false
      railFocusedRef.current = false
      updateRailVisible(true)
      return
    }
    updateRailVisible(true)
    scheduleRailHide(RAIL_INITIAL_HIDE_MS)

    const onPointerMove = (event: PointerEvent) => {
      const inCorner = event.clientX <= RAIL_HOTZONE_X && event.clientY <= RAIL_HOTZONE_Y
      if (inCorner || railHoveredRef.current) {
        clearRailTimer()
        if (!railVisibleRef.current) updateRailVisible(true)
      } else if (railVisibleRef.current && railHideTimer.current === null && !railFocusedRef.current) {
        scheduleRailHide(RAIL_LEAVE_HIDE_MS)
      }
    }
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      clearRailTimer()
    }
  }, [collapsed, hidden, clearRailTimer, scheduleRailHide, updateRailVisible])

  const toggleCollapsed = useCallback(() => {
    setCollapsed(current => {
      const next = !current
      try {
        window.sessionStorage.setItem(COLLAPSED_KEY, next ? '1' : '0')
      } catch {}
      return next
    })
  }, [])

  const persistSidebarWidth = useCallback((nextWidth: number) => {
    const clamped = clampSidebarWidth(nextWidth)
    setSidebarWidth(clamped)
    try {
      window.sessionStorage.setItem(WIDTH_KEY, String(clamped))
    } catch {}
  }, [])

  useEffect(() => {
    const onWindowResize = () => setSidebarWidth(current => clampSidebarWidth(current))
    window.addEventListener('resize', onWindowResize, { passive: true })
    return () => window.removeEventListener('resize', onWindowResize)
  }, [])

  const startResize = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    const startX = event.clientX
    const startWidth = sidebarWidth
    setResizing(true)

    const onPointerMove = (moveEvent: PointerEvent) => {
      setSidebarWidth(clampSidebarWidth(startWidth + (moveEvent.clientX - startX)))
    }

    const finishResize = (upEvent: PointerEvent) => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', finishResize)
      window.removeEventListener('pointercancel', finishResize)
      setResizing(false)
      persistSidebarWidth(startWidth + (upEvent.clientX - startX))
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', finishResize)
    window.addEventListener('pointercancel', finishResize)
  }, [persistSidebarWidth, sidebarWidth])

  const onResizerKeyDown = useCallback((event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      persistSidebarWidth(sidebarWidth - KEYBOARD_RESIZE_STEP)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      persistSidebarWidth(sidebarWidth + KEYBOARD_RESIZE_STEP)
    } else if (event.key === 'Home') {
      event.preventDefault()
      persistSidebarWidth(DEFAULT_SIDEBAR_WIDTH)
    }
  }, [persistSidebarWidth, sidebarWidth])

  const locationMatch = useMemo(
    () => (isCanvas ? null : findScreenByLocation(location.pathname, location.search, rememberedFeatureId)),
    [isCanvas, location.pathname, location.search, rememberedFeatureId],
  )

  const activeFeatureId = isCanvas
    ? (featureOf(searchParams.get('feature') ?? '')?.id ?? rememberedFeatureId)
    : (locationMatch?.featureId ?? rememberedFeatureId)

  useEffect(() => {
    if (activeFeatureId !== rememberedFeatureId) setRememberedFeatureId(activeFeatureId)
  }, [activeFeatureId, rememberedFeatureId])

  useEffect(() => {
    setBriefOpen(false)
  }, [activeFeatureId])

  const activeFlow = useMemo(() => FLOWS.find(f => f.id === activeFeatureId) ?? FLOWS[0], [activeFeatureId])
  const playlist = useMemo(() => orderedScreensForFlow(activeFlow), [activeFlow])
  const activeScreen = isCanvas
    ? (playlist.find(s => s.id === focusedScreenId) ?? playlist[0] ?? null)
    : (locationMatch?.screen ?? playlist[0] ?? null)
  const offTrack = !isCanvas && (!locationMatch || !locationMatch.exact)
  const currentBrief = useMemo(() => parseBrief(featureOf(activeFeatureId)?.requirement ?? ''), [activeFeatureId])

  const goToPlayScreen = useCallback((featureId: string, screen: ScreenSpec) => {
    setRememberedFeatureId(featureId)
    setFocusedScreenId(screen.id)
    setZoomOutFromScreenId(null)
    navigate(screenHref(screen))
  }, [navigate])

  const requestPlayScreen = useCallback((featureId: string, screen: ScreenSpec) => {
    if (isCanvas && featureId === activeFeatureId && canvasEnterPlayRef.current) {
      canvasEnterPlayRef.current(featureId, screen)
      return
    }
    goToPlayScreen(featureId, screen)
  }, [isCanvas, activeFeatureId, goToPlayScreen])

  const openCanvas = useCallback((featureId: string, screenId?: string | null) => {
    setRememberedFeatureId(featureId)
    const flow = FLOWS.find(f => f.id === featureId) ?? FLOWS[0]
    const resolvedId = screenId ?? orderedScreensForFlow(flow)[0]?.id ?? null
    setFocusedScreenId(resolvedId)
    setZoomOutFromScreenId(resolvedId)
    navigate(`/design-overview?feature=${encodeURIComponent(featureId)}`)
  }, [navigate])

  const selectFeature = useCallback((featureId: string) => {
    setRememberedFeatureId(featureId)
    setZoomOutFromScreenId(null)
    const flow = FLOWS.find(f => f.id === featureId) ?? FLOWS[0]
    const first = orderedScreensForFlow(flow)[0]
    if (isCanvas) {
      setFocusedScreenId(first?.id ?? null)
      navigate(`/design-overview?feature=${encodeURIComponent(featureId)}`, { replace: true })
    } else if (first) {
      setFocusedScreenId(first.id)
      navigate(screenHref(first))
    }
  }, [isCanvas, navigate])

  const selectPage = useCallback((featureId: string, screen: ScreenSpec) => {
    setRememberedFeatureId(featureId)
    if (isCanvas) {
      if (focusedScreenId === screen.id) {
        requestPlayScreen(featureId, screen)
        return
      }
      setFocusedScreenId(screen.id)
      setFocusTick(t => t + 1)
    } else {
      setFocusedScreenId(screen.id)
      navigate(screenHref(screen))
    }
  }, [isCanvas, focusedScreenId, requestPlayScreen, navigate])

  const contextValue = useMemo(() => ({
    activeFeatureId,
    focusedScreenId,
    focusTick,
    zoomOutFromScreenId,
    clearZoomOut: () => setZoomOutFromScreenId(null),
    syncFocusedScreen: setFocusedScreenId,
    playScreen: goToPlayScreen,
    registerCanvasEnterPlay: (handler: CanvasEnterPlayHandler | null) => {
      canvasEnterPlayRef.current = handler
    },
  }), [activeFeatureId, focusedScreenId, focusTick, zoomOutFromScreenId, goToPlayScreen])

  if (hidden) {
    return <DemoShellContext.Provider value={contextValue}>{children}</DemoShellContext.Provider>
  }

  return (
    <DemoShellContext.Provider value={contextValue}>
      <div className={`demo-shell${resizing ? ' is-resizing' : ''}`}>
        {!collapsed && (
          <aside className="demo-shell-sidebar" aria-label="演示与需求清单" style={{ width: sidebarWidth }}>
            <div className="demo-shell-head">
              <div className="demo-shell-head-top">
                <span className="demo-shell-doc" title={PRD_TITLE}>{PRD_TITLE}</span>
                <button type="button" className="demo-shell-icon-btn" title="收起侧栏" aria-label="收起演示侧栏" onClick={toggleCollapsed}>
                  <SidebarIcon />
                </button>
              </div>
              <div className="demo-shell-modes" role="tablist" aria-label="演示形态">
                <button
                  type="button"
                  role="tab"
                  aria-selected={!isCanvas}
                  className={`demo-shell-mode-btn${!isCanvas ? ' is-active' : ''}`}
                  onClick={() => {
                    if (!isCanvas) return
                    const target = activeScreen ?? playlist[0]
                    if (target) requestPlayScreen(activeFeatureId, target)
                  }}
                >
                  <InteractiveIcon size={12} />
                  <span>交互</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={isCanvas}
                  className={`demo-shell-mode-btn${isCanvas ? ' is-active' : ''}`}
                  onClick={() => {
                    if (!isCanvas) openCanvas(activeFeatureId, activeScreen?.id ?? null)
                  }}
                >
                  <CanvasIcon size={12} />
                  <span>画布</span>
                </button>
              </div>
            </div>

            <div className="demo-nav-head">
              <span className="demo-nav-title">需求清单</span>
              <span className="demo-nav-count">{FEATURES.length} 个功能点 · {CHAPTER_COUNT} 个章节</span>
            </div>

            <ul className="demo-nav-list">
              {FEATURES.map(item => {
                const selected = item.id === activeFeatureId
                const chapters = PRD_CHAPTERS[item.id] ?? []
                return (
                  <li key={item.id} className={`demo-nav-card${selected ? ' is-active' : ''}`}>
                    <button
                      type="button"
                      className="demo-nav-item"
                      aria-expanded={selected}
                      onClick={() => selectFeature(item.id)}
                    >
                      <span className="demo-nav-chip">{item.no}</span>
                      <span className="demo-nav-copy">
                        <span className="demo-nav-name">{item.label} · {item.name}</span>
                        <span className="demo-nav-meta">
                          {item.priority && <span className="demo-nav-priority">{item.priority}</span>}
                          <span>{item.status}</span>
                        </span>
                      </span>
                      <ChevronIcon className="demo-nav-caret" />
                    </button>

                    {selected && !isCanvas && currentBrief.length > 0 && (
                      <div className="demo-brief-box">
                        <button
                          type="button"
                          className="demo-brief-toggle"
                          aria-expanded={briefOpen}
                          onClick={() => setBriefOpen(v => !v)}
                        >
                          <span>需求原文（{currentBrief.length} 条）</span>
                          <span>{briefOpen ? '收起' : '展开'}</span>
                        </button>
                        {briefOpen && (
                          <ul className="demo-brief-list">
                            {currentBrief.map((b, i) => (
                              <li key={i}>
                                {b.no} {b.title && <strong>{b.title}：</strong>}
                                {b.body}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}

                    {selected && chapters.length > 0 && (
                      <ul className="demo-chapters">
                        {chapters.map(chapter => {
                          const pages = chapterScreens(activeFlow, chapter)
                          return (
                            <li key={chapter.no}>
                              <div className="demo-chapter-head">
                                <span className="demo-chapter-no">{chapter.no}</span>
                                <span>{chapter.title}</span>
                                <span className="demo-chapter-count">{pages.length}</span>
                              </div>
                              <ul className="demo-pages">
                                {pages.map(screen => {
                                  const isCurrent = isCanvas
                                    ? (focusedScreenId ?? playlist[0]?.id) === screen.id
                                    : activeScreen?.id === screen.id && !offTrack
                                  return (
                                    <li key={screen.id} className="demo-page-row">
                                      <button
                                        type="button"
                                        className={`demo-page-btn${isCurrent ? ' is-active' : ''}`}
                                        title={isCanvas && isCurrent ? '再次点击进入交互' : screen.note}
                                        onClick={() => selectPage(item.id, screen)}
                                      >
                                        <span className="demo-page-dot" />
                                        <span className="demo-page-btn-label">{screen.title}</span>
                                      </button>
                                      {isCanvas && (
                                        <button
                                          type="button"
                                          className="demo-page-play"
                                          title="进入交互"
                                          aria-label={`进入 ${screen.title} 交互`}
                                          onClick={() => requestPlayScreen(item.id, screen)}
                                        >
                                          <InteractiveIcon size={11} />
                                        </button>
                                      )}
                                    </li>
                                  )
                                })}
                              </ul>
                            </li>
                          )
                        })}
                      </ul>
                    )}
                  </li>
                )
              })}
            </ul>
            <div
              className={`demo-shell-resizer${resizing ? ' is-active' : ''}`}
              role="separator"
              aria-orientation="vertical"
              aria-label="拖拽调整侧栏宽度（双击恢复默认）"
              aria-valuemin={MIN_SIDEBAR_WIDTH}
              aria-valuemax={MAX_SIDEBAR_WIDTH}
              aria-valuenow={sidebarWidth}
              tabIndex={0}
              title="拖拽调整宽度，双击恢复默认"
              onPointerDown={startResize}
              onDoubleClick={() => persistSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
              onKeyDown={onResizerKeyDown}
            />
          </aside>
        )}

        <div className={`demo-shell-stage${isCanvas ? ' is-canvas' : ''}`}>{children}</div>

        {collapsed && (
          <div
            className={`demo-shell-rail${railVisible ? '' : ' is-hidden'}`}
            role="toolbar"
            aria-label="演示快捷栏"
            aria-hidden={!railVisible}
            onPointerEnter={() => {
              railHoveredRef.current = true
              clearRailTimer()
              updateRailVisible(true)
            }}
            onPointerLeave={() => {
              railHoveredRef.current = false
              if (!railFocusedRef.current) scheduleRailHide(RAIL_LEAVE_HIDE_MS)
            }}
            onFocus={() => {
              railFocusedRef.current = true
              clearRailTimer()
              updateRailVisible(true)
            }}
            onBlur={e => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                railFocusedRef.current = false
                if (!railHoveredRef.current) scheduleRailHide(RAIL_LEAVE_HIDE_MS)
              }
            }}
          >
            <button
              type="button"
              className="demo-shell-icon-btn"
              title="展开侧栏"
              aria-label="展开演示侧栏"
              tabIndex={railVisible ? 0 : -1}
              onClick={toggleCollapsed}
            >
              <SidebarIcon collapsed />
            </button>
            <span className="demo-shell-rail-sep" />
            <button
              type="button"
              className="demo-shell-icon-btn"
              title={isCanvas ? '切到交互' : '切到画布'}
              aria-label={isCanvas ? '切换到交互模式' : '切换到画布模式'}
              tabIndex={railVisible ? 0 : -1}
              onClick={() => {
                if (isCanvas) {
                  const target = activeScreen ?? playlist[0]
                  if (target) requestPlayScreen(activeFeatureId, target)
                } else {
                  openCanvas(activeFeatureId, activeScreen?.id ?? null)
                }
              }}
            >
              {isCanvas ? <InteractiveIcon size={13} /> : <CanvasIcon size={13} />}
            </button>
          </div>
        )}
      </div>
    </DemoShellContext.Provider>
  )
}
