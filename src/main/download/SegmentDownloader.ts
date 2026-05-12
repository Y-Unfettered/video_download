import { session } from 'electron'
import log from 'electron-log'

const BROWSER_PARTITION = 'persist:catcatch-browser'

export class SegmentDownloader {
  private url: string
  private headers: Record<string, string>
  private totalSize = 0

  constructor(url: string, headers?: Record<string, string>) {
    this.url = url
    this.headers = {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      ...headers
    }
  }

  public async download(
    onProgress?: (downloaded: number, total: number) => void
  ): Promise<ArrayBuffer> {
    const captureSession = session.fromPartition(BROWSER_PARTITION)
    const timeoutMs = 60000
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const response = await captureSession.fetch(this.url, {
        method: 'GET',
        headers: this.headers,
        signal: controller.signal
      })

      if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}`)
      }

      this.totalSize = Number(response.headers.get('content-length') || '0')
      if (!response.body) {
        const buffer = await response.arrayBuffer()
        onProgress?.(buffer.byteLength, this.totalSize)
        return buffer
      }

      const reader = response.body.getReader()
      const chunks: Uint8Array[] = []
      let downloaded = 0

      while (true) {
        const { done, value } = await reader.read()
        if (done) {
          break
        }

        if (value) {
          chunks.push(value)
          downloaded += value.byteLength
          onProgress?.(downloaded, this.totalSize)
        }
      }

      const merged = new Uint8Array(downloaded)
      let offset = 0
      for (const chunk of chunks) {
        merged.set(chunk, offset)
        offset += chunk.byteLength
      }

      return merged.buffer
    } catch (error) {
      if ((error as Error).name === 'AbortError') {
        throw new Error('Download timeout')
      }
      log.error('Download request failed:', error)
      throw error
    } finally {
      clearTimeout(timeout)
    }
  }

  public getTotalSize(): number {
    return this.totalSize
  }
}
