import { spawn, ChildProcess } from 'child_process'
import * as path from 'path'
import * as fs from 'fs'
import log from 'electron-log'

export interface FFmpegOptions {
  inputFiles?: string[]
  outputFile: string
  codec?: string
  bitrate?: string
  resolution?: string
  audioCodec?: string
  customArgs?: string[]
}

export interface VideoInfo {
  duration: number
  width: number
  height: number
  codec: string
  bitrate: number
  fps: number
  format: string
}

export class FFmpegWrapper {
  private static ffmpegPath: string = 'ffmpeg'
  private static ffprobePath: string = 'ffprobe'

  public static setPath(ffmpegPath: string): void {
    this.ffmpegPath = ffmpegPath
    this.ffprobePath = path.join(path.dirname(ffmpegPath), 'ffprobe')
    log.info(`FFmpeg path set to: ${ffmpegPath}`)
  }

  public static async getVersion(): Promise<string> {
    return new Promise((resolve, reject) => {
      const proc = spawn(this.ffmpegPath, ['-version'])

      let output = ''

      proc.stdout.on('data', (data) => {
        output += data.toString()
      })

      proc.on('close', (code) => {
        if (code === 0) {
          const match = output.match(/ffmpeg version ([^\s]+)/)
          resolve(match ? match[1] : 'unknown')
        } else {
          reject(new Error('FFmpeg not found'))
        }
      })

      proc.on('error', (err) => {
        reject(err)
      })
    })
  }

  public static async mergeToMp4(
    inputFiles: string[],
    outputFile: string,
    onProgress?: (percent: number) => void
  ): Promise<void> {
    if (inputFiles.length === 0) {
      throw new Error('No input files')
    }

    // 确保输出目录存在
    const outputDir = path.dirname(outputFile)
    if (!fs.existsSync(outputDir)) {
      fs.mkdirSync(outputDir, { recursive: true })
    }

    log.info(`Merging ${inputFiles.length} files to ${outputFile}`)

    return new Promise((resolve, reject) => {
      const args: string[] = []

      // 添加所有输入文件
      for (const file of inputFiles) {
        args.push('-i', file)
      }

      // 合并策略：如果是 TS 文件，先转换为 MP4
      if (inputFiles[0].endsWith('.ts')) {
        args.push('-c', 'copy')
        args.push('-bsf:a', 'aac_adtstoasc')
      } else {
        args.push('-c', 'copy')
      }

      args.push('-y', outputFile)

      const proc = spawn(this.ffmpegPath, args)

      let stderr = ''

      proc.stderr.on('data', (data) => {
        stderr += data.toString()

        // 解析进度
        if (onProgress && stderr.includes('time=')) {
          const timeMatch = stderr.match(/time=(\d+):(\d+):(\d+)\.(\d+)/)
          const durationMatch = stderr.match(/Duration: (\d+):(\d+):(\d+)/)

          if (timeMatch && durationMatch) {
            const currentTime =
              parseInt(timeMatch[1]) * 3600 +
              parseInt(timeMatch[2]) * 60 +
              parseInt(timeMatch[3])

            const totalDuration =
              parseInt(durationMatch[1]) * 3600 +
              parseInt(durationMatch[2]) * 60 +
              parseInt(durationMatch[3])

            if (totalDuration > 0) {
              const percent = (currentTime / totalDuration) * 100
              onProgress(Math.min(percent, 100))
            }
          }
        }
      })

      proc.on('close', (code) => {
        if (code === 0) {
          log.info(`Merge completed: ${outputFile}`)
          resolve()
        } else {
          log.error(`Merge failed with code ${code}: ${stderr}`)
          reject(new Error(`FFmpeg exited with code ${code}`))
        }
      })

      proc.on('error', (err) => {
        log.error('FFmpeg spawn error:', err)
        reject(err)
      })
    })
  }

  public static async extractAudio(
    inputFile: string,
    outputFile: string
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const args = [
        '-i', inputFile,
        '-vn',
        '-acodec', 'copy',
        '-y', outputFile
      ]

      const proc = spawn(this.ffmpegPath, args)

      proc.on('close', (code) => {
        if (code === 0) {
          resolve()
        } else {
          reject(new Error(`FFmpeg exited with code ${code}`))
        }
      })

      proc.on('error', reject)
    })
  }

  public static async getVideoInfo(filePath: string): Promise<VideoInfo> {
    return new Promise((resolve, reject) => {
      const args = [
        '-v', 'quiet',
        '-print_format', 'json',
        '-show_format',
        '-show_streams',
        filePath
      ]

      const proc = spawn(this.ffprobePath, args)

      let output = ''

      proc.stdout.on('data', (data) => {
        output += data.toString()
      })

      proc.on('close', (code) => {
        if (code === 0) {
          try {
            const info = JSON.parse(output)
            const videoStream = info.streams?.find((s: any) => s.codec_type === 'video')

            resolve({
              duration: parseFloat(info.format?.duration || '0'),
              width: videoStream?.width || 0,
              height: videoStream?.height || 0,
              codec: videoStream?.codec_name || 'unknown',
              bitrate: parseInt(info.format?.bit_rate || '0'),
              fps: this.parseFrameRate(videoStream?.r_frame_rate || '0'),
              format: info.format?.format_name || 'unknown'
            })
          } catch (error) {
            reject(error)
          }
        } else {
          reject(new Error(`FFprobe exited with code ${code}`))
        }
      })

      proc.on('error', reject)
    })
  }

  private static parseFrameRate(frameRate: string): number {
    // 解析形如 "30000/1001" 的帧率字符串
    if (!frameRate || frameRate === '0') return 0

    if (frameRate.includes('/')) {
      const [numerator, denominator] = frameRate.split('/').map(Number)
      if (denominator !== 0) {
        return numerator / denominator
      }
    }

    return parseFloat(frameRate) || 0
  }

  public static async transcode(
    inputFile: string,
    outputFile: string,
    options: FFmpegOptions,
    onProgress?: (percent: number) => void
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const args: string[] = ['-i', inputFile]

      // 视频编码器
      if (options.codec) {
        args.push('-c:v', options.codec)
      }

      // 音频编码器
      if (options.audioCodec) {
        args.push('-c:a', options.audioCodec)
      }

      // 比特率
      if (options.bitrate) {
        args.push('-b:v', options.bitrate)
      }

      // 分辨率
      if (options.resolution) {
        args.push('-s', options.resolution)
      }

      // 自定义参数
      if (options.customArgs) {
        args.push(...options.customArgs)
      }

      args.push('-y', outputFile)

      const proc = spawn(this.ffmpegPath, args)

      proc.on('close', (code) => {
        if (code === 0) {
          resolve()
        } else {
          reject(new Error(`FFmpeg exited with code ${code}`))
        }
      })

      proc.on('error', reject)
    })
  }
}
