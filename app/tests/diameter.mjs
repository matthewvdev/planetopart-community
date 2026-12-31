import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, hasTouch: true })
const m = page.mouse
const wait = (n = 360) => page.waitForTimeout(n)
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(8000)
const snap = (name) => page.screenshot({ path: '../' + engine + '-diameter-' + name + '.png' })
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const sizes = async () => Object.fromEntries((await state()).features.map((f) => [f.id, f.w]))
const label = page.locator('.face-tools [role=status]')
const box = page.getByLabel('Handle dimension', { exact: true })
const arrow = page.locator('#gizmo.diameter-grip .arrow')
const typed = async (v) => {
  await page.keyboard.type(String(v))
  await page.keyboard.press('Enter')
  await wait()
}
const drag = async (factor = 1, cancel = false) => {
  const b = await arrow.boundingBox()
  const start = [b.x + b.width / 2, b.y + b.height / 2]
  const dir = await arrow.evaluate((el) => {
    const r = new DOMMatrix(getComputedStyle(el).transform)
    return [-r.c, -r.d]
  })
  await m.move(...start)
  await m.down()
  await m.move(start[0] + 17 * factor * dir[0], start[1] + 17 * factor * dir[1], { steps: 6 })
  await wait()
  await snap('preview')
  if (cancel) await page.keyboard.press('Escape')
  await m.up()
  await wait()
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await m.click(570, 460)
  await arrow.waitFor()
  assert.equal(await box.inputValue(), '56')
  assert.match(await label.innerText(), /Ø 56 mm/)
  await snap('boss')
  await typed(64)
  assert.equal((await sizes()).boss, 64)
  assert.equal((await sizes()).bore, 31)
  assert.equal(await box.inputValue(), '64')
  await drag(-1)
  assert.ok((await sizes()).boss < 64)
  await click('Undo')
  await wait()
  assert.equal((await sizes()).boss, 64)
  await click('Undo')
  await wait()
  assert.equal((await sizes()).boss, 56)
  await m.click(570, 460)
  await arrow.waitFor()
  await drag(1, true)
  assert.equal((await sizes()).boss, 56)
  await page.keyboard.press('Escape')
  await wait()
  await page.touchscreen.tap(570, 460)
  await arrow.waitFor()
  await wait(500)
  await page.touchscreen.tap(570, 460)
  await page.locator('.body-tools').waitFor()
  await page.keyboard.press('Escape')
  await wait()
  await m.click(540, 347)
  await arrow.waitFor()
  assert.equal(await box.inputValue(), '31')
  await typed(200)
  assert.equal((await sizes()).bore, 31)
  await typed(33)
  assert.equal((await sizes()).bore, 33)
  await snap('bore')
  await page.setViewportSize({ width: 390, height: 844 })
  await wait()
  await snap('mobile')
  await box.fill('1.5 in')
  await box.press('Enter')
  await wait()
  assert.equal((await sizes()).bore, 38.1)
  await page.reload()
  await page.locator('canvas').waitFor()
  await wait()
  assert.equal((await sizes()).bore, 38.1)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'Cylinder and bore grips, typed, drag, undo, cancel, tap again, invalid, phone units and reopen passed',
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-550), errors)
  await snap('error')
  throw e
} finally {
  await browser.close()
}
