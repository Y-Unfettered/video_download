<template>
  <div class="app-shell">
    <el-container class="layout-root">
      <el-aside width="200px" class="sidebar">
        <div class="logo">
          <svg class="logo-icon" viewBox="0 0 100 100" width="32" height="32" aria-hidden="true">
            <circle cx="50" cy="50" r="45" fill="#409eff" />
            <path d="M30 35 L70 35 L70 65 L30 65 Z" fill="white" />
            <polygon points="45,42 45,58 60,50" fill="#409eff" />
            <circle cx="72" cy="30" r="8" fill="#ff6b6b" />
          </svg>
          <span>CatCatch</span>
        </div>

        <el-menu :default-active="currentRoute" router class="sidebar-menu">
          <el-menu-item index="/">
            <el-icon><Monitor /></el-icon>
            <span>内嵌浏览器</span>
          </el-menu-item>
          <el-menu-item index="/parser">
            <el-icon><VideoPlay /></el-icon>
            <span>M3U8 解析</span>
          </el-menu-item>
          <el-menu-item index="/downloads">
            <el-icon><Download /></el-icon>
            <span>下载管理</span>
          </el-menu-item>
          <el-menu-item index="/settings">
            <el-icon><Setting /></el-icon>
            <span>设置</span>
          </el-menu-item>
        </el-menu>
      </el-aside>

      <el-container class="content-shell">
        <el-header class="header">
          <div class="header-left">
            <h2>{{ pageTitle }}</h2>
          </div>

          <div class="header-right">
            <el-tag :type="captureEnabled ? 'success' : 'info'">
              {{ captureEnabled ? '抓包已启用' : '抓包已暂停' }}
            </el-tag>
            <el-button
              :type="captureEnabled ? 'danger' : 'primary'"
              size="small"
              @click="toggleCapture"
            >
              {{ captureEnabled ? '暂停抓包' : '恢复抓包' }}
            </el-button>
          </div>
        </el-header>

        <el-main class="main-content">
          <router-view />
        </el-main>

        <el-footer class="footer">
          <div class="footer-info">
            <span>CatCatch Desktop v1.0.0</span>
            <span>|</span>
            <span>下载速度: {{ downloadSpeed.toFixed(0) }} KB/s</span>
            <span>|</span>
            <span>下载中: {{ downloadingCount }}</span>
          </div>
        </el-footer>
      </el-container>
    </el-container>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'

const route = useRoute()
const captureEnabled = ref(true)
const downloadSpeed = ref(0)
const downloadingCount = ref(0)

const currentRoute = computed(() => route.path)

const pageTitle = computed(() => {
  const titles: Record<string, string> = {
    '/': '内嵌浏览器抓包',
    '/parser': 'M3U8 解析器',
    '/downloads': '下载管理',
    '/settings': '设置'
  }
  return titles[route.path] || 'CatCatch Desktop'
})

const refreshCaptureStatus = async () => {
  const status = await window.electronAPI.browser.getCaptureStatus()
  captureEnabled.value = status.enabled
}

const toggleCapture = async () => {
  const result = await window.electronAPI.browser.setCaptureEnabled(!captureEnabled.value)
  if (result.success) {
    captureEnabled.value = result.enabled
    ElMessage.success(result.enabled ? '抓包已启用' : '抓包已暂停')
  }
}

onMounted(async () => {
  await refreshCaptureStatus()

  window.electronAPI.download.onProgress((data) => {
    downloadSpeed.value = data.speed || 0
    if (typeof data.completedSegments === 'number' && typeof data.totalSegments === 'number') {
      downloadingCount.value = data.totalSegments > data.completedSegments ? 1 : 0
    }
  })

  window.electronAPI.download.onComplete(() => {
    downloadSpeed.value = 0
    downloadingCount.value = 0
  })

  window.electronAPI.download.onError(() => {
    downloadSpeed.value = 0
    downloadingCount.value = 0
  })
})
</script>

<style scoped>
.app-shell {
  width: 100%;
  height: 100%;
}

.layout-root {
  height: 100%;
}

.sidebar {
  background: #304156;
  color: #fff;
}

.logo {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 20px;
}

.logo-icon {
  flex-shrink: 0;
}

.logo span {
  font-size: 18px;
  font-weight: 700;
}

.sidebar-menu {
  background: #304156;
  border-right: none;
}

.content-shell {
  height: 100%;
  min-width: 0;
}

.header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 20px;
  background: #fff;
  border-bottom: 1px solid #e6e6e6;
}

.header h2 {
  margin: 0;
  color: #303133;
  font-size: 18px;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.main-content {
  flex: 1;
  min-height: 0;
  padding: 20px;
  overflow: auto;
  background: #f5f7fa;
}

.footer {
  padding: 10px 20px;
  background: #fff;
  border-top: 1px solid #e6e6e6;
}

.footer-info {
  display: flex;
  gap: 15px;
  color: #909399;
  font-size: 12px;
}
</style>
