import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 840 } })
const click = async (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const wait = async () => page.waitForTimeout(380)
page.setDefaultTimeout(6000)
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await wait()
  const select = async (tool) => {
    await field('Sketch shape').selectOption(tool)
    await wait()
  }
  await click('Stay in 2D')
  await select('regular')
  await page.mouse.click(488, 435)
  await page.mouse.click(625, 435)
  assert.equal((await state()).features[0].points.length, 6)
  await select('slot')
  await page.mouse.move(490, 435)
  await wait()
  assert.ok((await page.locator('#guides').textContent()).includes('Center'))
  await page.screenshot({ path: '../snap.png' })
  await page.mouse.click(490, 435)
  await page.mouse.click(610, 340)
  await wait()
  const f = (await state()).features[1]
  assert.equal(f.shape, 'rect')
  assert.equal(f.radius, 5)
  await select('freehand')
  await page.mouse.move(880, 550)
  await page.mouse.down()
  for (let i = 0; i <= 70; i++)
    await page.mouse.move(
      800 + 80 * Math.cos((2 * Math.PI * i) / 70),
      550 + 80 * Math.sin((2 * Math.PI * i) / 70),
    )
  await page.mouse.up()
  await wait()
  assert.equal((await state()).features[2].shape, 'circle')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('header .add').click()
  await wait()
  await page.screenshot({ path: '../mobile-sketch.png' })
  const a = await page.locator('.draw-options').boundingBox(),
    b = await page.locator('.feedback').boundingBox()
  assert.ok(a.y > b.y + b.height)
  console.log('polygon, slotted hole, center snap, freehand circle, mobile sketch layout passed')
} finally {
  await browser.close()
}
