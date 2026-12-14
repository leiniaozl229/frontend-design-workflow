<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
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
import ChannelsPage from './ChannelsPage.vue'
import ServiceDetailPage from './ServiceDetailPage.vue'
import ServicesListPage from './ServicesListPage.vue'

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

const route = useRoute()
const router = useRouter()
const shell = useDemoShell()

const stageRef = ref<HTMLDivElement | null>(null)
const viewport = ref<HTMLDivElement | null>(null)
const world = ref<HTMLDivElement | null>(null)
const zoomLabel = ref<HTMLSpanElement | null>(null)
const enteringId = ref<string | null>(null)
const panning = ref(false)
const briefExpanded = ref(false)
const heights = reactive<Record<string, number>>({})

const activeFeature = computed(() => {
  const req = typeof route.query.feature === 'string' ? route.query.feature : ''
  return featureOf(req)?.id ?? shell?.activeFeatureId.value ?? FLOWS[0].id
})
const flow = computed(() => FLOWS.find(f => f.id === activeFeature.value) ?? FLOWS[0])
const layout = computed(() => buildLayout(flow.value, heights))
const focusedId = computed(() => shell?.focusedScreenId.value ?? flow.value.screens[0]?.id ?? null)
const briefText = computed(() =>
  parseBrief(featureOf(flow.value.id)?.requirement ?? '')
    .map(i => `${i.no}${i.title ? `${i.title}：` : ''}${i.body}`)
    .join(' '),
)

let view: ViewState = { s: 1, x: 0, y: 0 }
let cameraMode: 'stepBack' | 'fit' | 'manual' = 'stepBack'
let anchorId: string | null = null
let zoomingOut = false
let dragMoved = false
let animTimer: number | null = null
let enterTimer: number | null = null
let zoomOutRaf1 = 0
let zoomOutRaf2 = 0
let zoomOutDoneTimer = 0
let viewportObs: ResizeObserver | null = null
let viewportRaf = 0
const boardObservers = new Map<string, { obs: ResizeObserver; cancel: () => void }>()

function bindBoardMeasure(id: string, el: Element | null) {
  const prev = boardObservers.get(id)
  if (prev) {
    prev.cancel()
    prev.obs.disconnect()
    boardObservers.delete(id)
  }
  if (!el) return
  const htmlEl = el as HTMLElement
  let raf = 0
  const report = () => {
    const h = htmlEl.scrollHeight
    if (h >= 1 && Math.abs((heights[id] ?? 0) - h) > 1) {
      heights[id] = h
    }
  }
  report()
  const obs = new ResizeObserver(() => {
    if (raf) window.cancelAnimationFrame(raf)
    raf = window.requestAnimationFrame(() => {
      raf = 0
      report()
    })
  })
  obs.observe(htmlEl)
  boardObservers.set(id, {
    obs,
    cancel: () => {
      if (raf) {
        window.cancelAnimationFrame(raf)
        raf = 0
      }
    },
  })
}

function stopAnim() {
  if (animTimer !== null) {
    window.clearTimeout(animTimer)
    animTimer = null
  }
  world.value?.classList.remove('is-animating')
}

function applyView(animate = false) {
  const el = world.value
  if (!el) return
  if (animate && !prefersReducedMotion()) {
    el.classList.add('is-animating')
    if (animTimer !== null) window.clearTimeout(animTimer)
    animTimer = window.setTimeout(() => {
      el.classList.remove('is-animating')
      animTimer = null
    }, CAMERA_MS + 40)
  } else {
    stopAnim()
  }
  el.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.s})`
  if (zoomLabel.value) zoomLabel.value.textContent = `${Math.round(view.s * 100)}%`
}

function fullStageViewOf(id: string, coverToolbar = true): ViewState | null {
  const node = layout.value.nodes.get(id)
  const vp = viewport.value
  const stage = stageRef.value
  if (!node || !vp || !stage) return null
  const vpRect = vp.getBoundingClientRect()
  const stageRect = stage.getBoundingClientRect()
  if (vpRect.width < 1 || stageRect.width < 1) return null
  const s = stageRect.width / node.w
  const topOffset = coverToolbar ? stageRect.top - vpRect.top : 0
  return { s, x: -node.x * s, y: topOffset - (node.y + HEADER_H) * s }
}

function stepBackTo(id?: string | null, animate = false) {
  const targetId = (id && layout.value.nodes.has(id) ? id : null) ?? flow.value.screens[0]?.id ?? null
  const node = targetId ? layout.value.nodes.get(targetId) : null
  const vp = viewport.value
  if (!targetId || !node || !vp) return
  const { width, height } = vp.getBoundingClientRect()
  if (width < 1 || height < 1) return
  const s = clamp((width * STEP_BACK_WIDTH_RATIO) / node.w, STEP_BACK_MIN_SCALE, STEP_BACK_MAX_SCALE)
  const topMargin = node.h * s < height - FOCUS_TOP * 2 ? Math.max(FOCUS_TOP, (height - node.h * s) * 0.42) : FOCUS_TOP
  anchorId = targetId
  cameraMode = 'stepBack'
  view = { s, x: (width - node.w * s) / 2 - node.x * s, y: topMargin - node.y * s }
  applyView(animate)
}

function fit(animate = false) {
  const vp = viewport.value
  if (!vp) return
  const { width, height } = vp.getBoundingClientRect()
  if (width < 1 || height < 1) return
  const s = clamp(Math.min((width - 72) / layout.value.width, (height - 72) / layout.value.height), MIN_SCALE, 1)
  cameraMode = 'fit'
  view = { s, x: (width - layout.value.width * s) / 2, y: (height - layout.value.height * s) / 2 }
  applyView(animate)
}

function openInPlay(targetFeatureId: string, screen: ScreenSpec) {
  if (enterTimer !== null) return
  const finish = () => (shell ? shell.playScreen(targetFeatureId, screen) : void router.push(screenHref(screen)))
  const target = fullStageViewOf(screen.id, true)
  if (!target || prefersReducedMotion()) {
    finish()
    return
  }
  cameraMode = 'manual'
  enteringId.value = screen.id
  view = target
  applyView(true)
  enterTimer = window.setTimeout(() => {
    enterTimer = null
    finish()
  }, ENTER_PLAY_MS)
}

function zoomBy(factor: number) {
  const vp = viewport.value
  if (!vp) return
  cameraMode = 'manual'
  const { width, height } = vp.getBoundingClientRect()
  const next = clamp(view.s * factor, MIN_SCALE, MAX_SCALE)
  const ratio = next / view.s
  view = { s: next, x: width / 2 - (width / 2 - view.x) * ratio, y: height / 2 - (height / 2 - view.y) * ratio }
  applyView(true)
}

function onWheel(event: WheelEvent) {
  const vp = viewport.value
  if (!vp) return
  event.preventDefault()
  cameraMode = 'manual'
  stopAnim()
  const rect = vp.getBoundingClientRect()
  const px = event.clientX - rect.left
  const py = event.clientY - rect.top
  const next = clamp(view.s * Math.exp(-event.deltaY * 0.0015), MIN_SCALE, MAX_SCALE)
  const ratio = next / view.s
  view = { s: next, x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio }
  applyView(false)
}

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0 || (event.target as HTMLElement).closest('button, a')) return
  dragMoved = false
  const vpEl = event.currentTarget as HTMLElement
  const pointerId = event.pointerId
  const start = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y }
  let captured = false
  const onMove = (m: PointerEvent) => {
    const dx = m.clientX - start.x
    const dy = m.clientY - start.y
    if (!dragMoved) {
      if (Math.hypot(dx, dy) < 5) return
      dragMoved = true
      cameraMode = 'manual'
      stopAnim()
      panning.value = true
      try {
        vpEl.setPointerCapture(pointerId)
        captured = true
      } catch {}
    }
    view = { ...view, x: start.vx + dx, y: start.vy + dy }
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
    panning.value = false
  }
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', detach)
  window.addEventListener('pointercancel', detach)
}

function onDoubleClickViewport(event: MouseEvent) {
  if ((event.target as HTMLElement).closest('button, .canvas-node')) return
  fit(true)
}

function onNodeClick(screenId: string, event: MouseEvent) {
  if (dragMoved || (event.target as HTMLElement).closest('button, a')) return
  anchorId = screenId
  shell?.syncFocusedScreen(screenId)
}

onMounted(() => {
  shell?.registerCanvasEnterPlay(openInPlay)
  const vp = viewport.value
  vp?.addEventListener('wheel', onWheel, { passive: false })

  if (vp) {
    viewportObs = new ResizeObserver(() => {
      if (viewportRaf) window.cancelAnimationFrame(viewportRaf)
      viewportRaf = window.requestAnimationFrame(() => {
        viewportRaf = 0
        if (zoomingOut || enterTimer !== null) return
        if (cameraMode === 'fit') fit(false)
        else if (cameraMode === 'stepBack') stepBackTo(anchorId, false)
      })
    })
    viewportObs.observe(vp)
  }

  const zoomOutId = shell?.zoomOutFromScreenId.value ?? null
  if (zoomOutId && !prefersReducedMotion()) {
    const start = fullStageViewOf(zoomOutId, false)
    if (start) {
      anchorId = zoomOutId
      cameraMode = 'stepBack'
      zoomingOut = true
      view = start
      applyView(false)
      zoomOutRaf1 = window.requestAnimationFrame(() => {
        zoomOutRaf2 = window.requestAnimationFrame(() => {
          zoomingOut = false
          stepBackTo(zoomOutId, true)
          zoomOutDoneTimer = window.setTimeout(() => shell?.clearZoomOut(), CAMERA_MS)
        })
      })
      return
    }
    shell?.clearZoomOut()
  }
  stepBackTo(shell?.focusedScreenId.value ?? flow.value.screens[0]?.id, false)
})

watch(
  () => flow.value.id,
  () => {
    briefExpanded.value = false
    cameraMode = 'stepBack'
    anchorId = shell?.focusedScreenId.value ?? flow.value.screens[0]?.id ?? null
    void nextTick(() => stepBackTo(anchorId, false))
  },
)

watch(
  () => layout.value.height,
  () => {
    if (zoomingOut || enteringId.value) return
    if (cameraMode === 'fit') fit(false)
    else if (cameraMode === 'stepBack') stepBackTo(anchorId, false)
  },
)

watch(
  () => shell?.focusTick.value,
  () => {
    if (shell?.focusedScreenId.value) stepBackTo(shell.focusedScreenId.value, true)
  },
)

onBeforeUnmount(() => {
  shell?.registerCanvasEnterPlay(null)
  viewport.value?.removeEventListener('wheel', onWheel)
  viewportObs?.disconnect()
  if (viewportRaf) window.cancelAnimationFrame(viewportRaf)
  for (const entry of boardObservers.values()) {
    entry.cancel()
    entry.obs.disconnect()
  }
  boardObservers.clear()
  if (animTimer !== null) window.clearTimeout(animTimer)
  if (enterTimer !== null) window.clearTimeout(enterTimer)
  if (zoomOutRaf1) window.cancelAnimationFrame(zoomOutRaf1)
  if (zoomOutRaf2) window.cancelAnimationFrame(zoomOutRaf2)
  if (zoomOutDoneTimer) window.clearTimeout(zoomOutDoneTimer)
})

function boardComponent(id: string) {
  if (id === 'list') return ServicesListPage
  if (id === 'channels') return ChannelsPage
  return ServiceDetailPage
}

function boardProps(id: string) {
  if (id === 'list' || id === 'channels') return { previewMode: true }
  if (id === 'draft') return { serviceId: 'svc-alpha', previewStatus: 'draft' as const }
  if (id === 'save-error') return { serviceId: 'svc-alpha', previewStatus: 'draft' as const, previewSaveState: 'error' as const }
  return {}
}

function isErrorVariant(variant?: string) {
  return Boolean(variant && (variant.includes('失败') || variant.includes('异常')))
}
</script>

<template>
  <div :class="['canvas-page', { 'is-entering': !!enteringId }]">
    <div ref="stageRef" class="canvas-stage">
      <header class="canvas-toolbar">
        <div class="canvas-toolbar-row">
          <span>{{ featureLabel(flow.id) }}</span>
          <span v-for="ch in PRD_CHAPTERS[flow.id] ?? []" :key="ch.no" class="canvas-ref">PRD {{ ch.no }}</span>
          <span class="canvas-toolbar-meta">{{ flow.screens.length }} 个页面</span>
        </div>
        <div v-if="briefText" class="canvas-brief-row">
          <p :class="['canvas-brief-line', { 'is-clamped': !briefExpanded }]">{{ briefText }}</p>
          <button
            v-if="briefText.length > 68"
            type="button"
            class="canvas-brief-expand"
            @click="briefExpanded = !briefExpanded"
          >
            {{ briefExpanded ? '收起' : '展开' }}
          </button>
        </div>
      </header>

      <div
        ref="viewport"
        :class="['canvas-viewport', { 'is-dragging': panning }]"
        @pointerdown="onPointerDown"
        @dblclick="onDoubleClickViewport"
      >
        <div ref="world" class="canvas-world" :style="{ width: `${layout.width}px`, height: `${layout.height}px` }">
          <svg class="canvas-edges" :width="layout.width" :height="layout.height" aria-hidden="true">
            <defs>
              <marker id="fdw-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#94a3b8" />
              </marker>
            </defs>
            <path
              v-for="edge in flow.edges"
              :key="`${edge.from}-${edge.to}`"
              :class="['canvas-edge', { 'is-dashed': edge.dashed }]"
              :d="edgePath(layout, edge).d"
              marker-end="url(#fdw-arrow)"
            />
          </svg>

          <span
            v-for="edge in flow.edges.filter(e => e.label)"
            :key="`${edge.from}-${edge.to}-lbl`"
            class="canvas-edge-label"
            :style="{ left: `${edgePath(layout, edge).label.x}px`, top: `${edgePath(layout, edge).label.y}px` }"
          >
            {{ edge.label }}
          </span>

          <article
            v-for="screen in flow.screens"
            :key="screen.id"
            :class="['canvas-node', { 'is-focused': focusedId === screen.id, 'is-entering-target': enteringId === screen.id }]"
            :style="{
              left: `${layout.nodes.get(screen.id)?.x ?? 0}px`,
              top: `${layout.nodes.get(screen.id)?.y ?? 0}px`,
              width: `${layout.nodes.get(screen.id)?.w ?? BOARD_PX_W}px`,
              height: `${layout.nodes.get(screen.id)?.h ?? 380}px`,
            }"
            @click="onNodeClick(screen.id, $event)"
            @dblclick.stop="openInPlay(flow.id, screen)"
          >
            <header class="canvas-node-head">
              <span class="canvas-node-item">{{ chapterOfItem(flow.id, screen.item)?.no ?? screen.item }}</span>
              <span class="canvas-node-title">{{ screen.title }}</span>
              <span v-if="screen.variant" :class="['canvas-node-variant', { 'is-error': isErrorVariant(screen.variant) }]">
                {{ screen.variant }}
              </span>
              <button type="button" class="canvas-enter-btn" @click.stop="openInPlay(flow.id, screen)">
                <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3.6 2.6 12.4 7.8l-3.8.9-1.7 3.7-3.3-9.8Z" />
                  <path d="m9.4 9.4 2.8 2.8" />
                </svg>
                <span>进入交互</span>
              </button>
            </header>
            <div class="canvas-board" :style="{ width: `${BOARD_PX_W}px`, height: `${layout.nodes.get(screen.id)?.boardH ?? DEFAULT_BOARD_H * BOARD_SCALE}px` }">
              <div
                :ref="el => bindBoardMeasure(screen.id, el as Element | null)"
                class="canvas-board-inner"
                :style="{ width: `${BOARD_W}px`, transform: `scale(${BOARD_SCALE})` }"
              >
                <component :is="boardComponent(screen.id)" v-bind="boardProps(screen.id)" />
              </div>
            </div>
            <footer class="canvas-node-foot">
              <p>{{ screen.note }}</p>
              <code>{{ screenHref(screen) }}</code>
            </footer>
          </article>
        </div>
      </div>

      <div class="canvas-controls" role="toolbar" aria-label="画布缩放控制">
        <button type="button" title="缩小" aria-label="缩小画布" @click="zoomBy(0.82)">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
            <path d="M3.5 8h9" />
          </svg>
        </button>
        <button
          type="button"
          class="canvas-zoom"
          title="回到当前画板视角"
          aria-label="重置为当前画板视角"
          @click="stepBackTo(focusedId, true)"
        >
          <span ref="zoomLabel">100%</span>
        </button>
        <button type="button" title="放大" aria-label="放大画布" @click="zoomBy(1.22)">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true">
            <path d="M8 3.5v9M3.5 8h9" />
          </svg>
        </button>
        <span class="canvas-controls-sep" />
        <button type="button" title="铺满全部画板" aria-label="铺满全部画板" @click="fit(true)">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M2.5 6V3.5a1 1 0 0 1 1-1H6M10 2.5h2.5a1 1 0 0 1 1 1V6M13.5 10v2.5a1 1 0 0 1-1 1H10M6 13.5H3.5a1 1 0 0 1-1-1V10" />
          </svg>
        </button>
      </div>
      <p class="canvas-hint">滚轮缩放 · 拖拽平移 · 双击画板进入交互 · 双击空白铺满</p>
    </div>
  </div>
</template>
