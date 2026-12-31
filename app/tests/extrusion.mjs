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
  const edit = async (name, n) => {
    await field(name).fill(String(n))
    await field(name).press('Enter')
    await wait()
  }
  const body = async () => (await state()).features[0]
  const screenshot = (name) => page.screenshot({ path: '../pull-' + name + '.png' })
  await field('Pull direction').selectOption('both')
  await click('Make cube')
  await wait()
  const cube = await body()
  assert.equal(cube.w, cube.d)
  assert.equal(cube.h, cube.w)
  assert.equal(cube.z, -cube.w / 2)
  await edit('Draft angle', 7)
  assert.equal((await body()).draft, 7)
  await screenshot('inward')
  await edit('Tool amount', '30.001')
  assert.equal((await body()).z, -15.0005)
  await edit('Draft angle', -15)
  await screenshot('outward')
  await page.reload()
  await field('Draft angle').waitFor()
  assert.equal(await field('Draft angle').inputValue(), '-15')
  await field('Extrusion direction').selectOption('one')
  await wait()
  assert.equal((await body()).z, 0)
  await edit('Draft angle', 0)
  await click('Fillet')
  await amount(2)
  assert.equal((await body()).size, 2)
  await page.setViewportSize({ width: 320, height: 568 })
  await click('Start a new design')
  await wait()
  await tap(65, 200)
  await tap(195, 285)
  await wait()
  await screenshot('phone')
  await field('Pull direction').selectOption('both')
  await page.getByRole('button', { name: 'Make cube', exact: true }).tap()
  await wait()
  await screenshot('cube')
  const mobile = await body()
  assert.ok(mobile.w === mobile.h && mobile.h === mobile.d && mobile.z === -mobile.h / 2)
  assert.deepEqual(errors, [])
  console.log(
    'Cube shortcut, one-sided and symmetric pulls, taper in both directions, fillet after taper removal and phone interaction passed',
  )
} catch (e) {
  await page.screenshot({ path: '../pull-failure.png' })
  throw e
} finally {
  await browser.close()
}
