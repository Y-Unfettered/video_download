import { session } from 'electron'
import log from 'electron-log'

const BROWSER_PARTITION = 'persist:catcatch-browser'

export interface M3U8Playlist {
  isMaster: boolean
  version: number
  targetDuration: number
  segments: Segment[]
  keys: EncryptionKey[]
  options: Record<string, any>
  raw: string
}

export interface Segment {
  url: string
  duration: number
  sequence: number
  encrypted: boolean
  key: EncryptionKey | null
  initSegment?: string
  discontinuity: boolean
  title?: string
}

export interface EncryptionKey {
  method: string
  uri: string
  iv?: string
}

export interface MasterPlaylistItem {
  url: string
  bandwidth: number
  resolution?: string
  codecs?: string
  name?: string
}

export class M3U8Parser {
  private static initialized = false

  public static initialize() {
    this.initialized = true
    log.info('M3U8 Parser initialized')
  }

  public static async parse(m3u8Url: string, headers?: Record<string, string>): Promise<M3U8Playlist> {
    try {
      log.info(`Parsing M3U8: ${m3u8Url}`)

      const content = await this.fetchM3u8(m3u8Url, headers)
      this.validatePlaylistContent(content, m3u8Url)

      const isMaster = content.includes('#EXT-X-STREAM-INF')
      return isMaster
        ? this.parseMasterPlaylist(content, m3u8Url)
        : this.parseMediaPlaylist(content, m3u8Url)
    } catch (error) {
      log.error('Failed to parse M3U8:', error)
      throw error
    }
  }

  private static async fetchM3u8(m3u8Url: string, headers?: Record<string, string>): Promise<string> {
    const captureSession = session.fromPartition(BROWSER_PARTITION)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 30000)

    try {
      const response = await captureSession.fetch(m3u8Url, {
        method: 'GET',
        headers: {
          'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          accept: '*/*',
          ...headers
        },
        signal: controller.signal
      })

      if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}`)
      }

      return await response.text()
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        throw new Error('Request timeout')
      }
      throw error
    } finally {
      clearTimeout(timeout)
    }
  }

  private static validatePlaylistContent(content: string, sourceUrl: string): void {
    const normalized = content.trim()
    const looksLikePlaylist =
      normalized.startsWith('#EXTM3U') ||
      normalized.includes('#EXTINF:') ||
      normalized.includes('#EXT-X-STREAM-INF') ||
      normalized.includes('#EXT-X-TARGETDURATION:')

    if (!looksLikePlaylist) {
      throw new Error(`URL is not an M3U8 playlist: ${sourceUrl}`)
    }
  }

  private static parseMasterPlaylist(content: string, baseUrl: string): M3U8Playlist {
    const lines = content.split('\n')
    const items: MasterPlaylistItem[] = []
    let currentBandwidth = 0
    let currentResolution = ''
    let currentCodecs = ''
    let currentName = ''

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim()

      if (line.startsWith('#EXT-X-STREAM-INF:')) {
        const attrs = this.parseAttributes(line.replace('#EXT-X-STREAM-INF:', ''))
        currentBandwidth = parseInt(attrs.BANDWIDTH || '0')
        currentResolution = attrs.RESOLUTION || ''
        currentCodecs = attrs.CODECS || ''
        currentName = attrs.NAME || ''
      } else if (line && !line.startsWith('#')) {
        const absoluteUrl = this.resolveUrl(baseUrl, line)
        items.push({
          url: absoluteUrl,
          bandwidth: currentBandwidth,
          resolution: currentResolution,
          codecs: currentCodecs,
          name: currentName
        })
      }
    }

    return {
      isMaster: true,
      version: 3,
      targetDuration: 0,
      segments: items.map((item, index) => ({
        url: item.url,
        duration: 0,
        sequence: index,
        encrypted: false,
        key: null,
        discontinuity: false
      })) as any,
      keys: [],
      options: { items },
      raw: content
    }
  }

  private static parseMediaPlaylist(content: string, baseUrl: string): M3U8Playlist {
    const lines = content.split('\n')
    const segments: Segment[] = []
    let version = 3
    let targetDuration = 0
    let sequence = 0
    let currentKey: EncryptionKey | null = null
    let currentDuration = 0
    let currentTitle = ''
    let isDiscontinuity = false
    let initSegment: string | undefined

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim()

      if (line.startsWith('#EXT-X-VERSION:')) {
        version = parseInt(line.replace('#EXT-X-VERSION:', ''))
      } else if (line.startsWith('#EXT-X-TARGETDURATION:')) {
        targetDuration = parseInt(line.replace('#EXT-X-TARGETDURATION:', ''))
      } else if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
        sequence = parseInt(line.replace('#EXT-X-MEDIA-SEQUENCE:', ''))
      } else if (line.startsWith('#EXT-X-KEY:')) {
        const attrs = this.parseAttributes(line.replace('#EXT-X-KEY:', ''))
        if (attrs.METHOD === 'NONE' || !attrs.METHOD) {
          currentKey = null
        } else {
          currentKey = {
            method: attrs.METHOD || 'AES-128',
            uri: attrs.URI ? this.resolveUrl(baseUrl, attrs.URI) : '',
            iv: attrs.IV
          }
        }
      } else if (line.startsWith('#EXT-X-DISCONTINUITY')) {
        isDiscontinuity = true
      } else if (line.startsWith('#EXT-X-MAP:')) {
        const attrs = this.parseAttributes(line.replace('#EXT-X-MAP:', ''))
        if (attrs.URI) {
          initSegment = this.resolveUrl(baseUrl, attrs.URI)
        }
      } else if (line.startsWith('#EXTINF:')) {
        const parts = line.replace('#EXTINF:', '').split(',')
        currentDuration = parseFloat(parts[0])
        currentTitle = parts[1] || ''
      } else if (line.startsWith('#EXT-X-ENDLIST')) {
        break
      } else if (line && !line.startsWith('#')) {
        const absoluteUrl = this.resolveUrl(baseUrl, line)
        segments.push({
          url: absoluteUrl,
          duration: currentDuration,
          sequence,
          encrypted: currentKey !== null,
          key: currentKey,
          initSegment,
          discontinuity: isDiscontinuity,
          title: currentTitle
        })
        sequence++
        currentDuration = 0
        currentTitle = ''
        isDiscontinuity = false
        initSegment = undefined
      }
    }

    return {
      isMaster: false,
      version,
      targetDuration,
      segments,
      keys: currentKey ? [currentKey] : [],
      options: {},
      raw: content
    }
  }

  private static parseAttributes(line: string): Record<string, string> {
    const attrs: Record<string, string> = {}
    const regex = /([A-Z-]+)=(?:"([^"]*)"|([^,]+))/g
    let match

    while ((match = regex.exec(line)) !== null) {
      const key = match[1]
      const value = match[2] || match[3]
      attrs[key] = value.trim()
    }

    return attrs
  }

  private static resolveUrl(baseUrl: string, relativeUrl: string): string {
    try {
      if (relativeUrl.startsWith('http://') || relativeUrl.startsWith('https://')) {
        return relativeUrl
      }

      const base = new URL(baseUrl)
      if (relativeUrl.startsWith('/')) {
        base.pathname = relativeUrl
      } else {
        const basePath = base.pathname.substring(0, base.pathname.lastIndexOf('/') + 1)
        base.pathname = basePath + relativeUrl
      }

      return base.toString()
    } catch {
      return relativeUrl
    }
  }

  public static extractBaseUrl(m3u8Url: string): string {
    try {
      const url = new URL(m3u8Url)
      const pathParts = url.pathname.split('/')
      pathParts.pop()
      url.pathname = pathParts.join('/') + '/'
      return url.toString()
    } catch {
      return ''
    }
  }
}
