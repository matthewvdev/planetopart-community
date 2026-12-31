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
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await click('Square')
  await wait()
  await page.mouse.click(300, 245)
  await page.mouse.click(705, 597)
  await wait()
  await edit('Tool amount', 35)
  await edit('Width', 60)
  await click('Chamfer')
  await page.locator('.context').getByText('Pick edges').click()
  await field('Edge size').waitFor()
  await wait()
  await page.locator('[data-face="top"]').click()
  await wait()
  await click('Fit preview')
  await wait()
  const r = await page.locator('canvas').boundingBox()
  await page.touchscreen.tap(r.width / 2 + 36, r.height / 2 + 3 - 0.345 * r.height)
  await wait()
  assert.ok((await page.locator('.edge-count').innerText()).includes('1 edge selected'))
  await edit('Edge size', 5)
  await wait()
  await click('Home view')
  await wait()
  await page.screenshot({ path: '../edge-select.png' })
  await click('Preview')
  await wait()
  await page.screenshot({ path: '../edge-preview.png' })
  await click('Apply finish')
  await button('Edit edges').waitFor()
  const saved = JSON.parse(await download('PlaneToPart project'))
  const result = saved.features[1]
  assert.equal(result.edgeFinish.size, 5)
  assert.equal(result.edgeFinish.keys.length, 1)
  assert.equal(saved.features[0].hidden, true)
  await click('Measure')
  await wait()
  assert.equal(+parseFloat(await page.locator('button.volume').innerText()).toFixed(2), 125.25)
  await page.reload()
  await button('Edit edges').waitFor()
  await click('Edit edges')
  await field('Edge size').waitFor()
  assert.equal(await field('Edge size').inputValue(), '5')
  await click('Select all')
  await click('Fillet')
  await edit('Edge size', 3.5)
  await click('Preview')
  await page.setViewportSize({ width: 390, height: 844 })
  await wait()
  await page.screenshot({ path: '../edge-mobile.png' })
  await click('Update edges')
  await wait()
  await page.setViewportSize({ width: 1360, height: 880 })
  const edited = JSON.parse(await download('PlaneToPart project'))
  assert.equal(edited.features.length, 2)
  assert.equal(edited.features[1].edgeFinish.keys.length, 12)
  assert.equal(edited.features[1].edgeFinish.kind, 'fillet')
  const stp = await download('STEP')
  assert.ok(stp.toString().includes('CYLINDRICAL_SURFACE'))
  await click('Undo')
  await wait()
  const restored = JSON.parse(await download('PlaneToPart project'))
  assert.equal(restored.features[1].edgeFinish.keys.length, 1)
  assert.deepEqual(errors, [])
  console.log(
    'Picking one edge on touch, chamfer preview and volume, STEP export, mobile fillet edit and undo passed.',
  )
} catch (e) {
  console.log(errors, (await page.locator('body').innerText()).slice(-550))
  await page.screenshot({ path: '../edge-error.png' })
  throw e
} finally {
  await browser.close()
}
