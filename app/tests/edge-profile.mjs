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
page.setDefaultTimeout(28000)
const wait = (n = 530) => page.waitForTimeout(n)
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const field = (name) => page.getByLabel(name, { exact: true })
const type = async (name, num) => {
  await field(name).fill(String(num))
  await field(name).press('Enter')
  await wait(200)
}
const snap = (name) => page.screenshot({ path: '../' + engine + '-advanced-' + name + '.png' })
const choose = async (mode) => {
  await field('Finish profile').selectOption(mode)
  await wait(180)
}
const ready = async () => {
  await page.locator('.edges-panel .primary:enabled').waitFor()
  await wait(300)
}
const open = async () => {
  await page.touchscreen.tap(440, 397)
  await page.locator('.edge-tools[data-ready=true]').waitFor()
}
const save = async () => {
  await page.locator('header .export').click()
  const pending = page.waitForEvent('download')
  await page.locator('.format').filter({ hasText: 'PlaneToPart project' }).first().click()
  return JSON.parse(readFileSync(await (await pending).path()))
}
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await wait()
  await page.touchscreen.tap(320, 270)
  await page.touchscreen.tap(720, 600)
  await wait()
  await type('Tool amount', 30)
  await click('Select')
  await wait()
  await open()
  await click('Chamfer edge')
  await click('Advanced finish')
  await field('Finish profile').waitFor()
  await ready()
  assert.match(await page.locator('.edges-panel .edge-count').innerText(), /1 edge selected/)
  await choose('distances')
  await type('Edge size', 8)
  await type('Second distance', 3)
  await ready()
  await snap('two')
  await click('Swap faces')
  await ready()
  await click('Apply finish')
  await button('Edit edges').waitFor()
  const saved = await save()
  assert.equal(saved.features.length, 2)
  assert.equal(saved.features[0].hidden, true)
  const spec = saved.features[1].edgeFinish
  assert.equal(spec.keys.length, 1)
  assert.equal(spec.size, 8)
  assert.deepEqual(spec.detail, { mode: 'distances', value: 3, flip: true })
  await page.reload()
  await click('Edit edges')
  await field('Finish profile').waitFor()
  assert.equal(await field('Finish profile').inputValue(), 'distances')
  await choose('angle')
  await type('Chamfer angle', 30)
  await ready()
  await snap('angle')
  await click('Update edges')
  const angle = await save()
  assert.equal(angle.features.length, 2)
  assert.equal(angle.features[1].edgeFinish.detail.angle, undefined)
  assert.equal(angle.features[1].edgeFinish.detail.value, 30)
  assert.equal(angle.features[1].edgeFinish.detail.mode, 'angle')
  await click('Edit edges')
  await field('Finish profile').waitFor()
  await click('Fillet')
  await choose('variable')
  await type('Edge size', 10)
  await type('End radius', 2)
  await click('Reverse ends')
  await ready()
  await snap('radius')
  await click('Update edges')
  const variable = await save()
  assert.deepEqual(variable.features[1].edgeFinish.detail, { mode: 'variable', value: 2, flip: true })
  assert.equal(variable.features[1].edgeFinish.kind, 'fillet')
  assert.equal(variable.features[1].id, saved.features[1].id)
  await click('New design')
  await wait()
  await page.touchscreen.tap(320, 270)
  await page.touchscreen.tap(720, 600)
  await wait()
  await type('Tool amount', 30)
  await click('Select')
  await wait()
  await open()
  await type('Edge size', 3)
  await page.locator('.edge-tools[data-applied=true]').waitFor()
  await page.setViewportSize({ width: 320, height: 568 })
  await wait()
  await snap('bar')
  await click('More finish options')
  await field('Finish profile').waitFor()
  await choose('variable')
  await type('End radius', 4)
  await ready()
  await snap('phone')
  await click('Cancel edge selection')
  const after = await save()
  assert.equal(after.features.at(-1).edgeFinish.size, 3)
  assert.equal(after.features.at(-1).edgeFinish.detail, undefined)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'Direct selection to unequal / angled chamfer, variable round, flip and cancel on mobile, reopen and update without adding bodies passed',
  )
} catch (e) {
  await snap('failed')
  console.log((await page.locator('body').innerText()).slice(-540), errors)
  throw e
} finally {
  await browser.close()
}
