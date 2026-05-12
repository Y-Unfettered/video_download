import { ipcRenderer } from 'electron'

type ResourcePayload = {
  url: string
  ext?: string
  mime?: string
  referer?: string
  title?: string
}

const sendResourceToHost = (payload: ResourcePayload) => {
  ipcRenderer.sendToHost('catcatch-resource', {
    url: payload.url,
    ext: payload.ext,
    mime: payload.mime,
    referer: payload.referer,
    title: payload.title,
    pageUrl: location.href,
    timestamp: Date.now()
  })
}

window.addEventListener('message', (event) => {
  const data = event.data
  if (!data || data.source !== 'catcatch-desktop') {
    return
  }

  if (data.type === 'resource' && data.payload?.url) {
    sendResourceToHost(data.payload)
  }
})

window.addEventListener('DOMContentLoaded', () => {
  ipcRenderer.sendToHost('catcatch-dom-ready', {
    url: location.href,
    title: document.title
  })
})
