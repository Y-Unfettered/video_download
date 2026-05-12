const fs = require('fs')
const path = require('path')
const { _electron: electron } = require('playwright')

const appPath = path.resolve(__dirname, '..', 'release', 'win-unpacked', 'CatCatch Desktop.exe')
const downloadDir = path.join(process.env.USERPROFILE, 'Downloads')

function cleanupOldFiles() {
  for (const entry of fs.readdirSync(downloadDir)) {
    if (entry.startsWith('download_')) {
      try {
        fs.unlinkSync(path.join(downloadDir, entry))
      } catch {
        // Ignore locked leftovers.
      }
    }
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function ensureDouyinPlayback(page) {
  const webview = page.locator('webview')
  await webview.waitFor({ timeout: 30000 })

  await webview.evaluate((element) => {
    element.executeJavaScript(`
      (() => {
        const playAnyVideo = () => {
          document.querySelectorAll('video').forEach((video) => {
            video.muted = true;
            video.play?.().catch(() => undefined);
          });
        };

        const clickFirstPlayable = () => {
          const candidates = Array.from(document.querySelectorAll('a, div, li, button'));
          for (const candidate of candidates) {
            const text = (candidate.textContent || '').trim();
            if (!text) continue;
            if (text.includes('精选') || text.includes('推荐') || text.includes('播放')) {
              candidate.click();
              return;
            }
          }
        };

        playAnyVideo();
        clickFirstPlayable();
        setTimeout(playAnyVideo, 2000);
        setTimeout(playAnyVideo, 5000);
      })();
    `)
  })
}

async function waitForResourceRow(page) {
  const rowSelector = '.resource-card .el-table__body-wrapper tbody tr'
  for (let attempt = 0; attempt < 12; attempt++) {
    const count = await page.locator(rowSelector).count()
    if (count > 0) {
      return rowSelector
    }
    await ensureDouyinPlayback(page)
    await sleep(5000)
  }
  throw new Error('No captured resource rows appeared in the app')
}

async function clickFirstDownload(page, rowSelector) {
  const rowCount = await page.locator(rowSelector).count()
  for (let index = 0; index < rowCount; index++) {
    const row = page.locator(rowSelector).nth(index)
    const rowText = await row.textContent()
    if (!rowText) {
      continue
    }
    if (!rowText.toLowerCase().includes('video') && !rowText.toLowerCase().includes('audio')) {
      continue
    }
    await row.getByRole('button', { name: '下载' }).click()
    return
  }
  throw new Error('No downloadable video/audio resource row found')
}

async function waitForDownloadResult(page) {
  await page.waitForURL(/#\/downloads/, { timeout: 15000 })

  for (let attempt = 0; attempt < 24; attempt++) {
    const tableText = await page.locator('.downloads-card').textContent()
    if (tableText && tableText.includes('失败')) {
      throw new Error(`Download failed in app UI: ${tableText}`)
    }

    const files = fs.readdirSync(downloadDir).filter((entry) => entry.startsWith('download_'))
    if (files.length > 0) {
      const filePath = path.join(downloadDir, files[0])
      const stats = fs.statSync(filePath)
      if (stats.size > 0) {
        return { filePath, size: stats.size }
      }
    }

    await sleep(5000)
  }

  throw new Error('No downloaded file was created in the Downloads folder')
}

async function main() {
  cleanupOldFiles()

  const electronApp = await electron.launch({
    executablePath: appPath
  })

  try {
    const page = await electronApp.firstWindow()
    await page.waitForLoadState('domcontentloaded')
    await page.setViewportSize({ width: 1600, height: 1000 })

    await page.locator('.address-input input').fill('https://www.douyin.com/jingxuan')
    await page.getByRole('button', { name: '打开' }).click()

    const rowSelector = await waitForResourceRow(page)
    await clickFirstDownload(page, rowSelector)
    const result = await waitForDownloadResult(page)

    console.log(JSON.stringify({
      success: true,
      filePath: result.filePath,
      size: result.size
    }))
  } finally {
    await electronApp.close()
  }
}

main().catch((error) => {
  console.error(JSON.stringify({
    success: false,
    error: error.message
  }))
  process.exit(1)
})
