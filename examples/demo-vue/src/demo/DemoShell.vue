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

const route = useRoute()
const router = useRouter()

const hidden = computed(() => route.query['demo-ui'] === '0')
const isCanvas = computed(() => route.path === '/design-overview')

const collapsed = ref(readCollapsed())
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

onBeforeUnmount(() => {
  window.removeEventListener('pointermove', onPointerMove)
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
  focusedScreenId.value = screenId ?? null
  zoomOutFromScreenId.value = screenId ?? null
  void router.push({ path: '/design-overview', query: { feature: featureId } })
}

function selectFeature(featureId: string) {
  rememberedFeatureId.value = featureId
  zoomOutFromScreenId.value = null
  const flow = FLOWS.find(f => f.id === featureId) ?? FLOWS[0]
  const first = orderedScreensForFlow(flow)[0]
  if (isCanvas.value) {
    focusedScreenId.value = null
    void router.replace({ path: '/design-overview', query: { feature: featureId } })
  } else if (first) {
    focusedScreenId.value = first.id
    void router.push(screenHref(first))
  }
}

function selectPage(featureId: string, screen: ScreenSpec) {
  rememberedFeatureId.value = featureId
  if (isCanvas.value) {
    if (focusedScreenId.value === screen.id) {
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
  <div v-else class="demo-shell">
    <aside v-if="!collapsed" class="demo-shell-sidebar" aria-label="演示与需求清单">
      <div class="demo-shell-head">
        <div class="demo-shell-head-top">
          <span class="demo-shell-doc" :title="PRD_TITLE">{{ PRD_TITLE }}</span>
          <button type="button" class="demo-shell-icon-btn" title="收起侧栏" aria-label="收起演示侧栏" @click="toggleCollapsed">
            ◧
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
            ▶ 播放
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="isCanvas"
            :class="['demo-shell-mode-btn', { 'is-active': isCanvas }]"
            @click="!isCanvas && openCanvas(activeFeatureId, activeScreen?.id ?? null)"
          >
            ⊞ 画布
          </button>
        </div>
      </div>

      <div class="demo-nav-head">
        <span class="demo-nav-title">需求清单</span>
        <span class="demo-nav-count">{{ FEATURES.length }} 个功能点 · {{ CHAPTER_COUNT }} 个章节</span>
      </div>

      <ul class="demo-nav-list">
        <li v-for="item in FEATURES" :key="item.id" :class="['demo-nav-card', { 'is-active': item.id === activeFeatureId }]">
          <button type="button" class="demo-nav-item" @click="selectFeature(item.id)">
            <span class="demo-nav-chip">{{ item.no }}</span>
            <span class="demo-nav-copy">
              <span class="demo-nav-name">{{ item.label }} · {{ item.name }}</span>
              <span class="demo-nav-meta">
                <span v-if="item.priority" class="demo-nav-priority">{{ item.priority }}</span>
                <span>{{ item.status }}</span>
              </span>
            </span>
          </button>

          <div v-if="item.id === activeFeatureId && !isCanvas && currentBrief.length" class="demo-brief-box">
            <button type="button" class="demo-brief-toggle" @click="briefOpen = !briefOpen">
              <span>需求原文（{{ currentBrief.length }} 条）</span>
              <span>{{ briefOpen ? '▴' : '▾' }}</span>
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
              </div>
              <ul class="demo-pages">
                <li v-for="screen in chapterScreens(activeFlow, chapter)" :key="screen.id" class="demo-page-row">
                  <button
                    type="button"
                    :class="[
                      'demo-page-btn',
                      { 'is-active': isCanvas ? focusedScreenId === screen.id : activeScreen?.id === screen.id && !offTrack },
                    ]"
                    :title="isCanvas && focusedScreenId === screen.id ? '再次点击进入播放' : screen.note"
                    @click="selectPage(item.id, screen)"
                  >
                    <span class="demo-page-dot" />
                    <span>{{ screen.title }}</span>
                  </button>
                  <button
                    v-if="isCanvas"
                    type="button"
                    class="demo-page-play"
                    title="进入播放"
                    @click="requestPlayScreen(item.id, screen)"
                  >
                    ▶
                  </button>
                </li>
              </ul>
            </li>
          </ul>
        </li>
      </ul>
    </aside>

    <div :class="['demo-shell-stage', { 'is-canvas': isCanvas }]">
      <slot />
    </div>

    <div
      v-if="collapsed"
      :class="['demo-shell-rail', { 'is-hidden': !railVisible }]"
      role="toolbar"
      aria-label="演示快捷栏"
      @pointerenter="onRailEnter"
      @pointerleave="onRailLeave"
      @focusin="onRailFocus"
      @focusout="onRailBlur"
    >
      <button type="button" class="demo-shell-icon-btn" title="展开侧栏" @click="toggleCollapsed">◨</button>
      <span class="demo-shell-rail-sep" />
      <button
        type="button"
        class="demo-shell-icon-btn"
        :title="isCanvas ? '切到播放' : '切到画布'"
        @click="isCanvas ? (activeScreen && requestPlayScreen(activeFeatureId, activeScreen)) : openCanvas(activeFeatureId, activeScreen?.id ?? null)"
      >
        {{ isCanvas ? '▶' : '⊞' }}
      </button>
    </div>
  </div>
</template>
