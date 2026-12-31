// Optional layout audit for the production build.
import { chromium } from 'playwright-core'
const url = process.argv[2] || 'http://127.0.0.1:5292/'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 840 } })
  await page.goto(url + '#editor')
  await page.locator('.arrow').waitFor()
  for (const [width, height] of [
    [1366, 900],
    [1280, 840],
    [1180, 820],
    [1366, 768],
    [1280, 720],
    [920, 660],
    [1440, 1080],
    [1680, 1300],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(160)
    const info = await page.evaluate(() => {
      const dimensions = (selector) => {
        const el = document.querySelector(selector)
        if (!el) return '-'
        const { x, y, width, height } = el.getBoundingClientRect()
        return [x, y, width, height, el.scrollHeight].map(Math.round).join(',')
      }
      return ['.toolbar', '.tool-tray', '.tool', '.tool-help-launch', '.tool-page'].map(dimensions).join(' / ')
    })
    console.log(width, height, info)
    if (process.env.PTP_GUIDE_DIR)
      await page.screenshot({ path: process.env.PTP_GUIDE_DIR + '/tool-layout-' + height + '.png' })
  }
} finally {
  await browser.close()
}
