import { useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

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

interface StoreSnapshot {
  services: DemoService[]
  channels: DemoChannel[]
  toast: string | null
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

function makeInitialSnapshot(): StoreSnapshot {
  return {
    services: INITIAL_SERVICES.map(s => ({ ...s })),
    channels: INITIAL_CHANNELS.map(c => ({ ...c })),
    toast: null,
  }
}

let snapshot: StoreSnapshot = makeInitialSnapshot()
let toastTimer: number | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot() {
  return snapshot
}

function showToast(message: string) {
  snapshot = { ...snapshot, toast: message }
  emit()
  if (toastTimer !== null) window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toastTimer = null
    snapshot = { ...snapshot, toast: null }
    emit()
  }, 2400)
}

function updateService(id: string, patch: Partial<DemoService>) {
  snapshot = {
    ...snapshot,
    services: snapshot.services.map(s => (s.id === id ? { ...s, ...patch } : s)),
  }
  emit()
}

function addService(name: string, description: string): DemoService {
  const created: DemoService = {
    id: `svc-${Date.now().toString(36).slice(-4)}`,
    name: name.trim(),
    description: description.trim() || '草稿状态，可直接配置并发布',
    status: 'draft',
    updatedAt: '刚刚',
  }
  snapshot = { ...snapshot, services: [created, ...snapshot.services] }
  emit()
  showToast(`已创建草稿服务「${created.name}」`)
  return created
}

function addChannel(name: string, type: DemoChannel['type'], serviceId: string) {
  const created: DemoChannel = {
    id: `ch-${Date.now().toString(36).slice(-4)}`,
    name: name.trim(),
    type,
    serviceId,
  }
  snapshot = { ...snapshot, channels: [created, ...snapshot.channels] }
  emit()
  showToast(`已新建渠道「${created.name}」`)
}

function rebindChannel(channelId: string, nextServiceId: string) {
  const target = snapshot.services.find(s => s.id === nextServiceId)
  snapshot = {
    ...snapshot,
    channels: snapshot.channels.map(ch => (ch.id === channelId ? { ...ch, serviceId: nextServiceId } : ch)),
  }
  emit()
  if (target) showToast(`已改绑至「${target.name}」`)
}

function resetDemoStore() {
  snapshot = makeInitialSnapshot()
  emit()
  showToast('已恢复初始演示数据')
}

function useDemoStore() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

function BrandMark() {
  return (
    <span className="sample-brand-mark" aria-hidden="true">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M3 5.5 8 2.5l5 3v5L8 13.5l-5-3v-5Z" />
        <path d="M8 2.5v11" />
      </svg>
    </span>
  )
}

function ServicesNavIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.2" y="2.5" width="11.6" height="4.2" rx="1.2" />
      <rect x="2.2" y="9.3" width="11.6" height="4.2" rx="1.2" />
      <circle cx="5" cy="4.6" r="0.6" fill="currentColor" />
      <circle cx="5" cy="11.4" r="0.6" fill="currentColor" />
    </svg>
  )
}

function ChannelsNavIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6.2 9.8 9.8 6.2" />
      <path d="M7.5 4.2 8.7 3a2.6 2.6 0 0 1 3.7 3.7L11.2 7.9" />
      <path d="M8.5 11.8 7.3 13a2.6 2.6 0 0 1-3.7-3.7l1.2-1.2" />
    </svg>
  )
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div
      className="sample-modal-backdrop"
      role="presentation"
      onClick={e => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="sample-modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sample-modal-head">
          <h2>{title}</h2>
          <button type="button" className="sample-modal-close" aria-label="关闭弹窗" onClick={onClose}>
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
              <path d="M4 4l8 8M12 4l-8 8" />
            </svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function AppFrame({
  active,
  previewMode = false,
  children,
}: {
  active: 'services' | 'channels'
  previewMode?: boolean
  children: ReactNode
}) {
  const { toast } = useDemoStore()
  return (
    <div className="sample-app">
      <header className="sample-topnav">
        <Link to="/services" className="sample-brand">
          <BrandMark />
          <span>DemoConsole</span>
        </Link>
        <div className="sample-topnav-right">
          <span className="sample-badge">示例业务页 · React</span>
          {!previewMode && (
            <button type="button" className="sample-btn ghost" onClick={resetDemoStore}>
              重置演示数据
            </button>
          )}
        </div>
      </header>
      <div className="sample-body">
        <nav className="sample-sidebar" aria-label="控制台导航">
          <span className="sample-sidebar-label">控制台</span>
          <Link to="/services" className={active === 'services' ? 'is-active' : ''}>
            <ServicesNavIcon />
            <span>服务列表</span>
          </Link>
          <Link to="/channels" className={active === 'channels' ? 'is-active' : ''}>
            <ChannelsNavIcon />
            <span>渠道账号</span>
          </Link>
        </nav>
        <main className="sample-main">{children}</main>
      </div>
      {!previewMode && toast && (
        <div className="sample-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  )
}

export function ServicesListPage({ previewMode = false }: { previewMode?: boolean } = {}) {
  const navigate = useNavigate()
  const { services } = useDemoStore()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'all' | 'published' | 'draft'>('all')
  const [modalOpen, setModalOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [newDesc, setNewDesc] = useState('')
  const [nameError, setNameError] = useState('')

  const publishedCount = services.filter(s => s.status === 'published').length
  const draftCount = services.length - publishedCount

  const filtered = services.filter(item => {
    if (status !== 'all' && item.status !== status) return false
    if (query.trim() && !`${item.name} ${item.id} ${item.description}`.toLowerCase().includes(query.trim().toLowerCase())) {
      return false
    }
    return true
  })

  const openModal = () => {
    setNewName('')
    setNewDesc('')
    setNameError('')
    setModalOpen(true)
  }

  const handleCreate = (event: FormEvent) => {
    event.preventDefault()
    if (!newName.trim()) {
      setNameError('请输入服务名称')
      return
    }
    const created = addService(newName, newDesc)
    setModalOpen(false)
    navigate(`/services/${created.id}`)
  }

  return (
    <AppFrame active="services" previewMode={previewMode}>
      <div className="sample-head">
        <div>
          <h1>服务列表</h1>
          <p>单层配置模型：去掉模板层，新建即生成草稿实例，点击任意行进入配置页。</p>
        </div>
        <div className="sample-head-actions">
          <button type="button" className="sample-btn primary" onClick={openModal}>+ 新建服务</button>
        </div>
      </div>

      <div className="sample-stats">
        <div className="sample-stat-card">
          <span className="sample-stat-label">全部服务</span>
          <span className="sample-stat-value">{services.length}</span>
        </div>
        <div className="sample-stat-card">
          <span className="sample-stat-label">已发布（可绑定渠道）</span>
          <span className="sample-stat-value is-success">{publishedCount}</span>
        </div>
        <div className="sample-stat-card">
          <span className="sample-stat-label">未发布草稿</span>
          <span className="sample-stat-value">{draftCount}</span>
        </div>
      </div>

      <div className="sample-toolbar">
        <div className="sample-search-box">
          <svg className="sample-search-icon" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
            <circle cx="7.2" cy="7.2" r="4.6" />
            <path d="m10.8 10.8 2.8 2.8" />
          </svg>
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="搜索服务名称、ID 或描述"
            className="sample-input"
          />
        </div>
        <select
          value={status}
          onChange={e => setStatus(e.target.value as 'all' | 'published' | 'draft')}
          className="sample-select"
          aria-label="按发布状态筛选"
        >
          <option value="all">全部状态</option>
          <option value="published">已发布</option>
          <option value="draft">未发布草稿</option>
        </select>
        {(query || status !== 'all') && (
          <button
            type="button"
            className="sample-btn ghost"
            onClick={() => {
              setQuery('')
              setStatus('all')
            }}
          >
            清空筛选
          </button>
        )}
        <span className="sample-toolbar-meta">显示 {filtered.length} / {services.length} 项</span>
      </div>

      <div className="sample-table-wrap">
        {filtered.length > 0 ? (
          <table className="sample-table">
            <thead>
              <tr>
                <th>名称 / ID</th>
                <th>描述</th>
                <th>发布状态</th>
                <th>更新时间</th>
                <th style={{ textAlign: 'right' }}>操作</th>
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
                  <td className="sample-muted-text">{item.updatedAt}</td>
                  <td style={{ textAlign: 'right' }}>
                    <Link to={`/services/${item.id}`} className="sample-btn sm" style={{ textDecoration: 'none' }}>
                      进入配置
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="sample-empty">
            <div>未找到符合条件的服务实例</div>
            <button
              type="button"
              className="sample-btn sm"
              onClick={() => {
                setQuery('')
                setStatus('all')
              }}
            >
              重置筛选条件
            </button>
          </div>
        )}
      </div>

      {modalOpen && (
        <Modal title="新建服务" onClose={() => setModalOpen(false)}>
          <form onSubmit={handleCreate} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <label className="sample-field">
              <span>服务名称<span className="sample-field-req">*</span></span>
              <input
                autoFocus
                className={`sample-input${nameError ? ' is-invalid' : ''}`}
                placeholder="例如：订单售后助手"
                value={newName}
                onChange={e => {
                  setNewName(e.target.value)
                  if (nameError) setNameError('')
                }}
              />
              {nameError && <span className="sample-field-error">{nameError}</span>}
            </label>
            <label className="sample-field">
              <span>服务描述（选填）</span>
              <textarea
                className="sample-textarea"
                rows={3}
                placeholder="简要说明服务用途与调试范围"
                value={newDesc}
                onChange={e => setNewDesc(e.target.value)}
              />
            </label>
            <div className="sample-modal-foot">
              <button type="button" className="sample-btn" onClick={() => setModalOpen(false)}>取消</button>
              <button type="submit" className="sample-btn primary">创建并进入配置</button>
            </div>
          </form>
        </Modal>
      )}
    </AppFrame>
  )
}

export function ServiceDetailPage({
  serviceId,
  previewSaveState,
  previewStatus,
}: {
  serviceId?: string
  previewSaveState?: 'error'
  previewStatus?: 'draft' | 'published'
} = {}) {
  const params = useParams<{ id: string }>()
  const [sp] = useSearchParams()
  const { services, channels } = useDemoStore()

  const id = serviceId ?? params.id ?? 'svc-alpha'
  const isCanvasPreview = Boolean(serviceId)
  const found = services.find(s => s.id === id) ?? services[0]
  const querySaveState = sp.get('previewSaveState') === 'error' ? 'error' : 'saved'
  const expectedSaveState: 'saved' | 'error' = previewSaveState ?? querySaveState

  const [name, setName] = useState(found.name)
  const [desc, setDesc] = useState(found.description)
  const [saveState, setSaveState] = useState<'saved' | 'error'>(expectedSaveState)

  // 修复路由 :id 或 ?previewSaveState 切换时组件复用导致状态不刷新的问题
  useEffect(() => {
    setName(found.name)
    setDesc(found.description)
  }, [found.id, found.name, found.description])

  useEffect(() => {
    setSaveState(expectedSaveState)
  }, [expectedSaveState, id])

  const effectiveStatus = previewStatus ?? found.status
  const published = effectiveStatus === 'published'
  const boundChannels = channels.filter(ch => ch.serviceId === found.id)

  const handleEdit = (nextName: string, nextDesc: string) => {
    setName(nextName)
    setDesc(nextDesc)
    // 保存失败态保留当前用户输入，等待点击「重试保存」再落盘
    if (saveState === 'error') return
    updateService(found.id, { name: nextName, description: nextDesc, updatedAt: '刚刚' })
  }

  const handleRetrySave = () => {
    updateService(found.id, { name: name.trim() || found.name, description: desc, updatedAt: '刚刚' })
    setSaveState('saved')
    showToast('草稿已重试保存成功')
  }

  const togglePublish = () => {
    const nextStatus = published ? 'draft' : 'published'
    updateService(found.id, { status: nextStatus, updatedAt: '刚刚' })
    if (nextStatus === 'published') {
      showToast(`「${found.name}」已发布到线上`)
    } else if (boundChannels.length > 0) {
      showToast(`已下线；${boundChannels.length} 个关联渠道将保留原关系并提示异常`)
    } else {
      showToast(`「${found.name}」已下线为草稿`)
    }
  }

  return (
    <AppFrame active="services" previewMode={isCanvasPreview}>
      <div className="sample-head">
        <div>
          <Link to="/services" className="sample-back">← 返回服务列表</Link>
          <div className="sample-head-title-row">
            <h1>{name || '未命名服务'}</h1>
            <span className={`sample-tag ${published ? 'published' : 'draft'}`}>
              {published ? '已发布 · 线上生效中' : '未发布 · 仅可调试'}
            </span>
          </div>
          <p className="sample-sub" style={{ marginTop: 4 }}>实例 ID：{found.id} · 最近更新：{found.updatedAt}</p>
        </div>
        <div className="sample-head-actions">
          {saveState !== 'error' && (
            <button type="button" className="sample-btn" onClick={() => setSaveState('error')}>
              模拟保存失败
            </button>
          )}
          <button
            type="button"
            className={`sample-btn ${published ? 'danger-outline' : 'primary'}`}
            onClick={togglePublish}
          >
            {published ? '下线服务' : '发布到线上'}
          </button>
        </div>
      </div>

      {saveState === 'error' ? (
        <div className="sample-alert error" role="alert">
          <div className="sample-alert-body">
            <span>草稿自动保存失败（模拟网络超时）。当前未保存输入已保留在表单中，上次已保存草稿不受影响。</span>
          </div>
          <div className="sample-alert-actions">
            <button type="button" className="sample-btn sm primary" onClick={handleRetrySave}>重试保存</button>
          </div>
        </div>
      ) : (
        <div className="sample-alert info">
          <div className="sample-alert-body">
            <span>草稿改动即时自动保存 · 当前状态：已保存（{found.updatedAt}）</span>
          </div>
        </div>
      )}

      {boundChannels.length > 0 && (
        <div className={`sample-alert ${published ? 'info' : 'warn'}`}>
          <div className="sample-alert-body">
            <span>
              {published
                ? `当前已接入 ${boundChannels.length} 个渠道（${boundChannels.map(c => c.name).join('、')}）。`
                : `该服务已下线，但仍关联 ${boundChannels.length} 个存量渠道（${boundChannels.map(c => c.name).join('、')}），渠道侧已保留原绑定并提示异常。`}
            </span>
          </div>
          <div className="sample-alert-actions">
            <Link to="/channels" className="sample-btn sm" style={{ textDecoration: 'none' }}>查看渠道绑定</Link>
          </div>
        </div>
      )}

      <div className="sample-card">
        <label className="sample-field">
          <span>服务名称</span>
          <input
            className="sample-input"
            value={name}
            onChange={e => handleEdit(e.target.value, desc)}
            placeholder="输入服务名称"
          />
        </label>
        <label className="sample-field">
          <span>描述与配置说明</span>
          <textarea
            className="sample-textarea"
            rows={4}
            value={desc}
            onChange={e => handleEdit(name, e.target.value)}
            placeholder="输入服务用途、提示词策略或检索说明"
          />
        </label>
        <div className="sample-card-foot">
          <span>发布与草稿分离：未发布前仅支持内部调试，发布后才可被渠道账号绑定。</span>
          <span>{saveState === 'error' ? '存在未同步改动' : '已与草稿同步'}</span>
        </div>
      </div>
    </AppFrame>
  )
}

export function ChannelsPage({ previewMode = false }: { previewMode?: boolean } = {}) {
  const { services, channels } = useDemoStore()
  const published = services.filter(s => s.status === 'published')
  const offlineBindings = channels.filter(ch => {
    const svc = services.find(s => s.id === ch.serviceId)
    return !svc || svc.status !== 'published'
  })

  const [modalOpen, setModalOpen] = useState(false)
  const [newName, setNewName] = useState('')
  const [newType, setNewType] = useState<DemoChannel['type']>('WebSocket')
  const [newServiceId, setNewServiceId] = useState('')
  const [formError, setFormError] = useState('')

  const openModal = () => {
    setNewName('')
    setNewType('WebSocket')
    setNewServiceId(published[0]?.id ?? '')
    setFormError('')
    setModalOpen(true)
  }

  const handleCreateChannel = (event: FormEvent) => {
    event.preventDefault()
    if (!newName.trim()) {
      setFormError('请输入渠道名称')
      return
    }
    if (!newServiceId) {
      setFormError('暂无已发布服务，请先发布一个服务后再绑定')
      return
    }
    addChannel(newName, newType, newServiceId)
    setModalOpen(false)
  }

  return (
    <AppFrame active="channels" previewMode={previewMode}>
      <div className="sample-head">
        <div>
          <h1>渠道账号</h1>
          <p>新增或改绑渠道仅可选「已发布」服务；已绑定目标下线时保留原关系并给出异常提示。</p>
        </div>
        <div className="sample-head-actions">
          <button type="button" className="sample-btn primary" onClick={openModal}>+ 新建渠道</button>
        </div>
      </div>

      {offlineBindings.length > 0 && (
        <div className="sample-alert warn" role="alert">
          <div className="sample-alert-body">
            <span>
              有 {offlineBindings.length} 个渠道绑定的目标服务已下线，系统已保留原绑定关系，请重新发布该服务或改绑其他已发布服务。
            </span>
          </div>
        </div>
      )}

      <div className="sample-table-wrap">
        <table className="sample-table">
          <thead>
            <tr>
              <th>渠道名称</th>
              <th>接入类型</th>
              <th>绑定服务（仅已发布可选）</th>
              <th>绑定状态</th>
            </tr>
          </thead>
          <tbody>
            {channels.map(ch => {
              const bound = services.find(s => s.id === ch.serviceId)
              const isTargetOffline = !bound || bound.status !== 'published'
              return (
                <tr key={ch.id} className={isTargetOffline ? 'is-row-warn' : ''}>
                  <td>
                    <strong>{ch.name}</strong>
                    <div className="sample-sub">{ch.id}</div>
                  </td>
                  <td>
                    <span className="sample-pill-type">{ch.type}</span>
                  </td>
                  <td>
                    <div className="sample-channel-cell">
                      <select
                        className="sample-select"
                        aria-label={`${ch.name} 绑定服务`}
                        value={ch.serviceId}
                        onChange={e => rebindChannel(ch.id, e.target.value)}
                      >
                        {services.map(svc => (
                          <option key={svc.id} value={svc.id} disabled={svc.status !== 'published'}>
                            {svc.name}{svc.status !== 'published' ? '（未发布，不可选）' : ''}
                          </option>
                        ))}
                      </select>
                      {isTargetOffline && bound && (
                        <Link to={`/services/${bound.id}`} className="sample-link" style={{ fontSize: 12 }}>
                          去重新发布
                        </Link>
                      )}
                    </div>
                  </td>
                  <td>
                    {isTargetOffline ? (
                      <span className="sample-tag warn">目标已下线 · 保留原绑定</span>
                    ) : (
                      <span className="sample-tag published">生效中</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <p className="sample-muted-text" style={{ marginTop: 12 }}>
        当前可绑定已发布服务：{published.length} 个（未发布草稿在下拉中自动置灰）
      </p>

      {modalOpen && (
        <Modal title="新建渠道账号" onClose={() => setModalOpen(false)}>
          <form onSubmit={handleCreateChannel} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <label className="sample-field">
              <span>渠道名称<span className="sample-field-req">*</span></span>
              <input
                autoFocus
                className={`sample-input${formError && !newName.trim() ? ' is-invalid' : ''}`}
                placeholder="例如：App 帮助中心"
                value={newName}
                onChange={e => {
                  setNewName(e.target.value)
                  if (formError) setFormError('')
                }}
              />
            </label>
            <label className="sample-field">
              <span>接入类型</span>
              <select
                className="sample-select"
                value={newType}
                onChange={e => setNewType(e.target.value as DemoChannel['type'])}
              >
                <option value="WebSocket">WebSocket</option>
                <option value="飞书">飞书</option>
                <option value="Webhook">Webhook</option>
              </select>
            </label>
            <label className="sample-field">
              <span>绑定服务（仅已发布可选）<span className="sample-field-req">*</span></span>
              <select
                className="sample-select"
                value={newServiceId}
                onChange={e => {
                  setNewServiceId(e.target.value)
                  if (formError) setFormError('')
                }}
              >
                {published.length === 0 && <option value="">暂无已发布服务</option>}
                {services.map(svc => (
                  <option key={svc.id} value={svc.id} disabled={svc.status !== 'published'}>
                    {svc.name}{svc.status !== 'published' ? '（未发布，不可选）' : ''}
                  </option>
                ))}
              </select>
              {formError && <span className="sample-field-error">{formError}</span>}
            </label>
            <div className="sample-modal-foot">
              <button type="button" className="sample-btn" onClick={() => setModalOpen(false)}>取消</button>
              <button type="submit" className="sample-btn primary" disabled={published.length === 0}>确认创建</button>
            </div>
          </form>
        </Modal>
      )}
    </AppFrame>
  )
}
