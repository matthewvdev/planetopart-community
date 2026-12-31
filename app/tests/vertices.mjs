import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, hasTouch: true })
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const feature = async () => (await state()).features[0]
const wait = () => page.waitForTimeout(400)
const edit = async (name, value) => {
  await field(name).fill(String(value))
  await field(name).press('Enter')
}
page.setDefaultTimeout(5500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await click('Polyline')
  await wait()
  for (const [x, y] of [
    [400, 310],
    [650, 310],
    [650, 550],
    [400, 550],
    [400, 310],
  ])
    await page.mouse.click(x, y)
  await wait()
  await edit('Height', 12)
  await click('Edit points')
  await wait()
  const center = async () => {
    // Rebuilding the shape hides the handle until the viewport has projected it.
    const handle = page.locator('[data-vertex]')
    await handle.waitFor({ state: 'visible' })
    return handle.evaluate((node) => {
      const r = node.getBoundingClientRect()
      return [r.x + r.width / 2, r.y + r.height / 2]
    })
  }
  const [x, y] = await center()
  const old = await feature()
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 60, y - 35, { steps: 6 })
  await page.mouse.up()
  await wait()
  const moved = await feature()
  assert.ok(moved.w > old.w && moved.d > old.d)
  await page.keyboard.press('Control+z')
  assert.deepEqual((await feature()).points, old.points)
  await page.keyboard.press('Control+y')
  assert.deepEqual((await feature()).points, moved.points)
  await click('Insert midpoint')
  assert.equal((await feature()).points.length, 5)
  await click('Delete point')
  assert.equal((await feature()).points.length, 4)
  await page.mouse.click(...(await center()))
  await field('Edit mode').selectOption('edge')
  await edit('Edge length', 37.5)
  assert.equal(Number(await field('Edge length').inputValue()), 37.5)
  await page.screenshot({ path: '../point-bar.png' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.keyboard.press('f')
  await wait()
  await field('Edit mode').selectOption('corner')
  await edit('Corner size', 3)
  await click('Round')
  assert.ok((await feature()).points.length > 6)
  await field('Edit mode').selectOption('point')
  await wait()
  await page.screenshot({ path: '../point-mobile.png' })
  const a = await page.locator('.point-bar').boundingBox(),
    b = await page.locator('.feedback').boundingBox()
  assert.ok(a.y > b.y + b.height)
  const [u, v] = await center()
  await page.touchscreen.tap(u, v)
  await click('Finish editing points')
  assert.equal((await feature()).h, 12)
  await wait()
  await page.reload()
  await page.locator('.arrow').waitFor()
  assert.ok((await feature()).points.length > 6)
  assert.deepEqual(errors, [])
  console.log(
    'vertex drag, undo, insert, remove, edge dimension, corner round, mobile layout and reload passed',
  )
} catch (err) {
  console.log((await page.locator('body').innerText()).slice(-600))
  await page.screenshot({ path: '../point-error.png' })
  throw err
} finally {
  await browser.close()
}
