import { reactive } from 'vue'

export interface DemoService {
  id: string
  name: string
  description: string
  status: 'published' | 'draft'
  updatedAt: string
}

export interface DemoChannel {
  id: string
  name: string
  type: 'WebSocket' | '飞书' | 'Webhook'
  serviceId: string
}

const INITIAL_SERVICES: DemoService[] = [
  { id: 'svc-prod', name: '客服助手 · 生产', description: '已发布并接入对外渠道，支持多轮工单分流', status: 'published', updatedAt: '2026-12-14 14:20' },
  { id: 'svc-alpha', name: '知识问答 · 草稿', description: '正在调试提示词与检索参数，尚未对外发布', status: 'draft', updatedAt: '2026-12-14 16:05' },
  { id: 'svc-analytics', name: '数据看板分析', description: '已发布，供内部报表与经营周报查询使用', status: 'published', updatedAt: '2026-12-13 19:40' },
]

const INITIAL_CHANNELS: DemoChannel[] = [
  { id: 'ch-1', name: '官网在线客服', type: 'WebSocket', serviceId: 'svc-prod' },
  { id: 'ch-2', name: '内部飞书机器人', type: '飞书', serviceId: 'svc-analytics' },
]

let toastTimer: number | null = null

export const demoStore = reactive({
  services: INITIAL_SERVICES.map(s => ({ ...s })) as DemoService[],
  channels: INITIAL_CHANNELS.map(c => ({ ...c })) as DemoChannel[],
  toast: null as string | null,
})

export function showToast(message: string) {
  demoStore.toast = message
  if (toastTimer !== null) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toastTimer = null
    demoStore.toast = null
  }, 2400)
}

export function addService(name: string, description: string): DemoService {
  const created: DemoService = {
    id: `svc-${Date.now().toString(36).slice(-4)}`,
    name: name.trim(),
    description: description.trim() || '草稿状态，可直接配置并发布',
    status: 'draft',
    updatedAt: '刚刚',
  }
  demoStore.services.unshift(created)
  showToast(`已创建草稿服务「${created.name}」`)
  return created
}

export function addChannel(name: string, type: DemoChannel['type'], serviceId: string) {
  const created: DemoChannel = {
    id: `ch-${Date.now().toString(36).slice(-4)}`,
    name: name.trim(),
    type,
    serviceId,
  }
  demoStore.channels.unshift(created)
  showToast(`已新建渠道「${created.name}」`)
}

export function rebindChannel(channelId: string, nextServiceId: string) {
  const ch = demoStore.channels.find(item => item.id === channelId)
  const target = demoStore.services.find(item => item.id === nextServiceId)
  if (!ch) return
  ch.serviceId = nextServiceId
  if (target) showToast(`已改绑至「${target.name}」`)
}

export function resetDemoStore() {
  demoStore.services.splice(0, demoStore.services.length, ...INITIAL_SERVICES.map(s => ({ ...s })))
  demoStore.channels.splice(0, demoStore.channels.length, ...INITIAL_CHANNELS.map(c => ({ ...c })))
  showToast('已恢复初始演示数据')
}
