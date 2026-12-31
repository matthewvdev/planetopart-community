import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const page = await browser.newPage({
  viewport: { width: 1280, height: 840 },
  hasTouch: true,
  acceptDownloads: true,
})
const wait = (n = 425) => page.waitForTimeout(n)
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const tap = (x, y) => page.touchscreen.tap(x, y)
const snap = (tag) => page.screenshot({ path: '../' + engine + '-after-' + tag + '.png' })
const errors = []
page.setDefaultTimeout(12000)
page.on('pageerror', (e) => errors.push(e.message))
const entry = async (label, n) => {
  await field(label).fill(String(n))
  await field(label).press('Enter')
  await wait()
}
const download = async (format) => {
  await click('Export')
  const request = page.waitForEvent('download')
  await page.locator('.format').filter({ hasText: format }).first().click()
  return readFileSync(await (await request).path())
}
const project = async () => JSON.parse(await download('PlaneToPart project'))
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await wait()
  await tap(320, 270)
  await tap(720, 600)
  await wait()
  await entry('Tool amount', 30)
  await click('Select')
  await wait()
  await tap(440, 397)
  await entry('Edge size', 4)
  await page.locator('[data-applied=true]').waitFor()
  await click('Done editing edge')
  await wait()
  await tap(530, 287)
  await page.getByRole('button', { name: 'Offset on face' }).waitFor()
  await snap('top')
  await click('Offset on face')
  await entry('Offset distance', 5)
  await click('Create offset')
  await wait()
  await entry('Tool amount', -6)
  await click('Select')
  await wait()
  const [source, f, cut] = (await project()).features
  assert.ok(source.hidden && f.edgeFinish.kind === 'fillet')
  assert.equal(cut.on.of, f.id)
  assert.ok(cut.on.key.startsWith('m.'))
  assert.equal(cut.w, 75)
  assert.equal(cut.d, 56)
  assert.equal(cut.op, 'cut')
  assert.equal(cut.z, 24)
  await snap('pocket')
  await tap(430, 460)
  await click('Hole on face')
  await wait()
  await tap(456, 410)
  await wait()
  await click('Counterbore')
  await wait()
  await click('Preview')
  await wait()
  await snap('drill')
  await click('Cut hole')
  await wait()
  const hole = (await project()).features.at(-1)
  assert.equal(hole.plane, 'xz')
  assert.equal(hole.on.of, f.id)
  assert.equal(hole.drill.style, 'bore')
  assert.ok(hole.through)
  const file = await download('STEP')
  assert.ok((file.toString().match(/CYLINDRICAL_SURFACE/g) || []).length >= 3)
  await page.reload()
  await click('Edit hole')
  await wait()
  await click('Cancel hole')
  await click('Home view')
  await wait()
  await snap('saved')
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'After a direct fillet, top offset pocket, front counterbore, STEP and saved edit passed.',
  )
} catch (error) {
  console.log((await page.locator('body').innerText()).slice(-650))
  await snap('error')
  throw error
} finally {
  await browser.close()
}
