<template>
  <div class="browser-page">
    <div class="browser-toolbar">
      <el-button-group>
        <el-button :disabled="!canGoBack" @click="goBack">后退</el-button>
        <el-button :disabled="!canGoForward" @click="goForward">前进</el-button>
        <el-button @click="reloadPage">刷新</el-button>
      </el-button-group>

      <el-input
        v-model="addressInput"
        class="address-input"
        placeholder="输入网址，例如 https://www.douyin.com/"
        @keyup.enter="navigate"
      />

      <el-button type="primary" @click="navigate">打开</el-button>
    </div>

    <div class="browser-layout">
      <el-card class="browser-card">
        <template #header>
          <div class="card-header">
            <span>网页内容</span>
            <el-tag size="small" :type="isLoading ? 'warning' : 'success'">
              {{ isLoading ? '加载中' : '已完成' }}
            </el-tag>
          </div>
        </template>

        <webview
          ref="webviewRef"
          class="browser-webview"
          :src="currentUrl"
          :partition="browserPartition"
        />
      </el-card>

      <el-card class="resource-card">
        <template #header>
          <div class="card-header">
            <span>抓到的资源</span>
            <el-button size="small" @click="clearResources">清空</el-button>
          </div>
        </template>

        <div class="resource-filters">
          <el-select v-model="filterType" size="small" style="width: 120px">
            <el-option label="全部" value="all" />
            <el-option label="视频" value="video" />
            <el-option label="音频" value="audio" />
            <el-option label="M3U8" value="m3u8" />
            <el-option label="MPD" value="mpd" />
          </el-select>

          <el-input v-model="searchText" size="small" placeholder="搜索 URL" clearable />
        </div>

        <el-table :data="filteredResources" height="100%">
          <el-table-column prop="type" label="类型" width="90">
            <template #default="{ row }">
              <el-tag :type="getTypeTagType(row.type)" size="small">
                {{ row.type.toUpperCase() }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="host" label="域名" width="170" show-overflow-tooltip />
          <el-table-column prop="url" label="URL" show-overflow-tooltip />
          <el-table-column prop="source" label="来源" width="90">
            <template #default="{ row }">
              <el-tag size="small" :type="row.source === 'page' ? 'warning' : 'info'">
                {{ row.source === 'page' ? '页面' : '网络' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="170" fixed="right">
            <template #default="{ row }">
              <el-button
                v-if="row.type === 'm3u8' && !row.url.startsWith('blob:')"
                type="primary"
                size="small"
                @click="openParser(row)"
              >
                解析
              </el-button>
              <el-button type="success" size="small" @click="downloadResource(row)">
                下载
              </el-button>
              <el-button size="small" @click="copyUrl(row)">复制</el-button>
            </template>
          </el-table-column>
        </el-table>

        <el-empty
          v-if="resources.length === 0"
          description="在左侧内嵌浏览器中打开网页后，这里会显示网络请求和页面脚本发现的媒体资源。"
        />
      </el-card>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { useRouter } from 'vue-router'
import { buildCatCatchInjectionScript } from '../injected/catcatchDesktop'

type ResourceRow = {
  url: string
  type: 'video' | 'audio' | 'm3u8' | 'mpd'
  extension: string
  mimeType: string
  host: string
  timestamp: number
  headers?: Record<string, string>
  source: 'network' | 'page'
  referer?: string
}

const router = useRouter()
const injectedCaptureScript = buildCatCatchInjectionScript()

const browserPartition = 'persist:catcatch-browser'
const currentUrl = ref('https://www.douyin.com/jingxuan')
const addressInput = ref(currentUrl.value)
const isLoading = ref(false)
const canGoBack = ref(false)
const canGoForward = ref(false)
const filterType = ref('all')
const searchText = ref('')
const resources = ref<ResourceRow[]>([])
const webviewRef = ref<any>(null)

const filteredResources = computed(() => {
  let result = resources.value

  if (filterType.value !== 'all') {
    result = result.filter((item) => item.type === filterType.value)
  }

  if (searchText.value.trim()) {
    const keyword = searchText.value.trim().toLowerCase()
    result = result.filter((item) => item.url.toLowerCase().includes(keyword))
  }

  return result
})

const getTypeTagType = (type: string) => {
  const types: Record<string, string> = {
    video: 'primary',
    audio: 'warning',
    m3u8: 'success',
    mpd: 'info'
  }
  return types[type] || 'info'
}

const syncNavigationState = () => {
  const webview = webviewRef.value
  if (!webview) {
    return
  }

  addressInput.value = webview.getURL?.() || currentUrl.value
  canGoBack.value = webview.canGoBack?.() || false
  canGoForward.value = webview.canGoForward?.() || false
}

const classifyResource = (
  url: string,
  extensionHint = '',
  mimeHint = ''
): Pick<ResourceRow, 'type' | 'extension' | 'mimeType' | 'host'> => {
  let extension = extensionHint.toLowerCase()
  let mimeType = mimeHint.toLowerCase()
  let host = 'unknown'

  if (!extension) {
    try {
      const parsedUrl = new URL(url)
      host = parsedUrl.hostname || host
      const pathname = parsedUrl.pathname.toLowerCase()
      const lastDot = pathname.lastIndexOf('.')
      if (lastDot > -1) {
        extension = pathname.slice(lastDot + 1)
      } else {
        const queryMime = parsedUrl.searchParams.get('mime_type')?.toLowerCase()
        if (queryMime === 'video_mp4') {
          extension = 'mp4'
        }
        if (queryMime === 'audio_mp4') {
          extension = 'm4a'
        }
      }
    } catch {
      host = url.startsWith('blob:') ? 'blob' : host
    }
  } else {
    try {
      host = new URL(url).hostname || host
    } catch {
      host = url.startsWith('blob:') ? 'blob' : host
    }
  }

  if (!mimeType) {
    if (extension === 'm3u8') mimeType = 'application/x-mpegurl'
    if (extension === 'mpd') mimeType = 'application/dash+xml'
    if (extension === 'mp4') mimeType = 'video/mp4'
    if (extension === 'm4a') mimeType = 'audio/mp4'
    if (extension === 'mp3') mimeType = 'audio/mp3'
  }

  let type: ResourceRow['type'] = 'video'
  if (extension === 'm3u8' || mimeType.includes('mpegurl')) {
    type = 'm3u8'
  } else if (extension === 'mpd' || mimeType.includes('dash+xml')) {
    type = 'mpd'
  } else if (mimeType.startsWith('audio/') || extension === 'm4a' || extension === 'mp3') {
    type = 'audio'
  }

  return {
    type,
    extension,
    mimeType,
    host
  }
}

const upsertResource = (resource: ResourceRow) => {
  const exists = resources.value.find((item) => item.url === resource.url && item.source === resource.source)
  if (exists) {
    return
  }
  resources.value.unshift(resource)
}

const handlePageResource = (payload: any) => {
  if (!payload?.url) {
    return
  }

  const classified = classifyResource(payload.url, payload.ext, payload.mime)
  upsertResource({
    url: payload.url,
    ...classified,
    timestamp: payload.timestamp || Date.now(),
    source: 'page',
    referer: payload.referer,
    headers: payload.referer ? { referer: payload.referer } : undefined
  })
}

const injectCaptureScripts = () => {
  const webview = webviewRef.value
  if (!webview) {
    return
  }

  webview.executeJavaScript(injectedCaptureScript, true).catch(() => undefined)
}

const attachWebviewEvents = () => {
  const webview = webviewRef.value
  if (!webview) {
    return
  }

  const protocolBlockScript = `
    (() => {
      const blockedProtocols = ['bytedance:', 'snssdk', 'aweme:', 'douyin:'];
      const shouldBlock = (value) => {
        if (!value || typeof value !== 'string') return false;
        const lower = value.toLowerCase();
        return blockedProtocols.some((protocol) => lower.startsWith(protocol));
      };

      const originalOpen = window.open.bind(window);
      window.open = (...args) => {
        if (shouldBlock(args[0])) {
          return null;
        }
        return originalOpen(...args);
      };

      document.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target.closest('a[href]') : null;
        if (!target) return;
        const href = target.getAttribute('href') || '';
        if (shouldBlock(href)) {
          event.preventDefault();
          event.stopPropagation();
        }
      }, true);
    })();
  `

  webview.addEventListener('dom-ready', () => {
    webview.executeJavaScript(protocolBlockScript).catch(() => undefined)
    injectCaptureScripts()
    syncNavigationState()
  })

  webview.addEventListener('did-start-loading', () => {
    isLoading.value = true
  })

  webview.addEventListener('did-stop-loading', () => {
    isLoading.value = false
    syncNavigationState()
  })

  webview.addEventListener('did-navigate', () => {
    syncNavigationState()
  })

  webview.addEventListener('did-navigate-in-page', () => {
    syncNavigationState()
  })

  webview.addEventListener('ipc-message', (event: any) => {
    if (event.channel === 'catcatch-resource') {
      handlePageResource(event.args[0])
    }
  })
}

const normalizeUrl = (value: string) => {
  if (!value.startsWith('http://') && !value.startsWith('https://')) {
    return `https://${value}`
  }
  return value
}

const navigate = () => {
  currentUrl.value = normalizeUrl(addressInput.value.trim())
  webviewRef.value?.loadURL(currentUrl.value)
}

const reloadPage = () => {
  webviewRef.value?.reload()
}

const goBack = () => {
  webviewRef.value?.goBack()
}

const goForward = () => {
  webviewRef.value?.goForward()
}

const clearResources = () => {
  resources.value = []
}

const copyUrl = async (resource: ResourceRow) => {
  await navigator.clipboard.writeText(resource.url)
  ElMessage.success('URL 已复制')
}

const buildDownloadFileName = (resource: ResourceRow) => {
  const baseName = `download_${Date.now()}`
  return resource.extension ? `${baseName}.${resource.extension}` : baseName
}

const downloadResource = async (resource: ResourceRow) => {
  try {
    const savePath = await window.electronAPI.config.get('download.savePath')
    const guestWebContentsId = webviewRef.value?.getWebContentsId?.()
    const headers = {
      ...(resource.headers || {}),
      ...(resource.referer ? { referer: resource.referer } : {})
    }

    const result = await window.electronAPI.download.addTask(resource.url, {
      savePath,
      autoMerge: true,
      headers,
      fileName: buildDownloadFileName(resource),
      mimeType: resource.mimeType,
      resourceType: resource.type,
      downloadMode: resource.url.startsWith('blob:')
        ? 'browser'
        : resource.type === 'm3u8' || resource.type === 'mpd'
          ? 'custom'
          : undefined,
      webContentsId: guestWebContentsId
    })

    if (!result.success) {
      ElMessage.error(result.error || '添加下载任务失败')
      return
    }

    await window.electronAPI.download.start(result.taskId)
    ElMessage.success('下载任务已创建')
    router.push('/downloads')
  } catch {
    ElMessage.error('下载失败')
  }
}

const openParser = (resource: ResourceRow) => {
  router.push({ path: '/parser', query: { url: resource.url } })
}

onMounted(async () => {
  await nextTick()
  attachWebviewEvents()

  window.electronAPI.browser.onResource((resource: any) => {
    const classified = classifyResource(resource.url, resource.extension, resource.mimeType)
    upsertResource({
      url: resource.url,
      ...classified,
      timestamp: resource.timestamp || Date.now(),
      headers: resource.headers,
      source: 'network'
    })
  })
})
</script>

<style scoped>
.browser-page {
  display: flex;
  flex-direction: column;
  gap: 16px;
  height: 100%;
}

.browser-toolbar {
  display: flex;
  gap: 12px;
}

.address-input {
  flex: 1;
}

.browser-layout {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(460px, 0.9fr);
  gap: 16px;
  min-height: 0;
  flex: 1;
}

.browser-card,
.resource-card {
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.browser-card :deep(.el-card__body),
.resource-card :deep(.el-card__body) {
  min-height: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
}

.browser-webview {
  width: 100%;
  min-height: 640px;
  flex: 1;
  border: 1px solid #dcdfe6;
  border-radius: 8px;
  overflow: hidden;
}

.resource-filters {
  display: flex;
  gap: 10px;
  margin-bottom: 12px;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
</style>
