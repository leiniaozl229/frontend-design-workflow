import { createApp } from 'vue'
import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router'
import App from './App.vue'
import ServicesListPage from './pages/ServicesListPage.vue'
import ServiceDetailPage from './pages/ServiceDetailPage.vue'
import ChannelsPage from './pages/ChannelsPage.vue'
import './styles.css'

// 普通 http(s) SPA 用干净 History 路由；单 HTML（demo 模式或 file://）用 Hash 路由，确保双击打开和任意静态目录托管都不 404
const useBrowserHistory = import.meta.env.MODE !== 'demo' && /^https?:$/.test(location.protocol)
const router = createRouter({
  history: useBrowserHistory ? createWebHistory() : createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/services' },
    { path: '/design-overview', component: () => import('./pages/DesignOverview.vue') },
    { path: '/services', component: ServicesListPage },
    { path: '/services/:id', component: ServiceDetailPage },
    { path: '/channels', component: ChannelsPage },
    { path: '/:pathMatch(.*)*', redirect: '/services' },
  ],
})

createApp(App).use(router).mount('#app')
