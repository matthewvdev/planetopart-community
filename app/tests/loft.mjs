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
  const pending = page.waitForEvent('download',{timeout:45000})
  await page.locator('.format').filter({ hasText: ext }).first().click()
  return readFileSync(await (await pending).path())
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await wait()
  await page.mouse.click(300, 245)
  await page.mouse.click(705, 597)
  await wait()
  await click('Loft')
  await field('Section profile').selectOption('circle')
  await edit('Section diameter', 36)
  await edit('Section height', 65)
  await wait()
  await click('Insert section')
  await edit('Section width', 60)
  await edit('Section depth', 50)
  await edit('Section radius', 8)
  await click('Smooth')
  await page.locator('.loft-apply button:enabled').waitFor()
  await wait()
  await page.screenshot({ path: '../loft.png' })
  await click('Create loft')
  await button('Edit loft').waitFor()
  const first = JSON.parse(await download('PlaneToPart project'))
  const loft = first.features[1]
  assert.equal(loft.loft.sections.length, 3)
  assert.equal(loft.loft.ruled, false)
  assert.equal(first.features[0].hidden, true)
  assert.ok(loft.mesh.positions.length > 36)
  const file = await download('STEP')
  assert.ok(file.toString().includes('MANIFOLD_SOLID_BREP('))
  await page.reload()
  await button('Edit loft').waitFor()
  await click('Edit loft')
  await field('Loft section').selectOption('2')
  await edit('Section height', 72)
  await page.setViewportSize({ width: 390, height: 844 })
  await wait()
  await click('Fit preview')
  await wait()
  await page.screenshot({ path: '../loft-mobile.png' })
  const canvas = await page.locator('canvas').boundingBox()
  assert.ok(canvas.height > 275)
  await click('Update loft')
  await wait()
  await page.setViewportSize({ width: 1360, height: 880 })
  await wait()
  const next = JSON.parse(await download('PlaneToPart project'))
  assert.equal(next.features[1].loft.sections[2].z, 72)
  assert.equal(next.features[1].id, loft.id)
  await page.keyboard.press('Control+z')
  await click('Edit loft')
  await field('Loft section').selectOption('2')
  assert.equal(await field('Section height').inputValue(), '65')
  await click('Cancel loft')
  assert.deepEqual(errors, [])
  console.log(
    'loft creation and live preview, 3 sections, STEP, reload, mobile editing, undo and cancel passed',
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-650), errors)
  await page.screenshot({ path: '../loft-error.png' })
  throw e
} finally {
  await browser.close()
}
