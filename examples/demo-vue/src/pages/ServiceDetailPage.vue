<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { demoStore } from './store'

const props = defineProps<{ serviceId?: string; previewSaveState?: 'error' }>()
const route = useRoute()

const targetId = computed(() => props.serviceId ?? (typeof route.params.id === 'string' ? route.params.id : 'svc-alpha'))
const service = computed(() => demoStore.services.find(s => s.id === targetId.value) ?? demoStore.services[0])
const saveState = ref<'saved' | 'error'>(
  props.previewSaveState ?? (route.query.previewSaveState === 'error' ? 'error' : 'saved'),
)

watch(
  () => [props.previewSaveState, route.query.previewSaveState],
  () => {
    saveState.value = props.previewSaveState ?? (route.query.previewSaveState === 'error' ? 'error' : 'saved')
  },
)

function togglePublish() {
  service.value.status = service.value.status === 'published' ? 'draft' : 'published'
}
</script>

<template>
  <div class="sample-app">
    <header class="sample-topnav">
      <span class="sample-brand">DemoConsole</span>
      <span class="sample-badge">示例业务页 · Vue 3</span>
    </header>
    <div class="sample-body">
      <nav class="sample-sidebar">
        <RouterLink to="/services" class="is-active">服务列表</RouterLink>
        <RouterLink to="/channels">渠道账号</RouterLink>
      </nav>
      <main class="sample-main">
        <div class="sample-head">
          <div>
            <RouterLink to="/services" class="sample-back">← 返回服务列表</RouterLink>
            <h1>{{ service.name }}</h1>
            <span :class="['sample-tag', service.status]">
              {{ service.status === 'published' ? '已发布 · 线上生效中' : '未发布 · 仅可调试' }}
            </span>
          </div>
          <button type="button" class="sample-btn primary" @click="togglePublish">
            {{ service.status === 'published' ? '下线服务' : '发布到线上' }}
          </button>
        </div>

        <div v-if="saveState === 'error'" class="sample-alert error">
          <span>草稿自动保存失败（模拟网络超时）。已保留当前输入，上次保存的草稿不受影响。</span>
          <button type="button" class="sample-btn" @click="saveState = 'saved'">重试保存</button>
        </div>
        <div v-else class="sample-alert info">草稿改动自动保存 · 当前状态：已保存</div>

        <div class="sample-card">
          <label class="sample-field">
            <span>服务名称</span>
            <input v-model="service.name" class="sample-input" @input="service.updatedAt = '刚刚'" />
          </label>
          <label class="sample-field">
            <span>描述</span>
            <textarea v-model="service.description" class="sample-textarea" rows="3" @input="service.updatedAt = '刚刚'" />
          </label>
        </div>
      </main>
    </div>
  </div>
</template>
