# CatCatch Desktop v1.0

`CatCatch Desktop` 是一个基于 Electron 的 Windows 桌面视频下载工具。  
这个版本聚焦于先把最基础的下载能力做通：在应用内嵌浏览器中打开页面、抓取页面里的视频资源、直接下载可用的视频文件。

## v1.0 已实现

- 内嵌浏览器访问视频页面
- 页面网络请求抓取
- 页面脚本注入式资源发现
- 抖音页面基础视频资源抓取
- 直链视频下载到本地
- 基础 `m3u8` 解析与下载
- 下载任务列表与状态反馈
- Windows 可执行包构建

## v1.0 当前定位

这是一个 `v1.0` 基础可用版本，目标是优先打通“打开页面 -> 抓到资源 -> 下载视频”这条主链路。  
当前已经验证通过的核心场景是：在应用内嵌浏览器中打开抖音视频页，抓到 `VIDEO` 资源后直接下载 `mp4` 文件。

## 暂未覆盖

- DRM / 强加密视频
- 复杂 `blob` 资源完整导出
- 所有站点的 `MSE` 流媒体完整还原
- 全量还原原始浏览器插件的全部能力
- 批量下载优化和高级转码工作流

## 技术栈

- Electron 28
- Vue 3
- Vite 5
- Element Plus
- TypeScript

## 本地开发

安装依赖：

```bash
npm install
```

开发模式：

```bash
npm run electron:dev
```

构建 Windows 包：

```bash
npm run electron:build:win
```

构建产物默认输出到：

- `release/win-unpacked/`
- `release/CatCatch Desktop-1.0.0-win.zip`

## 使用方式

1. 启动应用。
2. 在左侧进入“内嵌浏览器”。
3. 打开目标视频页面，例如抖音视频页。
4. 等右侧资源列表出现 `VIDEO` 或可识别媒体资源。
5. 点击“下载”开始保存到本地。

如果资源类型是真正的 `m3u8` 播放列表，可以进入 `M3U8 解析` 页面处理。  
如果抓到的是普通视频直链，不需要再走 `M3U8 解析`。

## 自动化验证

项目包含一个基础自动化验证脚本：

```bash
node .\scripts\test-douyin-download.js
```

它会启动打包后的应用，打开抖音页面，尝试抓取资源并执行一次下载，用于回归验证基础链路是否正常。

## 仓库说明

以下内容不会上传到 Git 仓库：

- `node_modules`
- `dist`
- `release`
- 本地日志
- 本地下载测试产物

## License

MIT
