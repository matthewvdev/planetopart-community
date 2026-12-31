// A delayed mouse click after pointer-up used to open CAD home underneath
// the watch's second dot. Check both the browser events and the actual model.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { workWatchStep, readLocal } from './watch-workflow.mjs'
const base = process.argv[2] || 'http://127.0.0.1:5281/'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  for (const [width, height, rate] of [
    [320, 660, 3],
    [320, 568, 1],
    [390, 702, 2],
  ]) {
    const page = await browser.newPage({ viewport: { width, height }, hasTouch: true })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate })
    await page.addInitScript(() => {
      const taps = []
      window.canvasTaps = taps
      addEventListener('touchend', (event) => {
        if (event.target.matches('canvas[aria-label="3D modeling workspace"]'))
          taps.push({ ended: event.defaultPrevented })
      })
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    try {
      await page.goto(base + '?tutorial=watch-insert', { timeout: 60000 })
      await workWatchStep(page, 'watch-insert', true)
      await page.locator('.coach[data-task="watch-insert"][data-checked=true]').waitFor()
      assert.deepEqual(await page.evaluate(() => window.canvasTaps), [{ ended: true }, { ended: true }])
      const doc = await readLocal(page)
      assert.equal(doc.features.at(-1).w, 35.6)
      assert.equal(doc.features.at(-1).h, 0.6)
      await page.locator('.coach-go').tap()
      await page.locator('.coach[data-task="watch-paint"]').waitFor()
      assert.deepEqual(errors, [])
      console.log(width, height, rate + 'x slower', 'tap, sketch, extrude and next lesson passed')
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
