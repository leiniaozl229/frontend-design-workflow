import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, createHashRouter, RouterProvider } from 'react-router-dom'
import App from './App'
import './styles.css'

// 普通 http(s) SPA 用干净 BrowserRouter；单 HTML（demo 模式或 file://）用 HashRouter，确保双击打开和任意静态目录托管都不 404
const useBrowserHistory = import.meta.env.MODE !== 'demo' && /^https?:$/.test(location.protocol)
const createRouter = useBrowserHistory ? createBrowserRouter : createHashRouter
const router = createRouter([{ path: '*', element: <App /> }])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
