import { createRouter, createWebHashHistory } from 'vue-router'
import Home from '../views/Home.vue'
import Parser from '../views/Parser.vue'
import Downloads from '../views/Downloads.vue'
import Settings from '../views/Settings.vue'

const routes = [
  {
    path: '/',
    name: 'Home',
    component: Home
  },
  {
    path: '/parser',
    name: 'Parser',
    component: Parser
  },
  {
    path: '/downloads',
    name: 'Downloads',
    component: Downloads
  },
  {
    path: '/settings',
    name: 'Settings',
    component: Settings
  }
]

const router = createRouter({
  history: createWebHashHistory(),
  routes
})

export default router
