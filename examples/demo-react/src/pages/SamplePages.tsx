import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

export interface DemoService {
  id: string
  name: string
  description: string
  status: 'published' | 'draft'
  updatedAt: string
}

const initialServices: DemoService[] = [
  { id: 'svc-prod', name: '客服助手 · 生产', description: '已发布并接入对外渠道', status: 'published', updatedAt: '2026-12-14 14:20' },
  { id: 'svc-alpha', name: '知识问答 · 草稿', description: '正在调试提示词与检索参数', status: 'draft', updatedAt: '2026-12-14 16:05' },
  { id: 'svc-analytics', name: '数据看板分析', description: '已发布，供内部报表查询使用', status: 'published', updatedAt: '2026-12-13 19:40' },
]

// 内存演示状态（刷新重置）
const store = {
  services: [...initialServices],
  channels: [
    { id: 'ch-1', name: '官网在线客服', type: 'WebSocket', serviceId: 'svc-prod' },
    { id: 'ch-2', name: '内部飞书机器人', type: '飞书', serviceId: 'svc-analytics' },
  ],
}

export function AppFrame({ active, children }: { active: 'services' | 'channels'; children: React.ReactNode }) {
  return (
    <div className="sample-app">
      <header className="sample-topnav">
        <span className="sample-brand">DemoConsole</span>
        <span className="sample-badge">示例业务页 · 真实可交互</span>
      </header>
      <div className="sample-body">
        <nav className="sample-sidebar">
          <Link to="/services" className={active === 'services' ? 'is-active' : ''}>服务列表</Link>
          <Link to="/channels" className={active === 'channels' ? 'is-active' : ''}>渠道账号</Link>
        </nav>
        <main className="sample-main">{children}</main>
      </div>
    </div>
  )
}

export function ServicesListPage() {
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'all' | 'published' | 'draft'>('all')
  const [rows, setRows] = useState<DemoService[]>(() => [...store.services])

  const filtered = rows.filter(item => {
    if (status !== 'all' && item.status !== status) return false
    if (query.trim() && !`${item.name} ${item.id}`.toLowerCase().includes(query.trim().toLowerCase())) return false
    return true
  })

  const createService = () => {
    const id = `svc-${Date.now().toString(36).slice(-4)}`
    const created: DemoService = {
      id,
      name: `新建服务 ${rows.length + 1}`,
      description: '草稿状态，可直接配置并发布',
      status: 'draft',
      updatedAt: '刚刚',
    }
    store.services = [created, ...store.services]
    setRows([...store.services])
    navigate(`/services/${id}`)
  }

  return (
    <AppFrame active="services">
      <div className="sample-head">
        <div>
          <h1>服务列表</h1>
          <p>单层配置模型：新建即生成草稿实例，点击任意行进入配置页。</p>
        </div>
        <button type="button" className="sample-btn primary" onClick={createService}>+ 新建服务</button>
      </div>

      <div className="sample-toolbar">
        <input
          value={query}
          onChange={e => setQuery(e.target.value)}
          placeholder="搜索服务名称或 ID"
          className="sample-input"
        />
        <select value={status} onChange={e => setStatus(e.target.value as 'all' | 'published' | 'draft')} className="sample-select">
          <option value="all">全部状态</option>
          <option value="published">已发布</option>
          <option value="draft">未发布草稿</option>
        </select>
      </div>

      <table className="sample-table">
        <thead>
          <tr>
            <th>名称 / ID</th>
            <th>描述</th>
            <th>发布状态</th>
            <th>更新时间</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map(item => (
            <tr key={item.id}>
              <td>
                <Link to={`/services/${item.id}`} className="sample-link">{item.name}</Link>
                <div className="sample-sub">{item.id}</div>
              </td>
              <td>{item.description}</td>
              <td>
                <span className={`sample-tag ${item.status}`}>
                  {item.status === 'published' ? '已发布' : '未发布'}
                </span>
              </td>
              <td>{item.updatedAt}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </AppFrame>
  )
}

export function ServiceDetailPage({ serviceId, previewSaveState }: { serviceId?: string; previewSaveState?: 'error' } = {}) {
  const params = useParams<{ id: string }>()
  const [sp] = useSearchParams()
  const id = serviceId ?? params.id ?? 'svc-alpha'
  const found = store.services.find(s => s.id === id) ?? store.services[0]

  const [name, setName] = useState(found.name)
  const [desc, setDesc] = useState(found.description)
  const [published, setPublished] = useState(found.status === 'published')
  const [saveState, setSaveState] = useState<'saved' | 'error'>(
    previewSaveState ?? (sp.get('previewSaveState') === 'error' ? 'error' : 'saved'),
  )

  const handleEdit = (nextName: string, nextDesc: string) => {
    setName(nextName)
    setDesc(nextDesc)
    found.name = nextName
    found.description = nextDesc
    found.updatedAt = '刚刚'
    setSaveState('saved')
  }

  const togglePublish = () => {
    const next = !published
    setPublished(next)
    found.status = next ? 'published' : 'draft'
  }

  return (
    <AppFrame active="services">
      <div className="sample-head">
        <div>
          <Link to="/services" className="sample-back">← 返回服务列表</Link>
          <h1>{name}</h1>
          <span className={`sample-tag ${published ? 'published' : 'draft'}`}>
            {published ? '已发布 · 线上生效中' : '未发布 · 仅可调试'}
          </span>
        </div>
        <button type="button" className="sample-btn primary" onClick={togglePublish}>
          {published ? '下线服务' : '发布到线上'}
        </button>
      </div>

      {saveState === 'error' ? (
        <div className="sample-alert error">
          <span>草稿自动保存失败（模拟网络超时）。已保留当前输入，上次保存的草稿不受影响。</span>
          <button type="button" className="sample-btn" onClick={() => setSaveState('saved')}>重试保存</button>
        </div>
      ) : (
        <div className="sample-alert info">草稿改动自动保存 · 当前状态：已保存</div>
      )}

      <div className="sample-card">
        <label className="sample-field">
          <span>服务名称</span>
          <input className="sample-input" value={name} onChange={e => handleEdit(e.target.value, desc)} />
        </label>
        <label className="sample-field">
          <span>描述</span>
          <textarea className="sample-textarea" rows={3} value={desc} onChange={e => handleEdit(name, e.target.value)} />
        </label>
      </div>
    </AppFrame>
  )
}

export function ChannelsPage() {
  const [channels, setChannels] = useState(() => [...store.channels])
  const published = store.services.filter(s => s.status === 'published')

  const rebind = (channelId: string, nextServiceId: string) => {
    store.channels = store.channels.map(ch => (ch.id === channelId ? { ...ch, serviceId: nextServiceId } : ch))
    setChannels([...store.channels])
  }

  return (
    <AppFrame active="channels">
      <div className="sample-head">
        <div>
          <h1>渠道账号</h1>
          <p>绑定对象仅可选「已发布」服务；未发布草稿自动禁用。</p>
        </div>
      </div>

      <table className="sample-table">
        <thead>
          <tr>
            <th>渠道名称</th>
            <th>类型</th>
            <th>绑定服务（仅已发布可选）</th>
          </tr>
        </thead>
        <tbody>
          {channels.map(ch => (
            <tr key={ch.id}>
              <td><strong>{ch.name}</strong></td>
              <td>{ch.type}</td>
              <td>
                <select
                  className="sample-select"
                  value={ch.serviceId}
                  onChange={e => rebind(ch.id, e.target.value)}
                >
                  {store.services.map(svc => (
                    <option key={svc.id} value={svc.id} disabled={svc.status !== 'published'}>
                      {svc.name}{svc.status !== 'published' ? '（未发布，不可选）' : ''}
                    </option>
                  ))}
                </select>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="sample-sub" style={{ marginTop: 12 }}>当前可绑定已发布服务：{published.length} 个</p>
    </AppFrame>
  )
}
