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
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await click('Path')
  await wait()
  await tap(300, 530)
  await tap(530, 530)
  await click('Tangent')
  await tap(680, 375)
  await click('Line')
  await tap(680, 265)
  await click('End')
  await wait()
  assert.deepEqual(
    (await path()).curves.map((c) => c.kind),
    ['line', 'arc', 'line'],
  )
  await click('Undo path edit')
  assert.equal((await path()).curves.length, 2)
  await click('Redo path edit')
  assert.equal((await path()).curves.length, 3)
  await click('Select')
  await tap(420, 530)
  await edit('Curve size', 44)
  await wait()
  const route = await path()
  assert.ok(route.sketch.constraints.some((r) => r.type === 'length' && r.value === 44))
  await page.screenshot({ path: '../path.png' })
  await click('Done')
  const dxf = await download('DXF')
  assert.ok(dxf.toString().includes('AcDbArc'))
  const sketch = await download('PlaneToPart project')
  await page.locator('.path-item .entry').first().click()
  await click('Sweep')
  await edit('Sweep width', 10)
  await edit('Sweep wall', 2)
  await page.locator('.sweep-panel .primary:enabled').waitFor()
  await wait()
  await page.screenshot({ path: '../sweep.png' })
  await click('Create sweep')
  await button('Edit sweep').waitFor()
  const sweep = JSON.parse(await download('PlaneToPart project'))
  assert.ok(sweep.features[0].sweep.wall === 2 && sweep.paths[0].hidden)
  assert.ok((await download('STEP')).toString().includes('MANIFOLD_SOLID_BREP'))
  await page.reload()
  await click('Edit sweep')
  await click('Rectangle')
  await edit('Sweep depth', 8)
  await page.setViewportSize({ width: 390, height: 844 })
  await wait()
  await page.screenshot({ path: '../sweep-mobile.png' })
  await click('Update sweep')
  await wait()
  await page.setViewportSize({ width: 1360, height: 880 })
  await wait()
  assert.equal(JSON.parse(await download('PlaneToPart project')).features[0].sweep.profile, 'rectangle')
  const load = async (name, buffer) => {
    await click('Project menu')
    const pending = page.waitForEvent('filechooser')
    await click('Open file')
    await (await pending).setFiles({ name, mimeType: 'application/octet-stream', buffer })
    await wait()
  }
  await load('chain.dxf', dxf)
  assert.equal((await path()).curves.length, 3)
  await load('dimensioned.planetopart', sketch)
  assert.equal((await path()).sketch.constraints.find((r) => r.type === 'length').value, 44)
  await page.locator('.path-item .entry').first().click()
  await page.setViewportSize({ width: 390, height: 844 })
  await wait()
  await page.screenshot({ path: '../path-mobile.png' })
  await click('Done')
  assert.deepEqual(errors, [])
  console.log(
    'Connected lines, tangent bend, dimensions, undo, DXF and project import, hollow round and rectangular sweeps and STEP passed',
  )
} catch (e) {
  console.log(errors, (await page.locator('body').innerText()).slice(-720))
  await page.screenshot({ path: '../paths-error.png' })
  throw e
} finally {
  await browser.close()
}
