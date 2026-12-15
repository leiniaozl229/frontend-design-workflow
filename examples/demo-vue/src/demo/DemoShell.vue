<script setup lang="ts">
import { computed, onBeforeUnmount, provide, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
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
import { DEMO_SHELL_KEY, type CanvasEnterPlayHandler } from './shell-context'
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

const route = useRoute()
const router = useRouter()

const hidden = computed(() => route.query['demo-ui'] === '0')
const isCanvas = computed(() => route.path === '/design-overview')

const collapsed = ref(readCollapsed())
const sidebarWidth = ref(readSidebarWidth())
const resizing = ref(false)
const railVisible = ref(true)
const rememberedFeatureId = ref(FEATURES[0]?.id ?? 'Feature 1')
const focusedScreenId = ref<string | null>(null)
const focusTick = ref(0)
const zoomOutFromScreenId = ref<string | null>(null)
const briefOpen = ref(false)

let canvasEnterPlay: CanvasEnterPlayHandler | null = null
let railHovered = false
let railFocused = false
let railHideTimer: number | null = null

function clearRailTimer() {
  if (railHideTimer !== null) {
    window.clearTimeout(railHideTimer)
    railHideTimer = null
  }
}

function scheduleRailHide(delay: number) {
  clearRailTimer()
  railHideTimer = window.setTimeout(() => {
    railHideTimer = null
    if (!railHovered && !railFocused) railVisible.value = false
  }, delay)
}

function onPointerMove(event: PointerEvent) {
  const inCorner = event.clientX <= RAIL_HOTZONE_X && event.clientY <= RAIL_HOTZONE_Y
  if (inCorner || railHovered) {
    clearRailTimer()
    if (!railVisible.value) railVisible.value = true
  } else if (railVisible.value && railHideTimer === null && !railFocused) {
    scheduleRailHide(RAIL_LEAVE_HIDE_MS)
  }
}

watch(
  [collapsed, hidden],
  ([isCol, isHid]) => {
    window.removeEventListener('pointermove', onPointerMove)
    clearRailTimer()
    if (!isCol || isHid) {
      railHovered = false
      railFocused = false
      railVisible.value = true
      return
    }
    railVisible.value = true
    scheduleRailHide(RAIL_INITIAL_HIDE_MS)
    window.addEventListener('pointermove', onPointerMove, { passive: true })
  },
  { immediate: true },
)

function onWindowResize() {
  sidebarWidth.value = clampSidebarWidth(sidebarWidth.value)
}

if (typeof window !== 'undefined') {
  window.addEventListener('resize', onWindowResize, { passive: true })
}

function persistSidebarWidth(nextWidth: number) {
  const clamped = clampSidebarWidth(nextWidth)
  sidebarWidth.value = clamped
  try {
    window.sessionStorage.setItem(WIDTH_KEY, String(clamped))
  } catch {}
}

let activeResizeCleanup: (() => void) | null = null

function startResize(event: PointerEvent) {
  if (event.button !== 0) return
  event.preventDefault()
  const startX = event.clientX
  const startWidth = sidebarWidth.value
  resizing.value = true

  const onMove = (moveEvent: PointerEvent) => {
    sidebarWidth.value = clampSidebarWidth(startWidth + (moveEvent.clientX - startX))
  }
  const onFinish = (upEvent: PointerEvent) => {
    cleanup()
    persistSidebarWidth(startWidth + (upEvent.clientX - startX))
  }
  const cleanup = () => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', onFinish)
    window.removeEventListener('pointercancel', onFinish)
    resizing.value = false
    activeResizeCleanup = null
  }
  activeResizeCleanup?.()
  activeResizeCleanup = cleanup
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', onFinish)
  window.addEventListener('pointercancel', onFinish)
}

function onResizerKeyDown(event: KeyboardEvent) {
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    persistSidebarWidth(sidebarWidth.value - KEYBOARD_RESIZE_STEP)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    persistSidebarWidth(sidebarWidth.value + KEYBOARD_RESIZE_STEP)
  } else if (event.key === 'Home') {
    event.preventDefault()
    persistSidebarWidth(DEFAULT_SIDEBAR_WIDTH)
  }
}

onBeforeUnmount(() => {
  window.removeEventListener('pointermove', onPointerMove)
  window.removeEventListener('resize', onWindowResize)
  activeResizeCleanup?.()
  clearRailTimer()
})

function toggleCollapsed() {
  collapsed.value = !collapsed.value
  try {
    window.sessionStorage.setItem(COLLAPSED_KEY, collapsed.value ? '1' : '0')
  } catch {}
}

const currentSearch = computed(() => {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(route.query)) {
    if (typeof v === 'string') sp.set(k, v)
  }
  const str = sp.toString()
  return str ? `?${str}` : ''
})

const locationMatch = computed(() =>
  isCanvas.value ? null : findScreenByLocation(route.path, currentSearch.value, rememberedFeatureId.value),
)

const activeFeatureId = computed(() => {
  if (isCanvas.value) {
    const req = typeof route.query.feature === 'string' ? route.query.feature : ''
    return featureOf(req)?.id ?? rememberedFeatureId.value
  }
  return locationMatch.value?.featureId ?? rememberedFeatureId.value
})

watch(activeFeatureId, id => {
  if (id !== rememberedFeatureId.value) rememberedFeatureId.value = id
  briefOpen.value = false
})

const activeFlow = computed(() => FLOWS.find(f => f.id === activeFeatureId.value) ?? FLOWS[0])
const playlist = computed(() => orderedScreensForFlow(activeFlow.value))
const activeScreen = computed<ScreenSpec | null>(() => {
  if (isCanvas.value) return playlist.value.find(s => s.id === focusedScreenId.value) ?? playlist.value[0] ?? null
  return locationMatch.value?.screen ?? playlist.value[0] ?? null
})
const offTrack = computed(() => !isCanvas.value && (!locationMatch.value || !locationMatch.value.exact))
const currentBrief = computed(() => parseBrief(featureOf(activeFeatureId.value)?.requirement ?? ''))

function goToPlayScreen(featureId: string, screen: ScreenSpec) {
  rememberedFeatureId.value = featureId
  focusedScreenId.value = screen.id
  zoomOutFromScreenId.value = null
  void router.push(screenHref(screen))
}

function requestPlayScreen(featureId: string, screen: ScreenSpec) {
  if (isCanvas.value && featureId === activeFeatureId.value && canvasEnterPlay) {
    canvasEnterPlay(featureId, screen)
    return
  }
  goToPlayScreen(featureId, screen)
}

function openCanvas(featureId: string, screenId?: string | null) {
  rememberedFeatureId.value = featureId
  const flow = FLOWS.find(f => f.id === featureId) ?? FLOWS[0]
  const resolvedId = screenId ?? orderedScreensForFlow(flow)[0]?.id ?? null
  focusedScreenId.value = resolvedId
  zoomOutFromScreenId.value = resolvedId
  void router.push({ path: '/design-overview', query: { feature: featureId } })
}

function selectFeature(featureId: string) {
  rememberedFeatureId.value = featureId
  zoomOutFromScreenId.value = null
  const flow = FLOWS.find(f => f.id === featureId) ?? FLOWS[0]
  const first = orderedScreensForFlow(flow)[0]
  if (isCanvas.value) {
    focusedScreenId.value = first?.id ?? null
    void router.replace({ path: '/design-overview', query: { feature: featureId } })
  } else if (first) {
    focusedScreenId.value = first.id
    void router.push(screenHref(first))
  }
}

function selectPage(featureId: string, screen: ScreenSpec) {
  rememberedFeatureId.value = featureId
  if (isCanvas.value) {
    if ((focusedScreenId.value ?? playlist.value[0]?.id) === screen.id) {
      requestPlayScreen(featureId, screen)
      return
    }
    focusedScreenId.value = screen.id
    focusTick.value += 1
  } else {
    focusedScreenId.value = screen.id
    void router.push(screenHref(screen))
  }
}

provide(DEMO_SHELL_KEY, {
  activeFeatureId,
  focusedScreenId,
  focusTick,
  zoomOutFromScreenId,
  clearZoomOut: () => {
    zoomOutFromScreenId.value = null
  },
  syncFocusedScreen: id => {
    focusedScreenId.value = id
  },
  playScreen: goToPlayScreen,
  registerCanvasEnterPlay: handler => {
    canvasEnterPlay = handler
  },
})

function onRailEnter() {
  railHovered = true
  clearRailTimer()
  railVisible.value = true
}

function onRailLeave() {
  railHovered = false
  if (!railFocused) scheduleRailHide(RAIL_LEAVE_HIDE_MS)
}

function onRailFocus() {
  railFocused = true
  clearRailTimer()
  railVisible.value = true
}

function onRailBlur(event: FocusEvent) {
  const el = event.currentTarget as HTMLElement | null
  if (!el?.contains(event.relatedTarget as Node | null)) {
    railFocused = false
    if (!railHovered) scheduleRailHide(RAIL_LEAVE_HIDE_MS)
  }
}
</script>

<template>
  <slot v-if="hidden" />
  <div v-else :class="['demo-shell', { 'is-resizing': resizing }]">
    <aside v-if="!collapsed" class="demo-shell-sidebar" aria-label="演示与需求清单" :style="{ width: `${sidebarWidth}px` }">
      <div class="demo-shell-head">
        <div class="demo-shell-head-top">
          <span class="demo-shell-doc" :title="PRD_TITLE">{{ PRD_TITLE }}</span>
          <button type="button" class="demo-shell-icon-btn" title="收起侧栏" aria-label="收起演示侧栏" @click="toggleCollapsed">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="2" y="2.5" width="12" height="11" rx="2" />
              <path d="M6 2.5v11" />
              <path d="M11.1 6.2 9.3 8l1.8 1.8" />
            </svg>
          </button>
        </div>
        <div class="demo-shell-modes" role="tablist" aria-label="演示形态">
          <button
            type="button"
            role="tab"
            :aria-selected="!isCanvas"
            :class="['demo-shell-mode-btn', { 'is-active': !isCanvas }]"
            @click="isCanvas && activeScreen && requestPlayScreen(activeFeatureId, activeScreen)"
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M3.6 2.6 12.4 7.8l-3.8.9-1.7 3.7-3.3-9.8Z" />
              <path d="m9.4 9.4 2.8 2.8" />
            </svg>
            <span>交互</span>
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="isCanvas"
            :class="['demo-shell-mode-btn', { 'is-active': isCanvas }]"
            @click="!isCanvas && openCanvas(activeFeatureId, activeScreen?.id ?? null)"
          >
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="2.2" y="2.2" width="4.6" height="4.6" rx="1" />
              <rect x="9.2" y="2.2" width="4.6" height="4.6" rx="1" />
              <rect x="2.2" y="9.2" width="4.6" height="4.6" rx="1" />
              <rect x="9.2" y="9.2" width="4.6" height="4.6" rx="1" />
            </svg>
            <span>画布</span>
          </button>
        </div>
      </div>

      <div class="demo-nav-head">
        <span class="demo-nav-title">需求清单</span>
        <span class="demo-nav-count">{{ FEATURES.length }} 个功能点 · {{ CHAPTER_COUNT }} 个章节</span>
      </div>

      <ul class="demo-nav-list">
        <li v-for="item in FEATURES" :key="item.id" :class="['demo-nav-card', { 'is-active': item.id === activeFeatureId }]">
          <button type="button" class="demo-nav-item" :aria-expanded="item.id === activeFeatureId" @click="selectFeature(item.id)">
            <span class="demo-nav-chip">{{ item.no }}</span>
            <span class="demo-nav-copy">
              <span class="demo-nav-name">{{ item.label }} · {{ item.name }}</span>
              <span class="demo-nav-meta">
                <span v-if="item.priority" class="demo-nav-priority">{{ item.priority }}</span>
                <span>{{ item.status }}</span>
              </span>
            </span>
            <svg class="demo-nav-caret" width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m6 4 4 4-4 4" />
            </svg>
          </button>

          <div v-if="item.id === activeFeatureId && !isCanvas && currentBrief.length" class="demo-brief-box">
            <button type="button" class="demo-brief-toggle" :aria-expanded="briefOpen" @click="briefOpen = !briefOpen">
              <span>需求原文（{{ currentBrief.length }} 条）</span>
              <span>{{ briefOpen ? '收起' : '展开' }}</span>
            </button>
            <ul v-if="briefOpen" class="demo-brief-list">
              <li v-for="(b, idx) in currentBrief" :key="idx">
                {{ b.no }} <strong v-if="b.title">{{ b.title }}：</strong>{{ b.body }}
              </li>
            </ul>
          </div>

          <ul v-if="item.id === activeFeatureId && (PRD_CHAPTERS[item.id]?.length ?? 0)" class="demo-chapters">
            <li v-for="chapter in PRD_CHAPTERS[item.id]" :key="chapter.no">
              <div class="demo-chapter-head">
                <span class="demo-chapter-no">{{ chapter.no }}</span>
                <span>{{ chapter.title }}</span>
                <span class="demo-chapter-count">{{ chapterScreens(activeFlow, chapter).length }}</span>
              </div>
              <ul class="demo-pages">
                <li v-for="screen in chapterScreens(activeFlow, chapter)" :key="screen.id" class="demo-page-row">
                  <button
                    type="button"
                    :class="[
                      'demo-page-btn',
                      {
                        'is-active': isCanvas
                          ? (focusedScreenId ?? playlist[0]?.id) === screen.id
                          : activeScreen?.id === screen.id && !offTrack,
                      },
                    ]"
                    :title="isCanvas && (focusedScreenId ?? playlist[0]?.id) === screen.id ? '再次点击进入交互' : screen.note"
                    @click="selectPage(item.id, screen)"
                  >
                    <span class="demo-page-dot" />
                    <span class="demo-page-btn-label">{{ screen.title }}</span>
                  </button>
                  <button
                    v-if="isCanvas"
                    type="button"
                    class="demo-page-play"
                    title="进入交互"
                    :aria-label="`进入 ${screen.title} 交互`"
                    @click="requestPlayScreen(item.id, screen)"
                  >
                    <svg width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                      <path d="M3.6 2.6 12.4 7.8l-3.8.9-1.7 3.7-3.3-9.8Z" />
                      <path d="m9.4 9.4 2.8 2.8" />
                    </svg>
                  </button>
                </li>
              </ul>
            </li>
          </ul>
        </li>
      </ul>
      <div
        :class="['demo-shell-resizer', { 'is-active': resizing }]"
        role="separator"
        aria-orientation="vertical"
        aria-label="拖拽调整侧栏宽度（双击恢复默认）"
        :aria-valuemin="MIN_SIDEBAR_WIDTH"
        :aria-valuemax="MAX_SIDEBAR_WIDTH"
        :aria-valuenow="sidebarWidth"
        tabindex="0"
        title="拖拽调整宽度，双击恢复默认"
        @pointerdown="startResize"
        @dblclick="persistSidebarWidth(DEFAULT_SIDEBAR_WIDTH)"
        @keydown="onResizerKeyDown"
      />
    </aside>

    <div :class="['demo-shell-stage', { 'is-canvas': isCanvas }]">
      <slot />
    </div>

    <div
      v-if="collapsed"
      :class="['demo-shell-rail', { 'is-hidden': !railVisible }]"
      role="toolbar"
      aria-label="演示快捷栏"
      :aria-hidden="!railVisible"
      @pointerenter="onRailEnter"
      @pointerleave="onRailLeave"
      @focusin="onRailFocus"
      @focusout="onRailBlur"
    >
      <button
        type="button"
        class="demo-shell-icon-btn"
        title="展开侧栏"
        aria-label="展开演示侧栏"
        :tabindex="railVisible ? 0 : -1"
        @click="toggleCollapsed"
      >
        <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="2" y="2.5" width="12" height="11" rx="2" />
          <path d="M6 2.5v11" />
          <path d="M9.5 6.2 11.3 8l-1.8 1.8" />
        </svg>
      </button>
      <span class="demo-shell-rail-sep" />
      <button
        type="button"
        class="demo-shell-icon-btn"
        :title="isCanvas ? '切到交互' : '切到画布'"
        :aria-label="isCanvas ? '切换到交互模式' : '切换到画布模式'"
        :tabindex="railVisible ? 0 : -1"
        @click="isCanvas ? (activeScreen && requestPlayScreen(activeFeatureId, activeScreen)) : openCanvas(activeFeatureId, activeScreen?.id ?? null)"
      >
        <svg v-if="isCanvas" width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M3.6 2.6 12.4 7.8l-3.8.9-1.7 3.7-3.3-9.8Z" />
          <path d="m9.4 9.4 2.8 2.8" />
        </svg>
        <svg v-else width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <rect x="2.2" y="2.2" width="4.6" height="4.6" rx="1" />
          <rect x="9.2" y="2.2" width="4.6" height="4.6" rx="1" />
          <rect x="2.2" y="9.2" width="4.6" height="4.6" rx="1" />
          <rect x="9.2" y="9.2" width="4.6" height="4.6" rx="1" />
        </svg>
      </button>
    </div>
  </div>
</template>
