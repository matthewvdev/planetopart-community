import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1460, height: 880 } })
const click = async (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const wait = async () => page.waitForTimeout(400)
page.setDefaultTimeout(7500)
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await wait()
  await page.mouse.click(400, 335)
  await page.mouse.click(730, 570)
  await wait()
  await field('Height').fill('24')
  await field('Height').press('Enter')
  await page.locator('[title="Item actions"]').click()
  await click('Shell')
  assert.equal((await state()).features[0].shell.wall, 2)
  await click('Move')
  await wait()
  await page.screenshot({ path: '../move.png' })
  const top = await page.locator('[data-axis=z] circle').boundingBox()
  await page.mouse.move(top.x + top.width / 2, top.y + top.height / 2)
  await page.mouse.down()
  await page.mouse.move(top.x + top.width / 2, top.y + top.height / 2 - 60, { steps: 5 })
  await page.mouse.up()
  assert.ok((await state()).features[0].z > 0)
  await wait()
  // A vertical SVG line has zero layout width. Read its endpoints, not its painted bounds.
  const shaft = await page
    .locator('[data-axis=z] line')
    .first()
    .evaluate((line) => {
      const p = line.getPointAtLength(line.getTotalLength() / 2).matrixTransform(line.getScreenCTM())
      return { x: p.x, y: p.y }
    })
  const h = (await state()).features[0].z
  const u = shaft.x + 10,
    v = shaft.y
  await page.mouse.move(u, v)
  await page.mouse.down()
  await page.mouse.move(u, v - 25, { steps: 3 })
  await page.mouse.up()
  assert.ok((await state()).features[0].z > h, 'The full Z axis should accept a drag')
  await click('Align')
  await click('Apply alignment')
  const f = (await state()).features[0]
  assert.equal(f.x, 0)
  assert.equal(f.y, 0)
  await click('Select')
  await page.locator('header .export').click()
  const ev = page.waitForEvent('download', { timeout: 20000 })
  await page.locator('.format').filter({ hasText: 'STEP' }).click()
  assert.equal((await ev).suggestedFilename(), 'Untitled.step')
  console.log('shell, axis drag, alignment, STEP shell passed')
} finally {
  await browser.close()
}
