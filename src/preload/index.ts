import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('electronAPI', {
  browser: {
    getCaptureStatus: () => ipcRenderer.invoke('browser:getCaptureStatus'),
    setCaptureEnabled: (enabled: boolean) => ipcRenderer.invoke('browser:setCaptureEnabled', enabled),
    onResource: (callback: (resource: any) => void) => {
      ipcRenderer.on('browser:resource', (_, resource) => callback(resource))
    }
  },

  m3u8: {
    parse: (url: string, headers?: Record<string, string>) =>
      ipcRenderer.invoke('m3u8:parse', url, headers)
  },

  download: {
    addTask: (url: string, options?: any) => ipcRenderer.invoke('download:add', url, options),
    start: (taskId: string) => ipcRenderer.invoke('download:start', taskId),
    pause: (taskId: string) => ipcRenderer.invoke('download:pause', taskId),
    resume: (taskId: string) => ipcRenderer.invoke('download:resume', taskId),
    cancel: (taskId: string) => ipcRenderer.invoke('download:cancel', taskId),
    getTasks: () => ipcRenderer.invoke('download:getTasks'),
    onProgress: (callback: (data: any) => void) => {
      ipcRenderer.on('download:progress', (_, data) => callback(data))
    },
    onComplete: (callback: (data: any) => void) => {
      ipcRenderer.on('download:complete', (_, data) => callback(data))
    },
    onError: (callback: (data: any) => void) => {
      ipcRenderer.on('download:error', (_, data) => callback(data))
    }
  },

  file: {
    selectDirectory: () => ipcRenderer.invoke('file:selectDirectory'),
    selectFile: (options?: { filters?: { name: string; extensions: string[] }[] }) =>
      ipcRenderer.invoke('file:selectFile', options),
    openFile: (path: string) => ipcRenderer.invoke('file:open', path),
    openFolder: (path: string) => ipcRenderer.invoke('file:openFolder', path)
  },

  config: {
    get: (key: string) => ipcRenderer.invoke('config:get', key),
    set: (key: string, value: any) => ipcRenderer.invoke('config:set', key, value),
    getAll: () => ipcRenderer.invoke('config:getAll')
  },

  ffmpeg: {
    getVersion: () => ipcRenderer.invoke('ffmpeg:getVersion'),
    setPath: (path: string) => ipcRenderer.invoke('ffmpeg:setPath', path)
  },

  system: {
    openExternal: (url: string) => ipcRenderer.invoke('system:openExternal', url),
    getAppInfo: () => ipcRenderer.invoke('system:getAppInfo')
  }
})

export interface ElectronAPI {
  browser: {
    getCaptureStatus: () => Promise<{ enabled: boolean; partition: string }>
    setCaptureEnabled: (enabled: boolean) => Promise<{ success: boolean; enabled: boolean }>
    onResource: (callback: (resource: any) => void) => void
  }
  m3u8: {
    parse: (url: string, headers?: Record<string, string>) => Promise<any>
  }
  download: {
    addTask: (url: string, options?: any) => Promise<any>
    start: (taskId: string) => Promise<any>
    pause: (taskId: string) => Promise<any>
    resume: (taskId: string) => Promise<any>
    cancel: (taskId: string) => Promise<any>
    getTasks: () => Promise<any[]>
    onProgress: (callback: (data: any) => void) => void
    onComplete: (callback: (data: any) => void) => void
    onError: (callback: (data: any) => void) => void
  }
  file: {
    selectDirectory: () => Promise<string | null>
    selectFile: (options?: { filters?: { name: string; extensions: string[] }[] }) => Promise<string | null>
    openFile: (path: string) => Promise<void>
    openFolder: (path: string) => Promise<void>
  }
  config: {
    get: (key: string) => Promise<any>
    set: (key: string, value: any) => Promise<any>
    getAll: () => Promise<any>
  }
  ffmpeg: {
    getVersion: () => Promise<any>
    setPath: (path: string) => Promise<any>
  }
  system: {
    openExternal: (url: string) => Promise<void>
    getAppInfo: () => Promise<any>
  }
}

declare global {
  interface Window {
    electronAPI: ElectronAPI
  }
}
