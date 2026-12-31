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
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const path = async () => (await state()).paths?.[0]
const holes = async (radius) =>
  (await path()).curves.filter((c) => c.kind === 'circle' && Math.abs(c.r - radius) < 0.001)
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('Path')
  await page.getByText('Project solid', { exact: true }).click()
  await click('Project onto path')
  await wait()
  assert.equal((await holes(4.5)).length, 4)
  await page.screenshot({ path: '../projection.png' })
  await click('Undo path edit')
  assert.equal(await path(), undefined)
  await edit('Path plane offset', 11)
  await click('At plane')
  await click('Project onto path')
  await wait()
  assert.equal((await holes(8)).length, 4)
  await click('Undo path edit')
  await page.setViewportSize({ width: 375, height: 667 })
  await wait()
  await field('Guides only').check()
  await click('Project onto path')
  await wait()
  const wire = await path()
  assert.equal(wire.guides.length, 13)
  assert.equal(await button('Areas').isDisabled(), true)
  await page.screenshot({ path: '../projection-phone.png' })
  await click('Done')
  await page.reload()
  await page.locator('canvas').first().waitFor()
  await wait()
  assert.deepEqual(await path(), wire)
  assert.deepEqual(errors, [])
  console.log('silhouette, counterbore plane projection and phone construction guides passed')
} finally {
  await browser.close()
}
