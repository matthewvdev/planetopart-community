import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({
  viewport: { width: 1280, height: 840 },
  hasTouch: true,
  acceptDownloads: true,
})
page.setDefaultTimeout(12000)
const errors = []
page.on('requestfailed', (req) => console.log('request failed', req.url().slice(0, 120), req.failure()))
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.error(e)
})
page.on('console', (m) => {
  if (m.type() === 'error') console.log(m.text().slice(0, 120))
})
const btn = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.getByLabel(name, { exact: true })
const click = async (name) => btn(name).click()
const wait = async () => page.waitForTimeout(350)
async function exchange(type) {
  await page.locator('.export').first().click()
  const d = page.waitForEvent('download', { timeout: 25000 })
  await page.locator('.format').filter({ hasText: type }).first().click()
  const buffer = readFileSync(await (await d).path())
  assert(buffer.length > 200)
  return buffer
}
async function load(name, buffer, insert = false) {
  await field('Project menu').click()
  const p = page.waitForEvent('filechooser')
  await click(insert ? 'Insert into design' : 'Open file')
  await (await p).setFiles({ name, buffer, mimeType: 'application/octet-stream' })
  await wait()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await wait()
}
const tap = (x, y) => page.touchscreen.tap(x, y)
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await click('Stay in 2D')
  await wait()
  await tap(300, 280)
  await tap(565, 575)
  await click('Circle')
  await tap(565, 414)
  await tap(655, 414)
  await click('Regions')
  await wait()
  assert.equal(await page.locator('[data-region]').count(), 3)
  await tap(380, 414)
  await click('Extrude 1')
  await wait()
  const part = (await state()).features.at(-1)
  assert.ok(part.curveLoop.some((c) => c.kind === 'arc' && c.sweep < 0))
  await page.screenshot({ path: '../scallop.png' })
  await load('scallop.planetopart', await exchange('PlaneToPart project'))
  const restored = (await state()).features.at(-1)
  assert.deepEqual(restored.curveLoop, part.curveLoop)
  assert.match((await exchange('STEP')).toString(), /CYLINDRICAL_SURFACE/)
  const drawing = await exchange('DXF')
  assert.match(drawing.toString(), /\r\n42\r\n-/)
  await load('scallop.dxf', drawing)
  const f = (await state()).features[0]
  assert.equal(f.shape, 'polygon')
  assert.ok(f.curveLoop.some((c) => c.kind === 'arc'))
  await field('Height').fill('20')
  await field('Height').press('Enter')
  await wait()
  assert.match((await exchange('STEP')).toString(), /CYLINDRICAL_SURFACE/)
  assert.deepEqual(errors, [])
  console.log('Overlapping circle and rectangle preserve a concave arc through project save, DXF and STEP')
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-610))
  await page.screenshot({ path: '../scallop-error.png' })
  throw e
} finally {
  await browser.close()
}
