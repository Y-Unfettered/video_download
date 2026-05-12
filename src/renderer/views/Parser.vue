<template>
  <div class="parser-page">
    <el-card class="parser-card">
      <template #header>
        <div class="card-header">
          <span>M3U8 解析</span>
        </div>
      </template>

      <el-form :model="form" label-width="90px">
        <el-form-item label="M3U8 URL">
          <el-input v-model="form.url" placeholder="请输入 M3U8 地址" clearable />
        </el-form-item>

        <el-form-item label="请求头">
          <el-input
            v-model="form.headers"
            type="textarea"
            :rows="3"
            placeholder='{"Referer":"https://example.com"}'
          />
        </el-form-item>

        <el-form-item>
          <el-button type="primary" :loading="parsing" @click="parseUrl">解析</el-button>
          <el-button @click="loadFromFile">从文件加载</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card v-if="playlist" class="result-card">
      <template #header>
        <div class="card-header">
          <span>解析结果</span>
          <el-tag v-if="playlist.isMaster" type="warning">Master Playlist</el-tag>
        </div>
      </template>

      <div v-if="playlist.isMaster" class="quality-selection">
        <h4>选择清晰度</h4>
        <el-radio-group v-model="selectedQuality">
          <el-radio
            v-for="(segment, index) in playlist.segments"
            :key="index"
            :label="index"
          >
            {{ segment.resolution || '自动' }} - {{ Math.round(segment.bandwidth / 1000) }} Kbps
          </el-radio>
        </el-radio-group>
      </div>

      <div v-else class="video-info">
        <el-descriptions :column="2" border>
          <el-descriptions-item label="分片数量">
            {{ playlist.segments.length }}
          </el-descriptions-item>
          <el-descriptions-item label="总时长">
            {{ formatDuration(totalDuration) }}
          </el-descriptions-item>
          <el-descriptions-item label="目标时长">
            {{ playlist.targetDuration }}s
          </el-descriptions-item>
          <el-descriptions-item label="是否加密">
            <el-tag :type="isEncrypted ? 'warning' : 'success'" size="small">
              {{ isEncrypted ? '已加密' : '未加密' }}
            </el-tag>
          </el-descriptions-item>
        </el-descriptions>
      </div>

      <el-divider>下载设置</el-divider>

      <el-form :model="downloadOptions" label-width="100px">
        <el-form-item label="保存路径">
          <el-input v-model="downloadOptions.savePath" readonly>
            <template #append>
              <el-button @click="selectSavePath">浏览</el-button>
            </template>
          </el-input>
        </el-form-item>

        <el-form-item label="线程数">
          <el-slider v-model="downloadOptions.threadCount" :min="1" :max="20" :step="1" show-stops />
        </el-form-item>

        <el-form-item>
          <el-checkbox v-model="downloadOptions.autoMerge">下载完成后自动合并</el-checkbox>
          <el-checkbox v-model="downloadOptions.deleteTemp">合并后删除临时文件</el-checkbox>
        </el-form-item>

        <el-form-item v-if="isEncrypted" label="自定义密钥">
          <el-input
            v-model="downloadOptions.customKey"
            placeholder="请输入 Base64 格式密钥"
          />
        </el-form-item>
      </el-form>

      <el-divider>分片预览（前 20 个）</el-divider>

      <el-table :data="playlist.segments.slice(0, 20)" size="small">
        <el-table-column type="index" width="60" />
        <el-table-column prop="url" label="URL" show-overflow-tooltip />
        <el-table-column prop="duration" label="时长" width="90">
          <template #default="{ row }">
            {{ row.duration.toFixed(2) }}s
          </template>
        </el-table-column>
        <el-table-column label="加密" width="80">
          <template #default="{ row }">
            <el-tag v-if="row.encrypted" type="warning" size="small">是</el-tag>
            <span v-else>-</span>
          </template>
        </el-table-column>
      </el-table>

      <div class="action-buttons">
        <el-button type="primary" size="large" :loading="downloading" @click="startDownload">
          开始下载
        </el-button>
        <el-button size="large" @click="copyM3U8Content">复制 M3U8 内容</el-button>
      </div>
    </el-card>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage } from 'element-plus'

const route = useRoute()

const form = ref({
  url: '',
  headers: ''
})

const parsing = ref(false)
const downloading = ref(false)
const playlist = ref<any>(null)
const selectedQuality = ref(0)
const parsedHeaders = ref<Record<string, string> | undefined>(undefined)

const downloadOptions = ref({
  savePath: '',
  threadCount: 8,
  autoMerge: true,
  deleteTemp: true,
  customKey: ''
})

const totalDuration = computed(() => {
  if (!playlist.value) {
    return 0
  }
  return playlist.value.segments.reduce((sum: number, segment: any) => sum + segment.duration, 0)
})

const isEncrypted = computed(() => {
  if (!playlist.value) {
    return false
  }
  return playlist.value.segments.some((segment: any) => segment.encrypted)
})

const formatDuration = (seconds: number) => {
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const secs = Math.floor(seconds % 60)
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
}

const parseUrl = async () => {
  if (!form.value.url.trim()) {
    ElMessage.warning('请输入 M3U8 地址')
    return
  }

  parsing.value = true
  playlist.value = null

  try {
    let headers: Record<string, string> | undefined
    if (form.value.headers.trim()) {
      headers = JSON.parse(form.value.headers)
    }
    parsedHeaders.value = headers

    const result = await window.electronAPI.m3u8.parse(form.value.url, headers)
    if (!result.success) {
      ElMessage.error(result.error || '解析失败')
      return
    }

    playlist.value = result.data
    ElMessage.success('解析成功')
  } catch (error) {
    ElMessage.error('解析失败，请检查 URL 和请求头')
  } finally {
    parsing.value = false
  }
}

const loadFromFile = () => {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.m3u8'

  input.onchange = async (event: Event) => {
    const target = event.target as HTMLInputElement
    const file = target.files?.[0]
    if (!file) {
      return
    }

    const text = await file.text()
    const blob = new Blob([text], { type: 'application/x-mpegURL' })
    form.value.url = URL.createObjectURL(blob)
    await parseUrl()
  }

  input.click()
}

const selectSavePath = async () => {
  const path = await window.electronAPI.file.selectDirectory()
  if (path) {
    downloadOptions.value.savePath = path
  }
}

const startDownload = async () => {
  if (!playlist.value) {
    return
  }

  downloading.value = true

  try {
    let url = form.value.url
    if (playlist.value.isMaster) {
      url = playlist.value.segments[selectedQuality.value].url
    }

    const result = await window.electronAPI.download.addTask(url, {
      ...downloadOptions.value,
      headers: parsedHeaders.value
    })

    if (!result.success) {
      ElMessage.error(result.error || '添加下载任务失败')
      return
    }

    await window.electronAPI.download.start(result.taskId)
    ElMessage.success('下载任务已创建')
  } catch (error) {
    ElMessage.error('下载失败')
  } finally {
    downloading.value = false
  }
}

const copyM3U8Content = async () => {
  if (!playlist.value?.raw) {
    return
  }
  await navigator.clipboard.writeText(playlist.value.raw)
  ElMessage.success('M3U8 内容已复制')
}

onMounted(async () => {
  const savePath = await window.electronAPI.config.get('download.savePath')
  if (savePath) {
    downloadOptions.value.savePath = savePath
  }

  if (route.query.url) {
    form.value.url = route.query.url as string
    await parseUrl()
  }
})
</script>

<style scoped>
.parser-page {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.quality-selection h4 {
  margin: 0 0 15px;
}

.video-info {
  margin: 20px 0;
}

.action-buttons {
  display: flex;
  gap: 15px;
  margin-top: 30px;
}
</style>
