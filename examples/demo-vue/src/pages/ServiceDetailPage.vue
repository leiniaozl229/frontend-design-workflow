<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import AppFrame from './AppFrame.vue'
import { demoStore, showToast } from './store'

const props = defineProps<{
  serviceId?: string
  previewSaveState?: 'error'
  previewStatus?: 'draft' | 'published'
}>()

const route = useRoute()
const isCanvasPreview = computed(() => Boolean(props.serviceId))
const targetId = computed(() => props.serviceId ?? (typeof route.params.id === 'string' ? route.params.id : 'svc-alpha'))
const service = computed(() => demoStore.services.find(s => s.id === targetId.value) ?? demoStore.services[0])
const effectiveStatus = computed(() => props.previewStatus ?? service.value.status)
const published = computed(() => effectiveStatus.value === 'published')
const boundChannels = computed(() => demoStore.channels.filter(ch => ch.serviceId === service.value.id))

const nameDraft = ref(service.value.name)
const descDraft = ref(service.value.description)
const saveState = ref<'saved' | 'error'>(
  props.previewSaveState ?? (route.query.previewSaveState === 'error' ? 'error' : 'saved'),
)

watch(
  () => [service.value.id, service.value.name, service.value.description],
  () => {
    nameDraft.value = service.value.name
    descDraft.value = service.value.description
  },
)

watch(
  () => [props.previewSaveState, route.query.previewSaveState, targetId.value],
  () => {
    saveState.value = props.previewSaveState ?? (route.query.previewSaveState === 'error' ? 'error' : 'saved')
  },
)

function handleEdit() {
  // 保存失败态保留本地输入，不覆盖上次已保存草稿
  if (saveState.value === 'error') return
  service.value.name = nameDraft.value
  service.value.description = descDraft.value
  service.value.updatedAt = '刚刚'
}

function handleRetrySave() {
  service.value.name = nameDraft.value.trim() || service.value.name
  service.value.description = descDraft.value
  service.value.updatedAt = '刚刚'
  saveState.value = 'saved'
  showToast('草稿已重试保存成功')
}

function togglePublish() {
  const nextStatus = published.value ? 'draft' : 'published'
  service.value.status = nextStatus
  service.value.updatedAt = '刚刚'
  if (nextStatus === 'published') {
    showToast(`「${service.value.name}」已发布到线上`)
  } else if (boundChannels.value.length > 0) {
    showToast(`已下线；${boundChannels.value.length} 个关联渠道将保留原关系并提示异常`)
  } else {
    showToast(`「${service.value.name}」已下线为草稿`)
  }
}
</script>

<template>
  <AppFrame active="services" :preview-mode="isCanvasPreview">
    <div class="sample-head">
      <div>
        <RouterLink to="/services" class="sample-back">← 返回服务列表</RouterLink>
        <div class="sample-head-title-row">
          <h1>{{ nameDraft || '未命名服务' }}</h1>
          <span :class="['sample-tag', published ? 'published' : 'draft']">
            {{ published ? '已发布 · 线上生效中' : '未发布 · 仅可调试' }}
          </span>
        </div>
        <p class="sample-sub" style="margin-top: 4px">实例 ID：{{ service.id }} · 最近更新：{{ service.updatedAt }}</p>
      </div>
      <div class="sample-head-actions">
        <button v-if="saveState !== 'error'" type="button" class="sample-btn" @click="saveState = 'error'">
          模拟保存失败
        </button>
        <button
          type="button"
          :class="['sample-btn', published ? 'danger-outline' : 'primary']"
          @click="togglePublish"
        >
          {{ published ? '下线服务' : '发布到线上' }}
        </button>
      </div>
    </div>

    <div v-if="saveState === 'error'" class="sample-alert error" role="alert">
      <div class="sample-alert-body">
        <span>草稿自动保存失败（模拟网络超时）。当前未保存输入已保留在表单中，上次已保存草稿不受影响。</span>
      </div>
      <div class="sample-alert-actions">
        <button type="button" class="sample-btn sm primary" @click="handleRetrySave">重试保存</button>
      </div>
    </div>
    <div v-else class="sample-alert info">
      <div class="sample-alert-body">
        <span>草稿改动即时自动保存 · 当前状态：已保存（{{ service.updatedAt }}）</span>
      </div>
    </div>

    <div v-if="boundChannels.length" :class="['sample-alert', published ? 'info' : 'warn']">
      <div class="sample-alert-body">
        <span v-if="published">
          当前已接入 {{ boundChannels.length }} 个渠道（{{ boundChannels.map(c => c.name).join('、') }}）。
        </span>
        <span v-else>
          该服务已下线，但仍关联 {{ boundChannels.length }} 个存量渠道（{{ boundChannels.map(c => c.name).join('、') }}），渠道侧已保留原绑定并提示异常。
        </span>
      </div>
      <div class="sample-alert-actions">
        <RouterLink to="/channels" class="sample-btn sm" style="text-decoration: none">查看渠道绑定</RouterLink>
      </div>
    </div>

    <div class="sample-card">
      <label class="sample-field">
        <span>服务名称</span>
        <input v-model="nameDraft" class="sample-input" placeholder="输入服务名称" @input="handleEdit" />
      </label>
      <label class="sample-field">
        <span>描述与配置说明</span>
        <textarea v-model="descDraft" class="sample-textarea" rows="4" placeholder="输入服务用途、提示词策略或检索说明" @input="handleEdit" />
      </label>
      <div class="sample-card-foot">
        <span>发布与草稿分离：未发布前仅支持内部调试，发布后才可被渠道账号绑定。</span>
        <span>{{ saveState === 'error' ? '存在未同步改动' : '已与草稿同步' }}</span>
      </div>
    </div>
  </AppFrame>
</template>
