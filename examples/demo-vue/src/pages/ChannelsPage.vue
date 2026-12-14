<script setup lang="ts">
import { computed } from 'vue'
import { demoStore } from './store'

const publishedCount = computed(() => demoStore.services.filter(s => s.status === 'published').length)
</script>

<template>
  <div class="sample-app">
    <header class="sample-topnav">
      <span class="sample-brand">DemoConsole</span>
      <span class="sample-badge">示例业务页 · Vue 3</span>
    </header>
    <div class="sample-body">
      <nav class="sample-sidebar">
        <RouterLink to="/services">服务列表</RouterLink>
        <RouterLink to="/channels" class="is-active">渠道账号</RouterLink>
      </nav>
      <main class="sample-main">
        <div class="sample-head">
          <div>
            <h1>渠道账号</h1>
            <p>绑定对象仅可选「已发布」服务；未发布草稿自动禁用。</p>
          </div>
        </div>

        <table class="sample-table">
          <thead>
            <tr>
              <th>渠道名称</th>
              <th>类型</th>
              <th>绑定服务（仅已发布可选）</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="ch in demoStore.channels" :key="ch.id">
              <td><strong>{{ ch.name }}</strong></td>
              <td>{{ ch.type }}</td>
              <td>
                <select v-model="ch.serviceId" class="sample-select">
                  <option v-for="svc in demoStore.services" :key="svc.id" :value="svc.id" :disabled="svc.status !== 'published'">
                    {{ svc.name }}{{ svc.status !== 'published' ? '（未发布，不可选）' : '' }}
                  </option>
                </select>
              </td>
            </tr>
          </tbody>
        </table>
        <p class="sample-sub" style="margin-top: 12px">当前可绑定已发布服务：{{ publishedCount }} 个</p>
      </main>
    </div>
  </div>
</template>
