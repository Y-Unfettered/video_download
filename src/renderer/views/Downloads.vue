<template>
  <div class="downloads-page">
    <el-tabs v-model="activeTab">
      <el-tab-pane label="全部" name="all" />
      <el-tab-pane label="下载中" name="downloading" />
      <el-tab-pane label="已完成" name="completed" />
      <el-tab-pane label="失败" name="error" />
    </el-tabs>

    <el-card class="downloads-card">
      <el-table :data="filteredTasks" style="width: 100%">
        <el-table-column prop="name" label="文件名" min-width="240" show-overflow-tooltip />
        <el-table-column prop="status" label="状态" width="100">
          <template #default="{ row }">
            <el-tag :type="getStatusType(row.status)" size="small">
              {{ getStatusText(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="progress" label="进度" width="220">
          <template #default="{ row }">
            <el-progress
              :percentage="Math.round(row.progress || 0)"
              :status="getProgressStatus(row.status)"
              :stroke-width="10"
            />
          </template>
        </el-table-column>
        <el-table-column label="速度/大小" width="180">
          <template #default="{ row }">
            <div v-if="row.status === 'downloading'">
              <span>{{ formatSpeed(row.speed || 0) }}</span>
              <br />
              <span class="size-text">
                {{ formatSize(row.downloadedSize || 0) }} / {{ formatSize(row.totalSize || 0) }}
              </span>
            </div>
            <div v-else>
              {{ formatSize(row.totalSize || 0) }}
            </div>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="250" fixed="right">
          <template #default="{ row }">
            <el-button v-if="row.status === 'downloading'" type="warning" size="small" @click="pauseDownload(row.id)">
              暂停
            </el-button>
            <el-button v-if="row.status === 'paused'" type="success" size="small" @click="resumeDownload(row.id)">
              继续
            </el-button>
            <el-button
              v-if="row.status === 'completed' || row.status === 'merged'"
              type="primary"
              size="small"
              @click="openFile(row)"
            >
              打开
            </el-button>
            <el-button
              v-if="row.status === 'completed' || row.status === 'merged'"
              type="info"
              size="small"
              @click="openFolder(row)"
            >
              目录
            </el-button>
            <el-button v-if="row.status !== 'downloading'" type="danger" size="small" @click="cancelDownload(row.id)">
              删除
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <el-empty v-if="filteredTasks.length === 0" :description="emptyDescription" />
    </el-card>

    <div v-if="tasks.length > 0" class="batch-actions">
      <el-button @click="clearCompleted">清空已完成</el-button>
      <el-button type="danger" @click="clearAll">清空全部</el-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'

const activeTab = ref('all')
const tasks = ref<any[]>([])

const emptyDescription = computed(() => {
  const descriptions: Record<string, string> = {
    all: '暂无下载任务',
    downloading: '暂无正在下载的任务',
    completed: '暂无已完成任务',
    error: '暂无失败任务'
  }
  return descriptions[activeTab.value]
})

const filteredTasks = computed(() => {
  if (activeTab.value === 'all') {
    return tasks.value
  }
  if (activeTab.value === 'downloading') {
    return tasks.value.filter((task) => task.status === 'downloading' || task.status === 'paused')
  }
  if (activeTab.value === 'completed') {
    return tasks.value.filter((task) => task.status === 'completed' || task.status === 'merged')
  }
  return tasks.value.filter((task) => task.status === 'error')
})

const getStatusType = (status: string) => {
  const types: Record<string, string> = {
    pending: 'info',
    downloading: 'primary',
    paused: 'warning',
    completed: 'success',
    merged: 'success',
    error: 'danger'
  }
  return types[status] || 'info'
}

const getStatusText = (status: string) => {
  const texts: Record<string, string> = {
    pending: '等待中',
    downloading: '下载中',
    paused: '已暂停',
    completed: '已完成',
    merged: '已合并',
    error: '失败'
  }
  return texts[status] || status
}

const getProgressStatus = (status: string) => {
  if (status === 'error') {
    return 'exception'
  }
  if (status === 'completed' || status === 'merged') {
    return 'success'
  }
  return undefined
}

const formatSpeed = (speed: number) => {
  if (speed >= 1024) {
    return `${(speed / 1024).toFixed(2)} MB/s`
  }
  return `${speed.toFixed(2)} KB/s`
}

const formatSize = (size: number) => {
  if (!size) {
    return '0 B'
  }

  const units = ['B', 'KB', 'MB', 'GB']
  let index = 0
  let value = size

  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index++
  }

  return `${value.toFixed(2)} ${units[index]}`
}

const loadTasks = async () => {
  tasks.value = await window.electronAPI.download.getTasks()
}

const pauseDownload = async (taskId: string) => {
  await window.electronAPI.download.pause(taskId)
  const task = tasks.value.find((item) => item.id === taskId)
  if (task) {
    task.status = 'paused'
  }
  ElMessage.success('任务已暂停')
}

const resumeDownload = async (taskId: string) => {
  await window.electronAPI.download.resume(taskId)
  const task = tasks.value.find((item) => item.id === taskId)
  if (task) {
    task.status = 'downloading'
  }
  ElMessage.success('任务已继续')
}

const cancelDownload = async (taskId: string) => {
  await window.electronAPI.download.cancel(taskId)
  tasks.value = tasks.value.filter((task) => task.id !== taskId)
  ElMessage.success('任务已删除')
}

const openFile = async (task: any) => {
  if (task.outputPath) {
    await window.electronAPI.file.openFile(task.outputPath)
  }
}

const openFolder = async (task: any) => {
  if (task.outputPath) {
    await window.electronAPI.file.openFolder(task.outputPath)
  }
}

const clearCompleted = () => {
  tasks.value = tasks.value.filter((task) => task.status !== 'completed' && task.status !== 'merged')
  ElMessage.success('已清空已完成任务')
}

const clearAll = async () => {
  await ElMessageBox.confirm('确定要清空全部下载任务吗？', '提示', {
    confirmButtonText: '确定',
    cancelButtonText: '取消',
    type: 'warning'
  })

  for (const task of tasks.value) {
    if (task.status === 'downloading') {
      await window.electronAPI.download.cancel(task.id)
    }
  }

  tasks.value = []
  ElMessage.success('已清空全部任务')
}

onMounted(async () => {
  await loadTasks()

  window.electronAPI.download.onProgress((data) => {
    const task = tasks.value.find((item) => item.id === data.taskId)
    if (!task) {
      return
    }

    task.status = 'downloading'
    task.progress = data.progress
    task.speed = data.speed
    task.downloadedSize = data.downloadedSize
    task.totalSize = data.totalSize
  })

  window.electronAPI.download.onComplete((data) => {
    const task = tasks.value.find((item) => item.id === data.taskId)
    if (!task) {
      return
    }

    task.status = data.merged ? 'merged' : 'completed'
    task.progress = 100
    task.outputPath = data.outputPath
    ElMessage.success('下载完成')
  })

  window.electronAPI.download.onError((data) => {
    const task = tasks.value.find((item) => item.id === data.taskId)
    if (task) {
      task.status = 'error'
      task.error = data.error
    }
    ElMessage.error(data.error || '下载失败')
  })
})
</script>

<style scoped>
.downloads-page {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.size-text {
  color: #909399;
  font-size: 12px;
}

.batch-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>
