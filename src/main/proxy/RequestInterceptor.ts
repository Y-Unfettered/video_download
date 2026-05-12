import * as http from 'http'
import log from 'electron-log'

export interface RequestInfo {
  url: string
  method: string
  headers: http.IncomingHttpHeaders
  host: string
}

export interface ResponseInfo {
  statusCode: number
  headers: http.IncomingHttpHeaders
}

export interface MediaResource {
  url: string
  type: 'video' | 'audio' | 'image' | 'm3u8' | 'mpd'
  extension: string
  mimeType: string
  size?: number
  host: string
  timestamp: number
  headers?: Record<string, string>
}

export class RequestInterceptor {
  private mediaExtensions = [
    '.m3u8',
    '.ts',
    '.mp4',
    '.webm',
    '.mkv',
    '.avi',
    '.mov',
    '.mpd',
    '.mp3',
    '.aac',
    '.ogg',
    '.wav',
    '.flac',
    '.m4a'
  ]

  private mimeTypePatterns = [
    /^video\//,
    /^audio\//,
    /^application\/x-mpegurl/,
    /^application\/dash\+xml/,
    /^application\/vnd\.ms-sstr\+xml/
  ]

  private urlPatterns = [
    /\/playlist\.m3u8/i,
    /\/master\.m3u8/i,
    /\/media_\d+\.m3u8/i,
    /\.ts\?/i,
    /\/seg_\d+\.ts/i,
    /\/chunk_/i,
    /\/dash\//i,
    /\/hls\//i
  ]

  private blacklist: string[] = [
    'google-analytics.com',
    'googletagmanager.com',
    'facebook.net',
    'doubleclick.net'
  ]

  public interceptRequest(req: RequestInfo): { blocked?: boolean; modified?: RequestInfo } {
    const host = req.host.toLowerCase()
    if (this.blacklist.some((domain) => host.includes(domain))) {
      return { blocked: true }
    }

    return {}
  }

  public detectMediaResource(req: RequestInfo, res: ResponseInfo): MediaResource | null {
    const requestUrl = req.url
    const contentType = this.normalizeMimeType(res.headers['content-type'])

    if (this.matchesUrlPattern(requestUrl)) {
      return this.createResourceFromUrl(requestUrl, req.headers, contentType)
    }

    const ext = this.getExtension(requestUrl)
    if (ext && this.isMediaExtension(ext)) {
      return this.createResourceFromUrl(requestUrl, req.headers, contentType)
    }

    if (contentType && this.matchesMimeType(contentType)) {
      return this.createResourceFromUrl(requestUrl, req.headers, contentType)
    }

    return null
  }

  private matchesUrlPattern(urlString: string): boolean {
    try {
      const parsedUrl = new URL(urlString, 'http://localhost')
      const path = parsedUrl.pathname.toLowerCase()
      const fullUrl = urlString.toLowerCase()

      return this.urlPatterns.some((pattern) => pattern.test(path) || pattern.test(fullUrl))
    } catch {
      return false
    }
  }

  private getExtension(urlString: string): string | null {
    try {
      const parsedUrl = new URL(urlString, 'http://localhost')
      const pathname = parsedUrl.pathname
      const lastDot = pathname.lastIndexOf('.')

      if (lastDot === -1 || lastDot === pathname.length - 1) {
        return null
      }

      return pathname.substring(lastDot).toLowerCase()
    } catch {
      return null
    }
  }

  private isMediaExtension(ext: string): boolean {
    return this.mediaExtensions.includes(ext.toLowerCase())
  }

  private matchesMimeType(contentType: string): boolean {
    return this.mimeTypePatterns.some((pattern) => pattern.test(contentType))
  }

  private createResourceFromUrl(
    urlString: string,
    headers?: http.IncomingHttpHeaders,
    responseContentType?: string
  ): MediaResource {
    let type: MediaResource['type'] = 'video'
    let mimeType = 'video/mp2t'
    let ext = this.getExtension(urlString) || '.ts'

    const queryMimeType = this.getQueryMimeType(urlString)
    const detectedMimeType = queryMimeType || responseContentType

    if (!this.getExtension(urlString) && detectedMimeType) {
      if (detectedMimeType === 'application/x-mpegurl') {
        ext = '.m3u8'
      } else if (detectedMimeType === 'application/dash+xml') {
        ext = '.mpd'
      } else if (detectedMimeType === 'video/mp4') {
        ext = '.mp4'
      } else if (detectedMimeType === 'audio/mp4') {
        ext = '.m4a'
      }
    }

    switch (ext.toLowerCase()) {
      case '.m3u8':
        type = 'm3u8'
        mimeType = 'application/x-mpegurl'
        break
      case '.mpd':
        type = 'mpd'
        mimeType = 'application/dash+xml'
        break
      case '.mp4':
      case '.webm':
      case '.mkv':
      case '.avi':
      case '.mov':
        type = 'video'
        mimeType = `video/${ext.substring(1)}`
        break
      case '.mp3':
      case '.aac':
      case '.ogg':
      case '.wav':
      case '.flac':
      case '.m4a':
        type = 'audio'
        mimeType = `audio/${ext.substring(1)}`
        break
      case '.ts':
        type = 'video'
        mimeType = 'video/mp2t'
        break
    }

    if (detectedMimeType) {
      mimeType = detectedMimeType

      if (detectedMimeType === 'application/x-mpegurl') {
        type = 'm3u8'
      } else if (detectedMimeType === 'application/dash+xml') {
        type = 'mpd'
      } else if (detectedMimeType.startsWith('audio/')) {
        type = 'audio'
      } else if (detectedMimeType.startsWith('video/')) {
        type = 'video'
      }
    }

    try {
      const parsedUrl = new URL(urlString, 'http://localhost')
      return {
        url: urlString,
        type,
        extension: ext.substring(1),
        mimeType,
        host: parsedUrl.hostname,
        timestamp: Date.now(),
        headers: this.extractRelevantHeaders(headers)
      }
    } catch (error) {
      log.warn('Failed to parse resource URL:', error)
      return {
        url: urlString,
        type,
        extension: ext.substring(1),
        mimeType,
        host: 'unknown',
        timestamp: Date.now(),
        headers: this.extractRelevantHeaders(headers)
      }
    }
  }

  private getQueryMimeType(urlString: string): string | undefined {
    try {
      const parsedUrl = new URL(urlString, 'http://localhost')
      const mimeType = parsedUrl.searchParams.get('mime_type')?.toLowerCase()

      if (mimeType === 'video_mp4') {
        return 'video/mp4'
      }
      if (mimeType === 'audio_mp4') {
        return 'audio/mp4'
      }
    } catch {
      return undefined
    }

    return undefined
  }

  private normalizeMimeType(contentType?: string | string[]): string | undefined {
    if (!contentType) {
      return undefined
    }

    const raw = Array.isArray(contentType) ? contentType[0] : contentType
    return raw.split(';')[0].trim().toLowerCase()
  }

  private extractRelevantHeaders(headers?: http.IncomingHttpHeaders): Record<string, string> {
    if (!headers) {
      return {}
    }

    const relevantHeaders: Record<string, string> = {}
    const neededHeaders = ['referer', 'origin', 'user-agent', 'cookie']

    for (const header of neededHeaders) {
      const value = headers[header]
      if (typeof value === 'string') {
        relevantHeaders[header] = value
      } else if (Array.isArray(value)) {
        relevantHeaders[header] = value.join('; ')
      }
    }

    return relevantHeaders
  }
}
