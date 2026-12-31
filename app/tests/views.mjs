import { chromium } from 'playwright-core'
const b = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-unsafe-swiftshader'] })
const page = await b.newPage({ viewport: { width: 1440, height: 900 } })
page.on('console', (m) => {
  if (m.type() !== 'debug') console.log(m.text().slice(0, 1000))
})
page.on('pageerror', (err) => console.log(err))
await page.goto(process.argv[2] || 'http://127.0.0.1:5274/')
await page.waitForTimeout(1400)
for (const [width, height] of [
  [1440, 900],
  [390, 844],
  [1100, 700],
]) {
  await page.setViewportSize({ width, height })
  await page.waitForTimeout(450)
  await page.screenshot({ path: '../view' + width + '.png' })
}
await b.close()
