import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({
  viewport: { width: 1360, height: 880 },
  hasTouch: true,
  acceptDownloads: true,
})
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const field = (name) => page.getByLabel(name, { exact: true })
const wait = () => page.waitForTimeout(500)
const edit = async (name, value) => {
  await field(name).fill(String(value))
  await field(name).press('Enter')
}
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(9700)
async function download(ext) {
  await click('Export')
  const pending = page.waitForEvent('download')
  await page.locator('.format').filter({ hasText: ext }).first().click()
  return readFileSync(await (await pending).path())
}
const tap = (x, y) => page.touchscreen.tap(x, y)
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const path = async () => (await state()).paths[0]
const newPath = async () => {
  await click('New design')
  await click('Path')
  await wait()
}
const drag = async (a, b) => {
  await page.mouse.move(...a)
  await page.mouse.down()
  await page.mouse.move(...b, { steps: 7 })
  await page.mouse.up()
  await wait()
}
const geometry = () =>
  page
    .locator('[data-guide=wire]')
    .last()
    .locator('polyline')
    .evaluateAll((els) =>
      els.map((e) =>
        e
          .getAttribute('points')
          .split(' ')
          .map((p) => p.split(',').map(Number)),
      ),
    )
const middle = ([a, b]) => [0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])]
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await newPath()
  await click('Rectangle')
  await drag([350, 323], [730, 564])
  assert.equal((await path()).curves.length, 4)
  await click('Circle')
  await tap(640, 443)
  await tap(665, 443)
  await click('Select')
  await tap(663, 443)
  await wait()
  assert.equal((await path()).curves.length, 5)
  await click('Mirror or pattern')
  assert.equal(await field('Curves to copy').inputValue(), 'selected')
  await click('Circular')
  await edit('Instances', 4)
  await wait()
  assert.equal(await page.locator('[data-guide=copies] polyline').count(), 3)
  await page.screenshot({ path: '../repeat.png' })
  await click('Add copies')
  await wait()
  assert.equal((await path()).curves.length, 8)
  assert.equal(await page.locator('[data-area=closed]').count(), 5)
  await click('Undo path edit')
  assert.equal((await path()).curves.length, 5)
  await tap(664, 443)
  await click('Mirror or pattern')
  await click('Mirror')
  await click('Add copies')
  assert.equal((await path()).curves.length, 6)
  await page.setViewportSize({ width: 375, height: 667 })
  await wait()
  await click('Mirror or pattern')
  await edit('X spacing', 100)
  await click('Fit sketch')
  await wait()
  await page.screenshot({ path: '../repeat-phone.png' })
  await click('Add copies')
  await wait()
  assert.equal((await path()).curves.length, 12)
  await click('Undo path edit')
  assert.equal((await path()).curves.length, 6)
  await click('Done')
  await page.reload()
  await wait()
  assert.equal((await path()).curves.length, 6)
  assert.deepEqual(errors, [])
  console.log('selected circular copies, mirror, touch grid and undo/reload passed')
} finally {
  await browser.close()
}
