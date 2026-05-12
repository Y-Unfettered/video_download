<template>
  <div class="settings-page">
    <el-card class="settings-card">
      <template #header>
        <div class="card-header">
          <span>基本设置</span>
        </div>
      </template>

      <el-form :model="settings" label-width="120px">
        <el-form-item label="默认保存路径">
          <el-input v-model="settings.download.savePath" readonly>
            <template #append>
              <el-button @click="selectSavePath">浏览</el-button>
            </template>
          </el-input>
        </el-form-item>

        <el-form-item label="最大并发数">
          <el-slider
            v-model="settings.download.maxConcurrent"
            :min="1"
            :max="10"
            :step="1"
            show-stops
          />
        </el-form-item>

        <el-form-item label="最大重试次数">
          <el-input-number
            v-model="settings.download.maxRetries"
            :min="0"
            :max="10"
          />
        </el-form-item>

        <el-form-item>
          <el-checkbox v-model="settings.download.autoMerge">
            下载完成后自动合并 TS 分片
          </el-checkbox>
        </el-form-item>

        <el-form-item>
          <el-checkbox v-model="settings.download.deleteTempFiles">
            合并后删除临时文件
          </el-checkbox>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="settings-card">
      <template #header>
        <div class="card-header">
          <span>代理设置</span>
        </div>
      </template>

      <el-form :model="settings" label-width="120px">
        <el-form-item label="代理端口">
          <el-input-number
            v-model="settings.proxy.port"
            :min="1024"
            :max="65535"
          />
        </el-form-item>

        <el-form-item>
          <el-checkbox v-model="settings.proxy.enableHttps">
            启用 HTTPS 隧道
          </el-checkbox>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card class="settings-card">
      <template #header>
        <div class="card-header">
          <span>FFmpeg 设置</span>
        </div>
      </template>

      <el-form label-width="120px">
        <el-form-item label="FFmpeg 路径">
          <el-input v-model="settings.ffmpeg.path" readonly>
            <template #append>
              <el-button @click="selectFFmpegPath">浏览</el-button>
            </template>
          </el-input>
          <div class="form-tip">
            为空时将尝试使用系统 PATH 中的 `ffmpeg`
          </div>
        </el-form-item>

        <el-form-item label="版本信息">
          <el-tag v-if="ffmpegVersion" type="success">{{ ffmpegVersion }}</el-tag>
          <el-tag v-else type="danger">未检测到 FFmpeg</el-tag>
        </el-form-item>
      </el-form>
    </el-card>

    <div class="actions">
      <el-button type="primary" @click="saveSettings" :loading="saving">
        保存设置
      </el-button>
      <el-button @click="resetSettings">
        重置默认值
      </el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted } from 'vue'
import { ElMessage } from 'element-plus'

const defaultSettings = () => ({
  proxy: {
    port: 8888,
    enableHttps: true
  },
  download: {
    savePath: '',
    maxConcurrent: 5,
    maxRetries: 3,
    autoMerge: true,
    deleteTempFiles: true
  },
  ffmpeg: {
    path: ''
  }
})

const settings = ref(defaultSettings())
const saving = ref(false)
const ffmpegVersion = ref('')

const selectSavePath = async () => {
  const path = await window.electronAPI.file.selectDirectory()
  if (path) {
    settings.value.download.savePath = path
  }
}

const selectFFmpegPath = async () => {
  const path = await window.electronAPI.file.selectFile({
    filters: [
      { name: 'FFmpeg executable', extensions: ['exe'] }
    ]
  })

  if (!path) {
    return
  }

  settings.value.ffmpeg.path = path
  const result = await window.electronAPI.ffmpeg.setPath(path)

  if (result.success) {
    await checkFFmpeg()
    ElMessage.success('FFmpeg 路径已更新')
  } else {
    ElMessage.error(result.error || 'FFmpeg 设置失败')
  }
}

const saveSettings = async () => {
  saving.value = true

  try {
    await window.electronAPI.config.set('proxy', settings.value.proxy)
    await window.electronAPI.config.set('download', settings.value.download)
    await window.electronAPI.config.set('ffmpeg', settings.value.ffmpeg)

    if (settings.value.ffmpeg.path) {
      const result = await window.electronAPI.ffmpeg.setPath(settings.value.ffmpeg.path)
      if (!result.success) {
        throw new Error(result.error || 'FFmpeg 设置失败')
      }
    }

    ElMessage.success('设置已保存')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '保存失败')
  } finally {
    saving.value = false
  }
}

const resetSettings = () => {
  settings.value = defaultSettings()
  ffmpegVersion.value = ''
  ElMessage.info('已重置为默认值，请记得保存')
}

const loadSettings = async () => {
  try {
    const config = await window.electronAPI.config.getAll()

    if (config.proxy) {
      settings.value.proxy = { ...settings.value.proxy, ...config.proxy }
    }

    if (config.download) {
      settings.value.download = { ...settings.value.download, ...config.download }
    }

    if (config.ffmpeg) {
      settings.value.ffmpeg = { ...settings.value.ffmpeg, ...config.ffmpeg }
    }
  } catch (error) {
    console.error('Failed to load settings:', error)
  }
}

const checkFFmpeg = async () => {
  try {
    const result = await window.electronAPI.ffmpeg.getVersion()
    ffmpegVersion.value = result.success ? result.version : ''
  } catch (error) {
    ffmpegVersion.value = ''
    console.error('FFmpeg not found:', error)
  }
}

onMounted(async () => {
  await loadSettings()
  await checkFFmpeg()
})
</script>

<style scoped>
.settings-page {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.card-header {
  font-weight: bold;
}

.settings-card {
  max-width: 800px;
}

.form-tip {
  margin-top: 5px;
  color: #909399;
  font-size: 12px;
}

.actions {
  display: flex;
  gap: 15px;
  max-width: 800px;
}
</style>
