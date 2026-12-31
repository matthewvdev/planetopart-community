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
  await page.screenshot({ path: '../box.png' })
  await tap(420, 450)
  await wait()
  await page.screenshot({ path: '../wall.png' })
  const before = (await state()).features[0]
  assert.equal(Number(await field('Handle dimension').inputValue()), before.d)
  await page.keyboard.type(String(before.d + 10))
  await page.keyboard.press('Enter')
  await wait()
  const moved = (await state()).features[0]
  assert.equal(moved.d, before.d + 10)
  assert.equal(moved.y, before.y - 5)
  await click('Undo')
  await wait()
  assert.equal((await state()).features[0].d, before.d)
  await tap(420, 450)
  await wait()
  await click('Circle')
  await wait()
  assert.equal(await field('Draw on plane').inputValue(), 'face')
  await page.screenshot({ path: '../front.png' })
  await tap(530, 365)
  await tap(560, 365)
  await wait()
  await amount(-8)
  const tool = (await state()).features[1]
  console.log('touch sidewall sketch & cut passed')
  assert.ok(tool.on && tool.plane === 'xz' && tool.op === 'cut')
  assert.deepEqual(errors, [])
  await page.screenshot({ path: '../cable-hole.png' })
} finally {
  await browser.close()
}
