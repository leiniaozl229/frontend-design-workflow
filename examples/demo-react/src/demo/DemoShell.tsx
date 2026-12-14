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
const RAIL_INITIAL_HIDE_MS = 2200
const RAIL_LEAVE_HIDE_MS = 900
const RAIL_HOTZONE_X = 116
const RAIL_HOTZONE_Y = 56

function readCollapsed() {
  try {
    return window.sessionStorage.getItem(COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

export default function DemoShell({ children }: { children: ReactNode }) {
  const location = useLocation()
  const navigate = useNavigate()
  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search])

  const hidden = searchParams.get('demo-ui') === '0'
  const isCanvas = location.pathname === '/design-overview'

  const [collapsed, setCollapsed] = useState(readCollapsed)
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
    setFocusedScreenId(screenId ?? null)
    setZoomOutFromScreenId(screenId ?? null)
    navigate(`/design-overview?feature=${encodeURIComponent(featureId)}`)
  }, [navigate])

  const selectFeature = useCallback((featureId: string) => {
    setRememberedFeatureId(featureId)
    setZoomOutFromScreenId(null)
    const flow = FLOWS.find(f => f.id === featureId) ?? FLOWS[0]
    const first = orderedScreensForFlow(flow)[0]
    if (isCanvas) {
      setFocusedScreenId(null)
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
      <div className="demo-shell">
        {!collapsed && (
          <aside className="demo-shell-sidebar" aria-label="演示与需求清单">
            <div className="demo-shell-head">
              <div className="demo-shell-head-top">
                <span className="demo-shell-doc" title={PRD_TITLE}>{PRD_TITLE}</span>
                <button type="button" className="demo-shell-icon-btn" title="收起侧栏" aria-label="收起演示侧栏" onClick={toggleCollapsed}>
                  ◧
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
                  ▶ 播放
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
                  ⊞ 画布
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
                    <button type="button" className="demo-nav-item" onClick={() => selectFeature(item.id)}>
                      <span className="demo-nav-chip">{item.no}</span>
                      <span className="demo-nav-copy">
                        <span className="demo-nav-name">{item.label} · {item.name}</span>
                        <span className="demo-nav-meta">
                          {item.priority && <span className="demo-nav-priority">{item.priority}</span>}
                          <span>{item.status}</span>
                        </span>
                      </span>
                    </button>

                    {selected && !isCanvas && currentBrief.length > 0 && (
                      <div className="demo-brief-box">
                        <button type="button" className="demo-brief-toggle" onClick={() => setBriefOpen(v => !v)}>
                          <span>需求原文（{currentBrief.length} 条）</span>
                          <span>{briefOpen ? '▴' : '▾'}</span>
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
                              </div>
                              <ul className="demo-pages">
                                {pages.map(screen => {
                                  const isCurrent = isCanvas
                                    ? focusedScreenId === screen.id
                                    : activeScreen?.id === screen.id && !offTrack
                                  return (
                                    <li key={screen.id} className="demo-page-row">
                                      <button
                                        type="button"
                                        className={`demo-page-btn${isCurrent ? ' is-active' : ''}`}
                                        title={isCanvas && isCurrent ? '再次点击进入播放' : screen.note}
                                        onClick={() => selectPage(item.id, screen)}
                                      >
                                        <span className="demo-page-dot" />
                                        <span>{screen.title}</span>
                                      </button>
                                      {isCanvas && (
                                        <button
                                          type="button"
                                          className="demo-page-play"
                                          title="进入播放"
                                          onClick={() => requestPlayScreen(item.id, screen)}
                                        >
                                          ▶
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
          </aside>
        )}

        <div className={`demo-shell-stage${isCanvas ? ' is-canvas' : ''}`}>{children}</div>

        {collapsed && (
          <div
            className={`demo-shell-rail${railVisible ? '' : ' is-hidden'}`}
            role="toolbar"
            aria-label="演示快捷栏"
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
            <button type="button" className="demo-shell-icon-btn" title="展开侧栏" onClick={toggleCollapsed}>
              ◨
            </button>
            <span className="demo-shell-rail-sep" />
            <button
              type="button"
              className="demo-shell-icon-btn"
              title={isCanvas ? '切到播放' : '切到画布'}
              onClick={() => {
                if (isCanvas) {
                  const target = activeScreen ?? playlist[0]
                  if (target) requestPlayScreen(activeFeatureId, target)
                } else {
                  openCanvas(activeFeatureId, activeScreen?.id ?? null)
                }
              }}
            >
              {isCanvas ? '▶' : '⊞'}
            </button>
          </div>
        )}
      </div>
    </DemoShellContext.Provider>
  )
}
