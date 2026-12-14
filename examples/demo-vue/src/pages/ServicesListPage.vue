<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppFrame from './AppFrame.vue'
import { addService, demoStore } from './store'

defineProps<{ previewMode?: boolean }>()

const router = useRouter()
const query = ref('')
const status = ref<'all' | 'published' | 'draft'>('all')
const modalOpen = ref(false)
const newName = ref('')
const newDesc = ref('')
const nameError = ref('')

const publishedCount = computed(() => demoStore.services.filter(s => s.status === 'published').length)
const draftCount = computed(() => demoStore.services.length - publishedCount.value)

const filtered = computed(() =>
  demoStore.services.filter(item => {
    if (status.value !== 'all' && item.status !== status.value) return false
    if (query.value.trim() && !`${item.name} ${item.id} ${item.description}`.toLowerCase().includes(query.value.trim().toLowerCase())) {
      return false
    }
    return true
  }),
)

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape') modalOpen.value = false
}

watch(modalOpen, open => {
  if (open) window.addEventListener('keydown', onKeyDown)
  else window.removeEventListener('keydown', onKeyDown)
})

onBeforeUnmount(() => window.removeEventListener('keydown', onKeyDown))

function openModal() {
  newName.value = ''
  newDesc.value = ''
  nameError.value = ''
  modalOpen.value = true
}

function handleCreate() {
  if (!newName.value.trim()) {
    nameError.value = '请输入服务名称'
    return
  }
  const created = addService(newName.value, newDesc.value)
  modalOpen.value = false
  void router.push(`/services/${created.id}`)
}

function resetFilters() {
  query.value = ''
  status.value = 'all'
}
</script>

<template>
  <AppFrame active="services" :preview-mode="previewMode">
    <div class="sample-head">
      <div>
        <h1>服务列表</h1>
        <p>单层配置模型：去掉模板层，新建即生成草稿实例，点击任意行进入配置页。</p>
      </div>
      <div class="sample-head-actions">
        <button type="button" class="sample-btn primary" @click="openModal">+ 新建服务</button>
      </div>
    </div>

    <div class="sample-stats">
      <div class="sample-stat-card">
        <span class="sample-stat-label">全部服务</span>
        <span class="sample-stat-value">{{ demoStore.services.length }}</span>
      </div>
      <div class="sample-stat-card">
        <span class="sample-stat-label">已发布（可绑定渠道）</span>
        <span class="sample-stat-value is-success">{{ publishedCount }}</span>
      </div>
      <div class="sample-stat-card">
        <span class="sample-stat-label">未发布草稿</span>
        <span class="sample-stat-value">{{ draftCount }}</span>
      </div>
    </div>

    <div class="sample-toolbar">
      <div class="sample-search-box">
        <svg class="sample-search-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
          <circle cx="7.2" cy="7.2" r="4.6" />
          <path d="m10.8 10.8 2.8 2.8" />
        </svg>
        <input v-model="query" placeholder="搜索服务名称、ID 或描述" class="sample-input" />
      </div>
      <select v-model="status" class="sample-select" aria-label="按发布状态筛选">
        <option value="all">全部状态</option>
        <option value="published">已发布</option>
        <option value="draft">未发布草稿</option>
      </select>
      <button v-if="query || status !== 'all'" type="button" class="sample-btn ghost" @click="resetFilters">
        清空筛选
      </button>
      <span class="sample-toolbar-meta">显示 {{ filtered.length }} / {{ demoStore.services.length }} 项</span>
    </div>

    <div class="sample-table-wrap">
      <table v-if="filtered.length" class="sample-table">
        <thead>
          <tr>
            <th>名称 / ID</th>
            <th>描述</th>
            <th>发布状态</th>
            <th>更新时间</th>
            <th style="text-align: right">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in filtered" :key="item.id">
            <td>
              <RouterLink :to="`/services/${item.id}`" class="sample-link">{{ item.name }}</RouterLink>
              <div class="sample-sub">{{ item.id }}</div>
            </td>
            <td>{{ item.description }}</td>
            <td>
              <span :class="['sample-tag', item.status]">{{ item.status === 'published' ? '已发布' : '未发布' }}</span>
            </td>
            <td class="sample-muted-text">{{ item.updatedAt }}</td>
            <td style="text-align: right">
              <RouterLink :to="`/services/${item.id}`" class="sample-btn sm" style="text-decoration: none">进入配置</RouterLink>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-else class="sample-empty">
        <div>未找到符合条件的服务实例</div>
        <button type="button" class="sample-btn sm" @click="resetFilters">重置筛选条件</button>
      </div>
    </div>

    <div v-if="modalOpen" class="sample-modal-backdrop" role="presentation" @click.self="modalOpen = false">
      <div class="sample-modal" role="dialog" aria-modal="true" aria-label="新建服务">
        <div class="sample-modal-head">
          <h2>新建服务</h2>
          <button type="button" class="sample-modal-close" aria-label="关闭弹窗" @click="modalOpen = false">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>
        <form style="display: flex; flex-direction: column; gap: 14px" @submit.prevent="handleCreate">
          <label class="sample-field">
            <span>服务名称<span class="sample-field-req">*</span></span>
            <input
              v-model="newName"
              :class="['sample-input', { 'is-invalid': !!nameError }]"
              placeholder="例如：订单售后助手"
              @input="nameError = ''"
            />
            <span v-if="nameError" class="sample-field-error">{{ nameError }}</span>
          </label>
          <label class="sample-field">
            <span>服务描述（选填）</span>
            <textarea v-model="newDesc" class="sample-textarea" rows="3" placeholder="简要说明服务用途与调试范围" />
          </label>
          <div class="sample-modal-foot">
            <button type="button" class="sample-btn" @click="modalOpen = false">取消</button>
            <button type="submit" class="sample-btn primary">创建并进入配置</button>
          </div>
        </form>
      </div>
    </div>
  </AppFrame>
</template>
