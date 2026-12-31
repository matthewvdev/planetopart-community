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
  await click('Select')
  await wait()
  await tap(420, 450)
  await wait()
  const touch = (name) => page.getByRole('button', { name, exact: true }).tap()
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height })
    await wait()
    const b = await page.locator('.face-tools').boundingBox()
    assert.ok(b && b.x >= 0 && b.x + b.width <= width)
    for (const button of await page.locator('.face-tools button').all()) {
      const btn = await button.boundingBox()
      if (!btn) {
        assert.equal(
          await button.getAttribute('aria-label'),
          'Trace face',
          'only the desktop Trace shortcut hides',
        )
        assert.ok(width <= 1060)
        continue
      }
      assert.ok(btn.x >= 0 && btn.x + btn.width <= width)
      assert.ok(btn.y >= 0 && btn.y + btn.height <= height)
    }
    await page.screenshot({ path: '../wall-' + width + '.png' })
  }
  await touch('Offset on face')
  await field('Offset distance').fill('4')
  await field('Offset distance').press('Enter')
  await touch('Create offset')
  await wait()
  const [box, offset] = (await state()).features
  assert.equal(offset.on.of, box.id)
  assert.equal(offset.plane, 'xz')
  assert.deepEqual([offset.w, offset.d].sort(), [box.w - 8, box.h - 8].sort())
  await field('Tool amount').fill('-6')
  await field('Tool amount').press('Enter')
  await wait()
  const pocket = (await state()).features[1]
  assert.equal(pocket.op, 'cut')
  assert.equal(pocket.h, 6)
  assert.equal(pocket.z + 6, box.d / 2 - box.y)
  await page.screenshot({ path: '../small-pocket.png' })
  assert.deepEqual(errors, [])
  console.log('320, 390 and landscape face toolbar, inset and side-wall pocket passed')
} finally {
  await browser.close()
}
