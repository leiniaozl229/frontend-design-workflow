import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, createHashRouter, RouterProvider } from 'react-router-dom'
import App from './App'
import './styles.css'

// http(s) 用干净 BrowserRouter；file:// 双击单 HTML 自动切换 HashRouter
const isHttp = /^https?:$/.test(location.protocol)
const createRouter = isHttp ? createBrowserRouter : createHashRouter
const router = createRouter([{ path: '*', element: <App /> }])

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
)
