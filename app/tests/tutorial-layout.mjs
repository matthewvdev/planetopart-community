import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const url = process.argv.find((u) => u.startsWith('http')) || pathToFileURL('standalone/index.html').href
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const page = await browser.newPage({ viewport: { width: 320, height: 568 }, hasTouch: true })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(11000)
const wait = (ms) => page.waitForTimeout(ms)
const snap = async (name) => {
  const { width, height } = page.viewportSize()
  await wait(570)
  const { over, viewport, targets } = await page.evaluate(() => {
    const elements = [
      ...document.querySelectorAll(
        '.coach,.coach-controls,.coach-line,.course,.dialog.learn,.profile-bar,.coach-pop,.path-panel,.dialog.report,.ptp-report,.course-tabs,.course-choices,.course-hero,header',
      ),
    ]
    const over = elements
      .filter((e) => e.scrollWidth > e.clientWidth + 3 || e.getBoundingClientRect().right > innerWidth + 1)
      .map((e) => e.className)
    const v = document.querySelector('.viewport').getBoundingClientRect()
    const targets = [...document.querySelectorAll('[data-target]>circle:first-of-type')].map((e) => {
      const t = e.getBoundingClientRect(),
        x = t.x + t.width / 2,
        y = t.y + t.height / 2
      return [Math.round(x), Math.round(y), document.elementFromPoint(x, y)?.tagName]
    })
    return { over, viewport: [v.width, v.height], targets }
  })
  console.log(name, width, height, JSON.stringify({ over, viewport, targets }))
  await page.screenshot({ path: '../' + engine + '-layout-' + name + '-' + width + '.png' })
  if (over.length) errors.push([name, width, over])
  return targets
}
const sizes = [
  [320, 568],
  [360, 640],
  [844, 390],
  [667, 375],
  [768, 1024],
  [1024, 650],
]
try {
  for (const task of ['close', 'raise', 'learn']) {
    await page.goto(url + '?tutorial=' + task)
    await page.locator(task === 'learn' ? '.dialog.learn' : '.coach[data-task=' + task + ']').waitFor()
    await wait(530)
    if (task === 'raise') {
      const b = await page.locator('[data-area=closed]').first().boundingBox()
      await page.touchscreen.tap(b.x + b.width * 0.38, b.y + b.height * 0.52)
      await page.locator('[data-profile-pull=ready]').waitFor()
    }
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      await snap(task)
    }
    if (task === 'close') {
      await page.setViewportSize({ width: 320, height: 568 })
      await wait(680)
      for (const n of [1, 2, 3, 1]) {
        const b = await page
          .locator('[data-target="' + n + '"]>circle')
          .first()
          .boundingBox()
        await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
        await wait(200)
      }
      await snap('closed')
      await page.locator('.coach[data-checked=true]').waitFor()
      await page.locator('.coach').getByRole('button', { name: 'Next' }).tap()
      await wait(560)
      const outline = await page.locator('[data-area=closed]').first().boundingBox()
      // Reproduce the 18 px touch radius consuming the entire blue triangle
      // in the still-open sketch workspace. Check both the edge and the fill.
      await page.touchscreen.tap(outline.x, outline.y + outline.height * 0.5)
      await page.getByLabel('Curve size', { exact: true }).waitFor()
      await page.touchscreen.tap(outline.x + outline.width / 3, outline.y + outline.height * 0.5)
      await page.locator('[data-profile-pull=ready]').waitFor()
      await wait(650)
      await page.locator('.profile-bar button.primary').tap()
      await page.locator('.coach[data-task=raise][data-checked=true]').waitFor()
      await snap('raised')
    }
  }
  assert.deepEqual(errors, [])
  console.log(engine, 'Compact tutorial panels and touch targets passed.')
} finally {
  await browser.close()
}
