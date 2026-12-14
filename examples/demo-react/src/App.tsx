import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import DemoShell from './demo/DemoShell'
import { ChannelsPage, ServiceDetailPage, ServicesListPage } from './pages/SamplePages'

const DesignOverview = lazy(() => import('./pages/DesignOverview'))

export default function App() {
  return (
    <DemoShell>
      <Suspense fallback={<div style={{ padding: 24 }}>加载中…</div>}>
        <Routes>
          <Route path="/" element={<Navigate to="/services" replace />} />
          <Route path="/design-overview" element={<DesignOverview />} />
          <Route path="/services" element={<ServicesListPage />} />
          <Route path="/services/:id" element={<ServiceDetailPage />} />
          <Route path="/channels" element={<ChannelsPage />} />
          <Route path="*" element={<Navigate to="/services" replace />} />
        </Routes>
      </Suspense>
    </DemoShell>
  )
}
