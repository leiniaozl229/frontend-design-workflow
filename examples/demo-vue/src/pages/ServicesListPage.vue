<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { demoStore } from './store'

const router = useRouter()
const query = ref('')
const status = ref<'all' | 'published' | 'draft'>('all')

const filtered = computed(() =>
  demoStore.services.filter(item => {
    if (status.value !== 'all' && item.status !== status.value) return false
    if (query.value.trim() && !`${item.name} ${item.id}`.toLowerCase().includes(query.value.trim().toLowerCase())) return false
    return true
  }),
)

function createService() {
  const id = `svc-${Date.now().toString(36).slice(-4)}`
  demoStore.services.unshift({
    id,
    name: `新建服务 ${demoStore.services.length + 1}`,
    description: '草稿状态，可直接配置并发布',
    status: 'draft',
    updatedAt: '刚刚',
  })
  void router.push(`/services/${id}`)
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
            <h1>服务列表</h1>
            <p>单层配置模型：新建即生成草稿实例，点击任意行进入配置页。</p>
          </div>
          <button type="button" class="sample-btn primary" @click="createService">+ 新建服务</button>
        </div>

        <div class="sample-toolbar">
          <input v-model="query" placeholder="搜索服务名称或 ID" class="sample-input" />
          <select v-model="status" class="sample-select">
            <option value="all">全部状态</option>
            <option value="published">已发布</option>
            <option value="draft">未发布草稿</option>
          </select>
        </div>

        <table class="sample-table">
          <thead>
            <tr>
              <th>名称 / ID</th>
              <th>描述</th>
              <th>发布状态</th>
              <th>更新时间</th>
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
              <td>{{ item.updatedAt }}</td>
            </tr>
          </tbody>
        </table>
      </main>
    </div>
  </div>
</template>
