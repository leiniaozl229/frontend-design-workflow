import { reactive } from 'vue'

export interface DemoService {
  id: string
  name: string
  description: string
  status: 'published' | 'draft'
  updatedAt: string
}

export const demoStore = reactive({
  services: [
    { id: 'svc-prod', name: '客服助手 · 生产', description: '已发布并接入对外渠道', status: 'published', updatedAt: '2026-12-14 14:20' },
    { id: 'svc-alpha', name: '知识问答 · 草稿', description: '正在调试提示词与检索参数', status: 'draft', updatedAt: '2026-12-14 16:05' },
    { id: 'svc-analytics', name: '数据看板分析', description: '已发布，供内部报表查询使用', status: 'published', updatedAt: '2026-12-13 19:40' },
  ] as DemoService[],
  channels: [
    { id: 'ch-1', name: '官网在线客服', type: 'WebSocket', serviceId: 'svc-prod' },
    { id: 'ch-2', name: '内部飞书机器人', type: '飞书', serviceId: 'svc-analytics' },
  ],
})
