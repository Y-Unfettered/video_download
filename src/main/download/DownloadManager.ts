import { EventEmitter } from 'events'
import * as path from 'path'
import { session, webContents } from 'electron'
import { SegmentDownloader } from './SegmentDownloader'
import { FileMerger } from './FileMerger'
import log from 'electron-log'
import { M3U8Parser } from '../parser/M3U8Parser'

const BROWSER_PARTITION = 'persist:catcatch-browser'

type ResourceType = 'video' | 'audio' | 'image' | 'm3u8' | 'mpd'
type DownloadMode = 'custom' | 'browser'

export interface DownloadTask {
  id: string
  url: string
  name: string
  status: 'pending' | 'downloading' | 'paused' | 'completed' | 'error' | 'merged'
  progress: number
  downloadedSize: number
  totalSize: number
  speed: number
  segments: DownloadSegment[]
  outputPath?: string
  headers?: Record<string, string>
  mimeType?: string
  resourceType?: ResourceType
  options: DownloadOptions
  error?: string
  startTime: number
  endTime?: number
}

export interface DownloadSegment {
  url: string
  index: number
  status: 'pending' | 'downloading' | 'completed' | 'error'
  size: number
  downloadedSize: number
  retryCount: number
  data?: ArrayBuffer
}

export interface DownloadOptions {
  savePath: string
  maxConcurrent: number
  maxRetries: number
  autoMerge: boolean
  deleteTempFiles: boolean
  threadCount: number
  headers?: Record<string, string>
  fileName?: string
  mimeType?: string
  resourceType?: ResourceType
  downloadMode?: DownloadMode
  webContentsId?: number
  customKey?: ArrayBuffer
}

export class DownloadManager extends EventEmitter {
  private tasks: Map<string, DownloadTask> = new Map()
  private options: DownloadOptions

  constructor(options: DownloadOptions) {
    super()
    this.options = options
  }

  public async addTask(url: string, options?: Partial<DownloadOptions>): Promise<string> {
    const taskId = this.generateId()
    const parsedUrl = this.parseUrl(url)
    const providedFileName = options?.fileName?.trim()
    const extractedName = parsedUrl ? this.extractFileName(parsedUrl.pathname) : ''
    const fileName = providedFileName || extractedName || `download_${taskId}`

    const task: DownloadTask = {
      id: taskId,
      url,
      name: fileName,
      status: 'pending',
      progress: 0,
      downloadedSize: 0,
      totalSize: 0,
      speed: 0,
      segments: [],
      options: { ...this.options, ...options },
      headers: options?.headers,
      mimeType: options?.mimeType,
      resourceType: options?.resourceType,
      startTime: Date.now()
    }

    this.tasks.set(taskId, task)
    log.info(`Download task added: ${taskId} - ${fileName}`)

    return taskId
  }

  public async start(taskId: string): Promise<void> {
    const task = this.tasks.get(taskId)
    if (!task) {
      throw new Error(`Task ${taskId} not found`)
    }

    if (task.status === 'downloading') {
      return
    }

    task.status = 'downloading'
    task.startTime = Date.now()

    try {
      if (this.shouldUseBrowserDownload(task)) {
        await this.downloadTaskInBrowser(task)
      } else {
        await this.downloadTask(task)
      }
    } catch (error: any) {
      task.status = 'error'
      task.error = error.message
      this.emit('error', taskId, error)
      log.error(`Download task ${taskId} failed:`, error)
    }
  }

  public async pause(taskId: string): Promise<void> {
    const task = this.tasks.get(taskId)
    if (!task) {
      throw new Error(`Task ${taskId} not found`)
    }

    task.status = 'paused'
    log.info(`Download task paused: ${taskId}`)
  }

  public async resume(taskId: string): Promise<void> {
    const task = this.tasks.get(taskId)
    if (!task) {
      throw new Error(`Task ${taskId} not found`)
    }

    if (task.status !== 'paused') {
      return
    }

    await this.start(taskId)
  }

  public async cancel(taskId: string): Promise<void> {
    const task = this.tasks.get(taskId)
    if (!task) {
      return
    }

    task.status = 'error'
    task.error = 'Cancelled by user'
    this.tasks.delete(taskId)
    log.info(`Download task cancelled: ${taskId}`)
  }

  public cancelAll(): void {
    this.tasks.forEach((task) => {
      task.status = 'error'
      task.error = 'Cancelled'
    })
    this.tasks.clear()
  }

  public getTasks(): DownloadTask[] {
    return Array.from(this.tasks.values())
  }

  public getTask(taskId: string): DownloadTask | undefined {
    return this.tasks.get(taskId)
  }

  private shouldUseBrowserDownload(task: DownloadTask): boolean {
    if (task.options.downloadMode === 'browser') {
      return true
    }

    return task.url.startsWith('blob:')
  }

  private async downloadTaskInBrowser(task: DownloadTask): Promise<void> {
    const targetSession = session.fromPartition(BROWSER_PARTITION)
    const targetContents = task.options.webContentsId
      ? webContents.fromId(task.options.webContentsId)
      : undefined

    const finalPath = path.join(
      task.options.savePath,
      this.ensureFileExtension(task.name, task.mimeType, task.resourceType, task.url)
    )

    await new Promise<void>((resolve, reject) => {
      const startedAt = Date.now()
      let matched = false

      const cleanup = () => {
        targetSession.removeListener('will-download', handleWillDownload)
      }

      const handleWillDownload = (_event: Electron.Event, item: Electron.DownloadItem) => {
        const chain = item.getURLChain()
        const matchesTask = chain.includes(task.url) || item.getURL() === task.url
        if (!matchesTask || matched) {
          return
        }

        matched = true
        item.setSavePath(finalPath)
        task.outputPath = finalPath
        task.totalSize = item.getTotalBytes()

        item.on('updated', (_itemEvent, state) => {
          if (state === 'interrupted') {
            return
          }

          const receivedBytes = item.getReceivedBytes()
          const totalBytes = item.getTotalBytes()
          task.downloadedSize = receivedBytes
          task.totalSize = totalBytes
          task.progress = totalBytes > 0 ? (receivedBytes / totalBytes) * 100 : 0

          const elapsedSeconds = Math.max((Date.now() - startedAt) / 1000, 0.1)
          task.speed = receivedBytes / elapsedSeconds / 1024

          this.emit('progress', task.id, {
            progress: task.progress,
            speed: task.speed,
            downloadedSize: receivedBytes,
            totalSize: totalBytes
          })
        })

        item.once('done', (_doneEvent, state) => {
          cleanup()
          if (state !== 'completed') {
            reject(new Error(`Browser download ${state}`))
            return
          }

          task.status = 'completed'
          task.progress = 100
          task.endTime = Date.now()
          task.downloadedSize = item.getReceivedBytes()
          task.totalSize = item.getTotalBytes()

          this.emit('complete', task.id, {
            outputPath: finalPath,
            totalSize: task.totalSize,
            duration: task.endTime - task.startTime
          })
          resolve()
        })
      }

      targetSession.on('will-download', handleWillDownload)

      try {
        if (targetContents) {
          const script = `
            (() => {
              const anchor = document.createElement('a');
              anchor.href = ${JSON.stringify(task.url)};
              anchor.download = ${JSON.stringify(path.basename(finalPath))};
              anchor.style.display = 'none';
              document.body.appendChild(anchor);
              anchor.click();
              anchor.remove();
            })();
          `
          targetContents.executeJavaScript(script, true).catch((error) => {
            throw error
          })
        } else {
          targetSession.downloadURL(task.url, { headers: task.headers })
        }
      } catch (error) {
        cleanup()
        reject(error)
      }
    })
  }

  private async downloadTask(task: DownloadTask): Promise<void> {
    if (task.segments.length === 0) {
      task.segments = await this.buildSegments(task)
    }

    const segments = task.segments
    if (segments.length === 0) {
      throw new Error('No downloadable segments found')
    }

    task.totalSize = segments.reduce((sum, seg) => sum + seg.size, 0)

    const threadCount = task.options.threadCount || 5
    let completedCount = 0
    let totalDownloaded = 0
    let lastUpdateTime = Date.now()
    let lastDownloaded = 0

    for (let i = 0; i < segments.length; i += threadCount) {
      if (task.status !== 'downloading') {
        break
      }

      const batch = segments.slice(i, i + threadCount)
      await Promise.all(batch.map(async (segment) => {
        if (task.status !== 'downloading') {
          return
        }

        const downloader = new SegmentDownloader(segment.url, task.headers || {})
        const maxRetries = task.options.maxRetries || 3

        for (let retry = 0; retry <= maxRetries; retry++) {
          if (task.status !== 'downloading') {
            return
          }

          try {
            segment.status = 'downloading'
            const data = await downloader.download((downloaded) => {
              segment.downloadedSize = downloaded
              const currentTotal = totalDownloaded + downloaded
              task.progress = task.totalSize > 0 ? (currentTotal / task.totalSize) * 100 : 0

              const now = Date.now()
              const timeDiff = (now - lastUpdateTime) / 1000
              if (timeDiff >= 1) {
                task.speed = ((currentTotal - lastDownloaded) / timeDiff) / 1024
                lastUpdateTime = now
                lastDownloaded = currentTotal
              }

              this.emit('progress', task.id, {
                progress: task.progress,
                speed: task.speed,
                downloadedSize: currentTotal,
                totalSize: task.totalSize,
                segmentIndex: segment.index
              })
            })

            segment.data = data
            segment.status = 'completed'
            segment.downloadedSize = data.byteLength
            completedCount++
            totalDownloaded += data.byteLength

            this.emit('progress', task.id, {
              progress: task.progress,
              speed: task.speed,
              downloadedSize: totalDownloaded,
              totalSize: task.totalSize,
              completedSegments: completedCount,
              totalSegments: segments.length
            })
            break
          } catch (error) {
            segment.retryCount++
            if (retry === maxRetries) {
              segment.status = 'error'
              log.error(`Segment ${segment.index} download failed after ${maxRetries} retries`)
            }
          }
        }
      }))
    }

    const allCompleted = segments.every((seg) => seg.status === 'completed')
    if (!allCompleted) {
      task.status = 'error'
      task.error = 'Some segments failed to download'
      return
    }

    task.status = 'completed'
    task.progress = 100
    task.endTime = Date.now()

    this.emit('complete', task.id, {
      outputPath: task.outputPath,
      totalSize: task.totalSize,
      duration: task.endTime - task.startTime
    })

    if (task.options.autoMerge) {
      await this.mergeTask(task)
    }
  }

  private async mergeTask(task: DownloadTask): Promise<void> {
    try {
      log.info(`Merging task ${task.id}...`)

      const merger = new FileMerger()
      const outputPath = await merger.mergeSegments(
        task.segments.filter((seg) => seg.data),
        task.name,
        task.options.savePath,
        {
          mimeType: task.mimeType,
          resourceType: task.resourceType
        }
      )

      task.outputPath = outputPath
      task.status = 'merged'

      this.emit('complete', task.id, {
        outputPath,
        merged: true
      })

      log.info(`Task ${task.id} merged successfully: ${outputPath}`)
    } catch (error: any) {
      task.status = 'error'
      task.error = `Merge failed: ${error.message}`
      this.emit('error', task.id, error)
      log.error(`Task ${task.id} merge failed:`, error)
    }
  }

  private generateId(): string {
    return `dl_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`
  }

  private async buildSegments(task: DownloadTask): Promise<DownloadSegment[]> {
    if (this.isM3U8(task.url)) {
      const playlist = await M3U8Parser.parse(task.url, task.headers)
      if (playlist.isMaster) {
        throw new Error('Master playlist needs a specific variant URL')
      }

      return playlist.segments.map((segment, index) => ({
        url: segment.url,
        index,
        status: 'pending',
        size: 0,
        downloadedSize: 0,
        retryCount: 0
      }))
    }

    return [{
      url: task.url,
      index: 0,
      status: 'pending',
      size: 0,
      downloadedSize: 0,
      retryCount: 0
    }]
  }

  private isM3U8(url: string): boolean {
    try {
      const parsedUrl = new URL(url)
      return parsedUrl.pathname.toLowerCase().endsWith('.m3u8')
    } catch {
      return url.toLowerCase().includes('.m3u8')
    }
  }

  private extractFileName(urlPath: string): string {
    const parts = urlPath.split('/')
    const fileName = parts[parts.length - 1]
    const queryIndex = fileName.indexOf('?')
    return queryIndex > -1 ? fileName.substring(0, queryIndex) : fileName
  }

  private parseUrl(url: string): URL | null {
    try {
      return new URL(url)
    } catch {
      return null
    }
  }

  private ensureFileExtension(
    fileName: string,
    mimeType: string | undefined,
    resourceType: ResourceType | undefined,
    url: string
  ): string {
    if (/\.[a-z0-9]{2,5}$/i.test(fileName)) {
      return fileName
    }

    const extension = this.detectExtension(mimeType, resourceType, url)
    return `${fileName}.${extension}`
  }

  private detectExtension(
    mimeType: string | undefined,
    resourceType: ResourceType | undefined,
    url: string
  ): string {
    const parsedUrl = this.parseUrl(url)
    const pathname = parsedUrl?.pathname || ''
    const lastDot = pathname.lastIndexOf('.')
    if (lastDot > -1 && lastDot < pathname.length - 1) {
      return pathname.substring(lastDot + 1).toLowerCase()
    }

    const queryMimeType = parsedUrl?.searchParams.get('mime_type')?.toLowerCase()
    if (queryMimeType === 'video_mp4') {
      return 'mp4'
    }
    if (queryMimeType === 'audio_mp4') {
      return 'm4a'
    }

    const normalizedMime = mimeType?.toLowerCase()
    if (normalizedMime?.includes('application/x-mpegurl')) {
      return 'm3u8'
    }
    if (normalizedMime?.includes('application/dash+xml')) {
      return 'mpd'
    }
    if (normalizedMime?.includes('video/mp4')) {
      return 'mp4'
    }
    if (normalizedMime?.includes('audio/mp4')) {
      return 'm4a'
    }

    if (resourceType === 'audio') {
      return 'm4a'
    }
    if (resourceType === 'video') {
      return 'mp4'
    }
    if (resourceType === 'm3u8') {
      return 'm3u8'
    }
    if (resourceType === 'mpd') {
      return 'mpd'
    }

    return 'bin'
  }
}
