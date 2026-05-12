import * as http from 'http'
import * as https from 'https'
import * as net from 'net'
import * as url from 'url'
import { EventEmitter } from 'events'
import { RequestInterceptor } from './RequestInterceptor'
import log from 'electron-log'

export class ProxyServer extends EventEmitter {
  private server: http.Server | null = null
  private port: number
  private enableHttps: boolean
  private interceptor: RequestInterceptor
  private requestCount: number = 0

  constructor(port: number = 8888, enableHttps: boolean = true) {
    super()
    this.port = port
    this.enableHttps = enableHttps
    this.interceptor = new RequestInterceptor()
  }

  async start(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        this.handleHttpRequest(req, res)
      })

      this.server.on('connect', (req, clientSocket, head) => {
        this.handleConnectRequest(req, clientSocket, head)
      })

      this.server.on('error', (err) => {
        log.error('Proxy server error:', err)
        reject(err)
      })

      this.server.listen(this.port, '127.0.0.1', () => {
        log.info(`Proxy server listening on 127.0.0.1:${this.port}`)
        resolve()
      })
    })
  }

  async stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => {
          log.info('Proxy server stopped')
          this.server = null
          resolve()
        })
      } else {
        resolve()
      }
    })
  }

  getPort(): number {
    return this.port
  }

  private handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse) {
    this.requestCount++

    // 解析请求URL
    const parsedUrl = url.parse(req.url || '')
    const options: http.RequestOptions = {
      hostname: parsedUrl.hostname,
      port: parsedUrl.port || (parsedUrl.protocol === 'https:' ? 443 : 80),
      path: parsedUrl.path,
      method: req.method,
      headers: { ...req.headers }
    }

    // 拦截请求
    const intercepted = this.interceptor.interceptRequest({
      url: req.url || '',
      method: req.method || 'GET',
      headers: req.headers,
      host: options.hostname || ''
    })

    if (intercepted && intercepted.blocked) {
      res.writeHead(403, { 'Content-Type': 'text/plain' })
      res.end('Forbidden')
      return
    }

    // 转发请求
    const proxyReq = (parsedUrl.protocol === 'https:' ? https : http).request(options, (proxyRes) => {
      // 处理响应
      this.handleResponse(req, proxyRes, res)
    })

    proxyReq.on('error', (err) => {
      log.error('Proxy request error:', err)
      res.writeHead(502, { 'Content-Type': 'text/plain' })
      res.end('Bad Gateway')
    })

    req.pipe(proxyReq)
  }

  private handleConnectRequest(req: http.IncomingMessage, clientSocket: net.Socket, head: Buffer) {
    if (!this.enableHttps) {
      clientSocket.write('HTTP/1.1 403 Forbidden\r\n\r\n')
      clientSocket.destroy()
      return
    }

    const parsedUrl = url.parse(`https://${req.url}`)
    const options: net.NetConnectOpts = {
      host: parsedUrl.hostname || '',
      port: parseInt(parsedUrl.port || '443')
    }

    const serverSocket = net.connect(options, () => {
      clientSocket.write('HTTP/1.1 200 Connection Established\r\n\r\n')
      serverSocket.write(head)
      serverSocket.pipe(clientSocket)
      clientSocket.pipe(serverSocket)
    })

    serverSocket.on('error', (err) => {
      log.error('HTTPS tunnel error:', err)
      clientSocket.destroy()
    })
  }

  private handleResponse(
    req: http.IncomingMessage,
    proxyRes: http.IncomingMessage,
    res: http.ServerResponse
  ) {
    // 检查是否是媒体资源
    const resource = this.interceptor.detectMediaResource({
      url: req.url || '',
      method: req.method || 'GET',
      headers: req.headers
    }, {
      statusCode: proxyRes.statusCode || 0,
      headers: proxyRes.headers
    })

    if (resource) {
      // 发送资源发现事件
      this.emit('resource', resource)
    }

    // 转发响应头
    res.writeHead(proxyRes.statusCode || 200, proxyRes.headers)

    // 转发响应体
    proxyRes.pipe(res)

    proxyRes.on('error', (err) => {
      log.error('Response error:', err)
      res.end()
    })
  }
}
