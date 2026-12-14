<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import AppFrame from './AppFrame.vue'
import { addChannel, demoStore, rebindChannel, type DemoChannel } from './store'

defineProps<{ previewMode?: boolean }>()

const published = computed(() => demoStore.services.filter(s => s.status === 'published'))
const offlineBindings = computed(() =>
  demoStore.channels.filter(ch => {
    const svc = demoStore.services.find(s => s.id === ch.serviceId)
    return !svc || svc.status !== 'published'
  }),
)

const modalOpen = ref(false)
const newName = ref('')
const newType = ref<DemoChannel['type']>('WebSocket')
const newServiceId = ref('')
const formError = ref('')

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
  newType.value = 'WebSocket'
  newServiceId.value = published.value[0]?.id ?? ''
  formError.value = ''
  modalOpen.value = true
}

function handleCreateChannel() {
  if (!newName.value.trim()) {
    formError.value = '请输入渠道名称'
    return
  }
  if (!newServiceId.value) {
    formError.value = '暂无已发布服务，请先发布一个服务后再绑定'
    return
  }
  addChannel(newName.value, newType.value, newServiceId.value)
  modalOpen.value = false
}

function boundServiceOf(serviceId: string) {
  return demoStore.services.find(s => s.id === serviceId)
}

function isTargetOffline(serviceId: string) {
  const bound = boundServiceOf(serviceId)
  return !bound || bound.status !== 'published'
}
</script>

<template>
  <AppFrame active="channels" :preview-mode="previewMode">
    <div class="sample-head">
      <div>
        <h1>渠道账号</h1>
        <p>新增或改绑渠道仅可选「已发布」服务；已绑定目标下线时保留原关系并给出异常提示。</p>
      </div>
      <div class="sample-head-actions">
        <button type="button" class="sample-btn primary" @click="openModal">+ 新建渠道</button>
      </div>
    </div>

    <div v-if="offlineBindings.length" class="sample-alert warn" role="alert">
      <div class="sample-alert-body">
        <span>
          有 {{ offlineBindings.length }} 个渠道绑定的目标服务已下线，系统已保留原绑定关系，请重新发布该服务或改绑其他已发布服务。
        </span>
      </div>
    </div>

    <div class="sample-table-wrap">
      <table class="sample-table">
        <thead>
          <tr>
            <th>渠道名称</th>
            <th>接入类型</th>
            <th>绑定服务（仅已发布可选）</th>
            <th>绑定状态</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="ch in demoStore.channels" :key="ch.id" :class="{ 'is-row-warn': isTargetOffline(ch.serviceId) }">
            <td>
              <strong>{{ ch.name }}</strong>
              <div class="sample-sub">{{ ch.id }}</div>
            </td>
            <td>
              <span class="sample-pill-type">{{ ch.type }}</span>
            </td>
            <td>
              <div class="sample-channel-cell">
                <select
                  class="sample-select"
                  :aria-label="`${ch.name} 绑定服务`"
                  :value="ch.serviceId"
                  @change="rebindChannel(ch.id, ($event.target as HTMLSelectElement).value)"
                >
                  <option v-for="svc in demoStore.services" :key="svc.id" :value="svc.id" :disabled="svc.status !== 'published'">
                    {{ svc.name }}{{ svc.status !== 'published' ? '（未发布，不可选）' : '' }}
                  </option>
                </select>
                <RouterLink
                  v-if="isTargetOffline(ch.serviceId) && boundServiceOf(ch.serviceId)"
                  :to="`/services/${ch.serviceId}`"
                  class="sample-link"
                  style="font-size: 12px"
                >
                  去重新发布
                </RouterLink>
              </div>
            </td>
            <td>
              <span v-if="isTargetOffline(ch.serviceId)" class="sample-tag warn">目标已下线 · 保留原绑定</span>
              <span v-else class="sample-tag published">生效中</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <p class="sample-muted-text" style="margin-top: 12px">
      当前可绑定已发布服务：{{ published.length }} 个（未发布草稿在下拉中自动置灰）
    </p>

    <div v-if="modalOpen" class="sample-modal-backdrop" role="presentation" @click.self="modalOpen = false">
      <div class="sample-modal" role="dialog" aria-modal="true" aria-label="新建渠道账号">
        <div class="sample-modal-head">
          <h2>新建渠道账号</h2>
          <button type="button" class="sample-modal-close" aria-label="关闭弹窗" @click="modalOpen = false">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>
        <form style="display: flex; flex-direction: column; gap: 14px" @submit.prevent="handleCreateChannel">
          <label class="sample-field">
            <span>渠道名称<span class="sample-field-req">*</span></span>
            <input
              v-model="newName"
              :class="['sample-input', { 'is-invalid': !!formError && !newName.trim() }]"
              placeholder="例如：App 帮助中心"
              @input="formError = ''"
            />
          </label>
          <label class="sample-field">
            <span>接入类型</span>
            <select v-model="newType" class="sample-select">
              <option value="WebSocket">WebSocket</option>
              <option value="飞书">飞书</option>
              <option value="Webhook">Webhook</option>
            </select>
          </label>
          <label class="sample-field">
            <span>绑定服务（仅已发布可选）<span class="sample-field-req">*</span></span>
            <select v-model="newServiceId" class="sample-select" @change="formError = ''">
              <option v-if="published.length === 0" value="">暂无已发布服务</option>
              <option v-for="svc in demoStore.services" :key="svc.id" :value="svc.id" :disabled="svc.status !== 'published'">
                {{ svc.name }}{{ svc.status !== 'published' ? '（未发布，不可选）' : '' }}
              </option>
            </select>
            <span v-if="formError" class="sample-field-error">{{ formError }}</span>
          </label>
          <div class="sample-modal-foot">
            <button type="button" class="sample-btn" @click="modalOpen = false">取消</button>
            <button type="submit" class="sample-btn primary" :disabled="published.length === 0">确认创建</button>
          </div>
        </form>
      </div>
    </div>
  </AppFrame>
</template>
