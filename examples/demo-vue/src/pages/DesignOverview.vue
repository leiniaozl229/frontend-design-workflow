<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
const HEADER_H = 34
const FOOTER_H = 68
const BOARD_H = 560 * BOARD_SCALE
const COL_GAP = 96
const ROW_GAP = 40
const GROUP_PAD = 36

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

function buildLayout(flow: FlowSpec) {
  const cols = Math.max(...flow.screens.map(s => s.col)) + 1
  const nodes = new Map<string, NodeBox>()
  const colCursor = new Array<number>(cols).fill(GROUP_PAD)
  let bottom = GROUP_PAD
  for (const screen of [...flow.screens].sort((a, b) => a.row - b.row || a.col - b.col)) {
    const y = colCursor[screen.col] ?? GROUP_PAD
    const h = HEADER_H + BOARD_H + FOOTER_H
    nodes.set(screen.id, { x: GROUP_PAD + screen.col * (BOARD_PX_W + COL_GAP), y, w: BOARD_PX_W, h, boardH: BOARD_H })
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
    if (side === 'left') return { x: n.x, y: cy }
    if (side === 'right') return { x: n.x + n.w, y: cy }
    if (side === 'top') return { x: cx, y: n.y + HEADER_H }
    return { x: cx, y: n.y + HEADER_H + n.boardH }
  }
  const p1 = anchor(from, edge.fromSide)
  const p2 = anchor(to, edge.toSide)
  const n1 = NORMALS[edge.fromSide]
  const n2 = NORMALS[edge.toSide]
  const k = Math.max(40, Math.min(110, Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.4))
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

const activeFeature = computed(() => {
  const req = typeof route.query.feature === 'string' ? route.query.feature : ''
  return featureOf(req)?.id ?? shell?.activeFeatureId.value ?? FLOWS[0].id
})
const flow = computed(() => FLOWS.find(f => f.id === activeFeature.value) ?? FLOWS[0])
const layout = computed(() => buildLayout(flow.value))
const briefText = computed(() =>
  parseBrief(featureOf(flow.value.id)?.requirement ?? '')
    .map(i => `${i.no}${i.title ? `${i.title}：` : ''}${i.body}`)
    .join(' '),
)

let view: ViewState = { s: 1, x: 0, y: 0 }
let cameraMode: 'stepBack' | 'fit' | 'manual' = 'stepBack'
let dragMoved = false
let animTimer: number | null = null
let enterTimer: number | null = null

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
  if ((event.target as HTMLElement).closest('button, a')) return
  cameraMode = 'manual'
  dragMoved = false
  stopAnim()
  const start = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y }
  panning.value = true
  ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
  const onMove = (m: PointerEvent) => {
    const dx = m.clientX - start.x
    const dy = m.clientY - start.y
    if (Math.hypot(dx, dy) >= 5) dragMoved = true
    view = { ...view, x: start.vx + dx, y: start.vy + dy }
    applyView(false)
  }
  const detach = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', detach)
    window.removeEventListener('pointercancel', detach)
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

onMounted(() => {
  shell?.registerCanvasEnterPlay(openInPlay)
  viewport.value?.addEventListener('wheel', onWheel, { passive: false })

  const zoomOutId = shell?.zoomOutFromScreenId.value ?? null
  if (zoomOutId && !prefersReducedMotion()) {
    const start = fullStageViewOf(zoomOutId, false)
    if (start) {
      view = start
      applyView(false)
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          stepBackTo(zoomOutId, true)
          window.setTimeout(() => shell?.clearZoomOut(), CAMERA_MS)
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
    void nextTick(() => stepBackTo(flow.value.screens[0]?.id, false))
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
  if (animTimer !== null) window.clearTimeout(animTimer)
  if (enterTimer !== null) window.clearTimeout(enterTimer)
})

function boardComponent(id: string) {
  if (id === 'list') return ServicesListPage
  if (id === 'channels') return ChannelsPage
  return ServiceDetailPage
}

function boardProps(id: string) {
  if (id === 'draft') return { serviceId: 'svc-alpha' }
  if (id === 'save-error') return { serviceId: 'svc-alpha', previewSaveState: 'error' as const }
  return {}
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
        <p v-if="briefText" class="canvas-brief-line">{{ briefText }}</p>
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
                <path d="M 0 0 L 10 5 L 0 10 z" fill="#9ca3af" />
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
            :class="['canvas-node', { 'is-entering-target': enteringId === screen.id }]"
            :style="{
              left: `${layout.nodes.get(screen.id)?.x ?? 0}px`,
              top: `${layout.nodes.get(screen.id)?.y ?? 0}px`,
              width: `${layout.nodes.get(screen.id)?.w ?? BOARD_PX_W}px`,
              height: `${layout.nodes.get(screen.id)?.h ?? 360}px`,
            }"
            @click="!dragMoved && shell?.syncFocusedScreen(screen.id)"
            @dblclick.stop="openInPlay(flow.id, screen)"
          >
            <header class="canvas-node-head">
              <span class="canvas-node-item">{{ chapterOfItem(flow.id, screen.item)?.no ?? screen.item }}</span>
              <span class="canvas-node-title">{{ screen.title }}</span>
              <span v-if="screen.variant" class="canvas-node-variant">{{ screen.variant }}</span>
              <button type="button" class="canvas-enter-btn" @click.stop="openInPlay(flow.id, screen)">▶ 进入交互</button>
            </header>
            <div class="canvas-board" :style="{ width: `${BOARD_PX_W}px`, height: `${BOARD_H}px` }">
              <div class="canvas-board-inner" :style="{ width: `${BOARD_W}px`, transform: `scale(${BOARD_SCALE})` }">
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

      <div class="canvas-controls">
        <button type="button" title="缩小" @click="zoomBy(0.82)">−</button>
        <span ref="zoomLabel" class="canvas-zoom">100%</span>
        <button type="button" title="放大" @click="zoomBy(1.22)">+</button>
        <button type="button" title="铺满全部画板" @click="fit(true)">⛶</button>
      </div>
      <p class="canvas-hint">滚轮缩放 · 拖拽平移 · 双击画板进入交互 · 双击空白铺满</p>
    </div>
  </div>
</template>
