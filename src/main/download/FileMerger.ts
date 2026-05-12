import * as fs from 'fs'
import * as path from 'path'
import log from 'electron-log'

export interface DownloadSegment {
  url: string
  index: number
  data?: ArrayBuffer
}

export interface MergeOptions {
  mimeType?: string
  resourceType?: 'video' | 'audio' | 'image' | 'm3u8' | 'mpd'
}

export class FileMerger {
  public async mergeSegments(
    segments: DownloadSegment[],
    fileName: string,
    outputDir: string,
    options?: MergeOptions
  ): Promise<string> {
    if (segments.length === 0) {
      throw new Error('No segments to merge')
    }

    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true })
    }

    const outputPath = path.join(outputDir, fileName)
    const firstSegment = segments[0]
    const extension = this.detectExtension(firstSegment.url, options)

    let finalPath = outputPath
    if (!outputPath.toLowerCase().endsWith(`.${extension}`)) {
      finalPath = `${outputPath}.${extension}`
    }

    log.info(`Merging ${segments.length} segments to ${finalPath}`)

    const writeStream = fs.createWriteStream(finalPath)
    for (const segment of segments.sort((a, b) => a.index - b.index)) {
      if (segment.data) {
        writeStream.write(Buffer.from(segment.data))
      }
    }

    return new Promise((resolve, reject) => {
      writeStream.end(() => {
        log.info(`Merge completed: ${finalPath}`)
        resolve(finalPath)
      })

      writeStream.on('error', (err) => {
        log.error('Write stream error:', err)
        reject(err)
      })
    })
  }

  private detectExtension(url: string, options?: MergeOptions): string {
    try {
      const urlObj = new URL(url)
      const pathname = urlObj.pathname
      const lastDot = pathname.lastIndexOf('.')

      if (lastDot > -1) {
        return pathname.substring(lastDot + 1).toLowerCase()
      }

      const mimeTypeQuery = urlObj.searchParams.get('mime_type')?.toLowerCase()
      if (mimeTypeQuery === 'video_mp4') {
        return 'mp4'
      }
      if (mimeTypeQuery === 'audio_mp4') {
        return 'm4a'
      }
    } catch {
      // Ignore malformed URLs and fallback to metadata below.
    }

    const mimeType = options?.mimeType?.toLowerCase()
    if (mimeType) {
      if (mimeType.includes('application/x-mpegurl')) {
        return 'm3u8'
      }
      if (mimeType.includes('application/dash+xml')) {
        return 'mpd'
      }
      if (mimeType.includes('video/mp4')) {
        return 'mp4'
      }
      if (mimeType.includes('audio/mp4')) {
        return 'm4a'
      }
      if (mimeType.startsWith('video/')) {
        return mimeType.split('/')[1]
      }
      if (mimeType.startsWith('audio/')) {
        return mimeType.split('/')[1]
      }
    }

    if (options?.resourceType === 'audio') {
      return 'm4a'
    }
    if (options?.resourceType === 'video') {
      return 'mp4'
    }

    return 'ts'
  }

  public async deleteTempFiles(filePaths: string[]): Promise<void> {
    for (const filePath of filePaths) {
      try {
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath)
          log.info(`Deleted temp file: ${filePath}`)
        }
      } catch (error) {
        log.error(`Failed to delete temp file ${filePath}:`, error)
      }
    }
  }
}
