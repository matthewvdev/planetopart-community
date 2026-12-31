import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, hasTouch: true })
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const wait = () => page.waitForTimeout(360)
const amount = async (n) => {
  await page.keyboard.type(String(n))
  assert.equal(await field('Tool amount').inputValue(), String(n))
  await page.keyboard.press('Enter')
  await wait()
}
const tap = (x, y) => page.touchscreen.tap(x, y)
page.setDefaultTimeout(6500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await wait()
  await tap(320, 270)
  await tap(720, 600)
  await wait()
  await amount('30')
  await click('Measure')
  await wait()
  const data = () => page.locator('.inspection-results').innerText()
  const mode = async (name) => {
    await field('Measure mode').selectOption(name)
    await wait()
  }
  const part = (await state()).features[0]
  await tap(278, 330)
  await tap(604, 465)
  await wait()
  assert.ok((await data()).includes(part.w + ' mm'), await data())
  await mode('angle')
  await tap(278, 330)
  await tap(604, 465)
  await tap(791, 304)
  await wait()
  assert.ok((await data()).includes('90°'), await data())
  await mode('faces')
  await tap(420, 450)
  await tap(530, 300)
  await wait()
  assert.ok((await data()).includes(part.w * part.d + ' mm²'), await data())
  assert.ok((await data()).includes('90°'), await data())
  await page.screenshot({ path: '../inspect-faces.png' })
  await click('Measure again')
  await mode('edges')
  await tap(435, 395)
  await tap(624, 234)
  await wait()
  assert.ok((await data()).includes(part.d + ' mm'), await data())
  assert.ok((await data()).includes('Parallel'), await data())
  await page.screenshot({ path: '../inspect-edges.png' })
  await page.reload()
  await page.locator('.tree').waitFor()
  await click('Measure')
  await mode('faces')
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [667, 375],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await wait()
    const panel = await page.locator('.measure-options').boundingBox()
    const out = await page.locator('.inspection-results').boundingBox()
    for (const el of [panel, out])
      assert.ok(
        el.x >= 0 && el.x + el.width <= width && el.y + el.height <= height,
        width + ' ' + JSON.stringify(el),
      )
    const box = await page.locator('canvas').first().boundingBox()
    await tap(box.x + box.width / 2, box.y + box.height / 2)
    await wait()
    assert.ok((await data()).includes('mm²'), await data())
    await page.screenshot({ path: '../inspect-' + width + '.png' })
    await click('Measure again')
  }
  assert.deepEqual(errors, [])
  console.log('tapped dimensions, angles, face and edge comparison plus 4 mobile sizes passed')
} finally {
  await browser.close()
}
