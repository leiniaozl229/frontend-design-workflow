<script setup lang="ts">
import { demoStore, resetDemoStore } from './store'

defineProps<{
  active: 'services' | 'channels'
  previewMode?: boolean
}>()
</script>

<template>
  <div class="sample-app">
    <header class="sample-topnav">
      <RouterLink to="/services" class="sample-brand">
        <span class="sample-brand-mark" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 5.5 8 2.5l5 3v5L8 13.5l-5-3v-5Z" />
            <path d="M8 2.5v11" />
          </svg>
        </span>
        <span>DemoConsole</span>
      </RouterLink>
      <div class="sample-topnav-right">
        <span class="sample-badge">示例业务页 · Vue 3</span>
        <button v-if="!previewMode" type="button" class="sample-btn ghost" @click="resetDemoStore">
          重置演示数据
        </button>
      </div>
    </header>
    <div class="sample-body">
      <nav class="sample-sidebar" aria-label="控制台导航">
        <span class="sample-sidebar-label">控制台</span>
        <RouterLink to="/services" :class="{ 'is-active': active === 'services' }">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="2.2" y="2.5" width="11.6" height="4.2" rx="1.2" />
            <rect x="2.2" y="9.3" width="11.6" height="4.2" rx="1.2" />
            <circle cx="5" cy="4.6" r="0.6" fill="currentColor" />
            <circle cx="5" cy="11.4" r="0.6" fill="currentColor" />
          </svg>
          <span>服务列表</span>
        </RouterLink>
        <RouterLink to="/channels" :class="{ 'is-active': active === 'channels' }">
          <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M6.2 9.8 9.8 6.2" />
            <path d="M7.5 4.2 8.7 3a2.6 2.6 0 0 1 3.7 3.7L11.2 7.9" />
            <path d="M8.5 11.8 7.3 13a2.6 2.6 0 0 1-3.7-3.7l1.2-1.2" />
          </svg>
          <span>渠道账号</span>
        </RouterLink>
      </nav>
      <main class="sample-main">
        <slot />
      </main>
    </div>
    <div v-if="!previewMode && demoStore.toast" class="sample-toast" role="status" aria-live="polite">
      {{ demoStore.toast }}
    </div>
  </div>
</template>
