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
page.setDefaultTimeout(6000)
const volume = async () => parseFloat(await page.locator('.section-values dd').last().innerText())
const area = async () => parseFloat(await page.locator('.section-values dd').first().innerText())
const state = async () => {
  await page.locator('header .export').click()
  const pending = page.waitForEvent('download', { timeout: 45000 })
  await page.locator('.format').filter({ hasText: 'PlaneToPart project' }).first().click()
  return JSON.parse(readFileSync(await (await pending).path(), 'utf8'))
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('Measure')
  await click('Section')
  await wait()
  await edit('Section position', 8)
  await click('Split body')
  await wait()
  assert.equal(await field('Section position').inputValue(), '8')
  await click('YZ')
  await wait()
  await page.screenshot({ path: '../split.png' })
  await edit('Section position', -58)
  await wait()
  assert.ok(await button('Create 2 bodies').isDisabled())
  await edit('Section position', 3)
  await edit('Separation', 18)
  await click('Create 2 bodies')
  await button('Undo').waitFor({ timeout: 18000 })
  await wait()
  const doc = await state()
  assert.equal(doc.features.length, 7)
  assert.ok(doc.features[0].hidden)
  assert.ok(doc.features.slice(-2).every((f) => f.sourceSTEP && f.mesh))
  await page.screenshot({ path: '../split-result.png' })
  await click('Export')
  const downloading = page.waitForEvent('download', { timeout: 45000 })
  await page.locator('.format').filter({ hasText: 'STEP' }).first().click()
  const model = readFileSync(await (await downloading).path(), 'utf8')
  assert.ok((model.match(/MANIFOLD_SOLID_BREP/g) || []).length >= 2)
  await click('Undo')
  await wait()
  assert.equal((await state()).features.length, 5)
  await page.keyboard.press('k')
  await wait()
  await page.setViewportSize({ width: 390, height: 844 })
  await wait()
  await button('XY').tap()
  await edit('Section position', 9)
  await button('Keep shown side').tap()
  await wait()
  await page.screenshot({ path: '../split-phone.png' })
  await button('Trim body').tap()
  await button('Undo').waitFor({ timeout: 18000 })
  await wait()
  assert.equal((await state()).features.at(-1).h, 9)
  await page.reload()
  await wait()
  await page.keyboard.press('k')
  await wait()
  await click('Cancel split')
  await wait()
  assert.equal((await state()).features.length, 6)
  assert.deepEqual(errors, [])
  console.log('Body split, separated STEP results, trim on mobile, reload, guard, undo and cancel passed')
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-600), errors)
  await page.screenshot({ path: '../split-error.png' })
  throw e
} finally {
  await browser.close()
}
