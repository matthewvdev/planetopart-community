import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, hasTouch: true })
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0].features[0])
const wait = () => page.waitForTimeout(380)
page.setDefaultTimeout(6000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await click('Polyline')
  await wait()
  for (const [x, y] of [
    [340, 300],
    [645, 300],
    [645, 560],
    [340, 560],
    [340, 300],
  ])
    await page.touchscreen.tap(x, y)
  await wait()
  await click('Edit points')
  await click('Constraints')
  await click('Pin point')
  await click('Horizontal')
  await click('Perpendicular')
  await field('Driving length').fill('2 in')
  await field('Driving length').press('Enter')
  await wait()
  const item = await state()
  assert.equal(item.rules.length, 4)
  assert.equal(item.rules.at(-1).value, 50.8)
  await page.setViewportSize({ width: 390, height: 844 })
  await wait()
  await page.screenshot({ path: '../constraints-mobile.png' })
  await click('Vertical')
  await page.getByRole('alert').waitFor()
  assert.equal((await state()).rules.length, 4)
  await click('Done')
  await click('Finish editing points')
  await page.reload()
  await page.locator('.arrow').waitFor()
  assert.equal((await state()).rules.length, 4)
  await page.locator('header .mobile[title="Items and properties"]').click()
  await click('Edit points')
  await click('Constraints')
  await page.getByText('All constraints (4)').click()
  await click('Remove constraint 1')
  assert.equal((await state()).rules.length, 3)
  await click('Done')
  await page.keyboard.press('Control+z')
  assert.equal((await state()).rules.length, 4)
  assert.deepEqual(errors, [])
  console.log('constraint add, conflict guard, driving length, mobile reload, removal and undo passed')
} catch (err) {
  console.log((await page.locator('body').innerText()).slice(-700))
  await page.screenshot({ path: '../locks-error.png' })
  throw err
} finally {
  await browser.close()
}
