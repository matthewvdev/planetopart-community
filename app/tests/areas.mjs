import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, hasTouch: true })
const click = async (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const wait = async () => page.waitForTimeout(375)
const tap = (x, y) => page.touchscreen.tap(x, y)
const edit = async (name, value) => {
  await field(name).fill('' + value)
  await field(name).press('Enter')
}
page.setDefaultTimeout(6000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await click('Stay in 2D')
  await wait()
  await tap(300, 280)
  await tap(565, 575)
  await tap(460, 310)
  await tap(735, 545)
  await click('Regions')
  await wait()
  assert.equal(await page.locator('[data-region]').count(), 3)
  await tap(500, 414)
  await tap(650, 414)
  await wait()
  assert.equal(await page.locator('[data-picked=true]').count(), 2)
  await page.screenshot({ path: '../regions.png' })
  await tap(650, 414)
  await edit('Region height', '1 in')
  await click('Extrude')
  await wait()
  const first = (await state()).features
  assert.deepEqual(
    first.map((f) => f.hidden),
    [true, true, false],
  )
  assert.equal(first[2].h, 25.4)
  assert.equal(first[2].w, first[0].x + first[0].w / 2 - first[1].x + first[1].w / 2)
  await page.keyboard.press('Control+z')
  await wait()
  assert.deepEqual(
    (await state()).features.map((f) => f.hidden),
    [false, false],
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await click('Regions')
  await wait()
  await page.keyboard.press('f')
  await wait()
  const rect = await page.locator('[data-region]').last().boundingBox()
  await tap(rect.x + rect.width / 2, rect.y + rect.height / 2)
  await wait()
  const a = await page.locator('.region-bar').boundingBox(),
    b = await page.locator('.feedback').boundingBox()
  assert.ok(a.y > b.y + b.height)
  await page.screenshot({ path: '../regions-mobile.png' })
  await click('Extrude 1')
  await wait()
  assert.equal((await state()).features[2].h, 10)
  assert.deepEqual(errors, [])
  console.log('drawing and selecting overlapping areas, toggling, extrusion, undo and mobile touch passed')
} catch (err) {
  console.log((await page.locator('body').innerText()).slice(-420))
  await page.screenshot({ path: '../regions-error.png' })
  throw err
} finally {
  await browser.close()
}
