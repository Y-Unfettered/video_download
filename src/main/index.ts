import { app, BrowserWindow, dialog, ipcMain, session, shell, WebContents } from 'electron'
import { join } from 'path'
import log from 'electron-log'
import Store from 'electron-store'
import { DownloadManager } from './download/DownloadManager'
import { FFmpegWrapper } from './ffmpeg/FFmpegWrapper'
import { M3U8Parser } from './parser/M3U8Parser'
import { RequestInterceptor } from './proxy/RequestInterceptor'

log.transports.file.level = 'info'
log.transports.console.level = 'debug'

process.on('uncaughtException', (error) => {
  log.error('Uncaught Exception:', error)
})

process.on('unhandledRejection', (reason) => {
  log.error('Unhandled Rejection:', reason)
})

const BROWSER_PARTITION = 'persist:catcatch-browser'
const WEBVIEW_PRELOAD = join(__dirname, '../preload/webview.js')

const store = new Store({
  defaults: {
    download: {
      savePath: app.getPath('downloads'),
      maxConcurrent: 5,
      maxRetries: 3,
      autoMerge: true,
      deleteTempFiles: true
    },
    ffmpeg: {
      path: '',
      autoDownload: false
    },
    history: []
  }
})

let mainWindow: BrowserWindow | null = null
let downloadManager: DownloadManager | null = null
let browserCaptureEnabled = true

const interceptor = new RequestInterceptor()
const requestHeaders = new Map<number, Record<string, string>>()
const isDev = !app.isPackaged

function isAllowedBrowserUrl(url: string): boolean {
  return url.startsWith('http://') || url.startsWith('https://') || url.startsWith('about:blank')
}

function protectEmbeddedBrowserNavigation(contents: WebContents) {
  contents.setWindowOpenHandler(({ url }) => {
    if (isAllowedBrowserUrl(url)) {
      return { action: 'allow' }
    }

    log.info(`Blocked external protocol window open: ${url}`)
    return { action: 'deny' }
  })

  contents.on('will-navigate', (event, url) => {
    if (isAllowedBrowserUrl(url)) {
      return
    }

    event.preventDefault()
    log.info(`Blocked external protocol navigation: ${url}`)
  })

  contents.on('will-frame-navigate', (event, url) => {
    if (isAllowedBrowserUrl(url)) {
      return
    }

    event.preventDefault()
    log.info(`Blocked external protocol frame navigation: ${url}`)
  })

  contents.on('will-redirect', (event, url) => {
    if (isAllowedBrowserUrl(url)) {
      return
    }

    event.preventDefault()
    log.info(`Blocked external protocol redirect: ${url}`)
  })
}

function normalizeRequestHeaders(headers?: Record<string, string | string[]>): Record<string, string> {
  const normalized: Record<string, string> = {}
  if (!headers) {
    return normalized
  }

  for (const [key, value] of Object.entries(headers)) {
    normalized[key.toLowerCase()] = Array.isArray(value) ? value.join('; ') : value
  }

  return normalized
}

function normalizeResponseHeaders(headers?: Record<string, string[]>): Record<string, string> {
  const normalized: Record<string, string> = {}
  if (!headers) {
    return normalized
  }

  for (const [key, value] of Object.entries(headers)) {
    normalized[key.toLowerCase()] = Array.isArray(value) ? value.join('; ') : value
  }

  return normalized
}

function setupEmbeddedBrowserCapture() {
  const captureSession = session.fromPartition(BROWSER_PARTITION)

  captureSession.webRequest.onBeforeSendHeaders((details, callback) => {
    requestHeaders.set(details.id, normalizeRequestHeaders(details.requestHeaders as Record<string, string | string[]>))
    callback({ requestHeaders: details.requestHeaders })
  })

  captureSession.webRequest.onCompleted((details) => {
    if (!browserCaptureEnabled) {
      requestHeaders.delete(details.id)
      return
    }

    const headers = requestHeaders.get(details.id) || {}
    requestHeaders.delete(details.id)

    const resource = interceptor.detectMediaResource(
      {
        url: details.url,
        method: details.method,
        headers: headers as any,
        host: new URL(details.url).hostname
      },
      {
        statusCode: details.statusCode,
        headers: normalizeResponseHeaders(details.responseHeaders as Record<string, string[]> ) as any
      }
    )

    if (resource) {
      mainWindow?.webContents.send('browser:resource', resource)
    }
  })

  captureSession.webRequest.onErrorOccurred((details) => {
    requestHeaders.delete(details.id)
  })
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1100,
    minHeight: 720,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      webviewTag: true
    },
    icon: join(__dirname, '../../public/icon.png'),
    show: false
  })

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
    log.info('Main window ready')
  })

  mainWindow.webContents.on('will-attach-webview', (_event, webPreferences) => {
    webPreferences.preload = WEBVIEW_PRELOAD
    webPreferences.nodeIntegration = false
    webPreferences.contextIsolation = true
    webPreferences.webSecurity = true
    webPreferences.partition = BROWSER_PARTITION
  })

  if (isDev) {
    mainWindow.loadURL('http://localhost:5173')
    mainWindow.webContents.openDevTools()
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

async function initializeServices() {
  try {
    downloadManager = new DownloadManager(store.get('download') as any)
    M3U8Parser.initialize()

    const ffmpegPath = store.get('ffmpeg.path') as string
    if (ffmpegPath) {
      FFmpegWrapper.setPath(ffmpegPath)
    }

    log.info('Services initialized')
  } catch (error) {
    log.error('Failed to initialize services:', error)
  }
}

function registerIpcHandlers() {
  ipcMain.handle('browser:getCaptureStatus', async () => {
    return {
      enabled: browserCaptureEnabled,
      partition: BROWSER_PARTITION
    }
  })

  ipcMain.handle('browser:setCaptureEnabled', async (_, enabled: boolean) => {
    browserCaptureEnabled = enabled
    return { success: true, enabled: browserCaptureEnabled }
  })

  ipcMain.handle('m3u8:parse', async (_, url: string, headers?: Record<string, string>) => {
    try {
      const playlist = await M3U8Parser.parse(url, headers)
      return { success: true, data: playlist }
    } catch (error: any) {
      log.error('Failed to parse M3U8:', error)
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('download:add', async (_, url: string, options: any) => {
    try {
      const taskId = await downloadManager!.addTask(url, options)
      return { success: true, taskId }
    } catch (error: any) {
      log.error('Failed to add download:', error)
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('download:start', async (_, taskId: string) => {
    try {
      await downloadManager!.start(taskId)
      return { success: true }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('download:pause', async (_, taskId: string) => {
    try {
      await downloadManager!.pause(taskId)
      return { success: true }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('download:resume', async (_, taskId: string) => {
    try {
      await downloadManager!.resume(taskId)
      return { success: true }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('download:cancel', async (_, taskId: string) => {
    try {
      await downloadManager!.cancel(taskId)
      return { success: true }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('download:getTasks', async () => {
    return downloadManager!.getTasks()
  })

  if (downloadManager) {
    downloadManager.on('progress', (taskId: string, progress: any) => {
      mainWindow?.webContents.send('download:progress', { taskId, ...progress })
    })

    downloadManager.on('complete', (taskId: string, result: any) => {
      mainWindow?.webContents.send('download:complete', { taskId, ...result })
    })

    downloadManager.on('error', (taskId: string, error: any) => {
      mainWindow?.webContents.send('download:error', {
        taskId,
        error: error?.message || String(error)
      })
    })
  }

  ipcMain.handle('file:selectDirectory', async () => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openDirectory']
    })
    return result.filePaths[0] || null
  })

  ipcMain.handle('file:selectFile', async (_, options?: { filters?: { name: string; extensions: string[] }[] }) => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      properties: ['openFile'],
      filters: options?.filters
    })
    return result.filePaths[0] || null
  })

  ipcMain.handle('file:openFolder', async (_, path: string) => {
    shell.showItemInFolder(path)
  })

  ipcMain.handle('file:open', async (_, path: string) => {
    shell.openPath(path)
  })

  ipcMain.handle('config:get', async (_, key: string) => {
    return store.get(key)
  })

  ipcMain.handle('config:set', async (_, key: string, value: any) => {
    store.set(key, value)
    return { success: true }
  })

  ipcMain.handle('config:getAll', async () => {
    return store.store
  })

  ipcMain.handle('ffmpeg:getVersion', async () => {
    try {
      const version = await FFmpegWrapper.getVersion()
      return { success: true, version }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('ffmpeg:setPath', async (_, path: string) => {
    try {
      FFmpegWrapper.setPath(path)
      store.set('ffmpeg.path', path)
      return { success: true }
    } catch (error: any) {
      return { success: false, error: error.message }
    }
  })

  ipcMain.handle('system:openExternal', async (_, url: string) => {
    await shell.openExternal(url)
  })

  ipcMain.handle('system:getAppInfo', async () => {
    return {
      version: app.getVersion(),
      name: app.getName(),
      platform: process.platform,
      arch: process.arch
    }
  })

  log.info('IPC handlers registered')
}

app.whenReady().then(async () => {
  log.info('App starting...')

  await initializeServices()
  setupEmbeddedBrowserCapture()
  registerIpcHandlers()
  createWindow()

  app.on('web-contents-created', (_, contents) => {
    if (contents.getType() === 'webview') {
      protectEmbeddedBrowserNavigation(contents)
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('window-all-closed', async () => {
  if (downloadManager) {
    downloadManager.cancelAll()
  }

  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('before-quit', async () => {
  log.info('App quitting...')
})
