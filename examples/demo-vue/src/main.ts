import { createApp } from 'vue'
import { createRouter, createWebHashHistory, createWebHistory } from 'vue-router'
import App from './App.vue'
import ServicesListPage from './pages/ServicesListPage.vue'
import ServiceDetailPage from './pages/ServiceDetailPage.vue'
import ChannelsPage from './pages/ChannelsPage.vue'
import './styles.css'

// http(s) 用干净 History 路由；file:// 双击单 HTML 自动切换 Hash 路由
const isHttp = /^https?:$/.test(location.protocol)
const router = createRouter({
  history: isHttp ? createWebHistory() : createWebHashHistory(),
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
