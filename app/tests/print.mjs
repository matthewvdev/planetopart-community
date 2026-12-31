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
import { unzipSync, strFromU8 } from 'fflate'
async function download(ext, solo = false) {
  await click('Export')
  if (solo) await field('Solids to export').selectOption({ index: 2 })
  const pending = page.waitForEvent('download')
  await page.locator('.dialog.export .format').filter({ hasText: ext }).first().click()
  const entry = await pending
  console.log(entry.suggestedFilename())
  return readFileSync(await entry.path())
}
async function check(pkg, count) {
  const data = unzipSync(pkg)
  const xml = strFromU8(data['3D/3dmodel.model'])
  const info = await page.evaluate((s) => {
    const doc = new DOMParser().parseFromString(s, 'application/xml')
    return [
      doc.querySelectorAll('parsererror').length,
      doc.querySelectorAll('object').length,
      doc.querySelectorAll('build item').length,
      doc.querySelectorAll('basematerials base').length,
    ]
  }, xml)
  assert.deepEqual(info, [0, count, count, count])
  return xml
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await check(await download('3MF'), 1)
  await click('Base plate')
  await click('Duplicate')
  await wait()
  const many = await check(await download('3MF'), 2)
  const one = await check(await download('3MF', true), 1)
  const n = (one.match(/<triangle /g) || []).length
  assert.equal(n * 2, (many.match(/<triangle /g) || []).length)
  const step = await download('STEP', true)
  assert.ok(step.length > 2000)
  await page.setViewportSize({ width: 320, height: 568 })
  await page.locator('header .export').tap()
  await field('Solids to export').selectOption({ index: 2 })
  await page.screenshot({ path: '../export-one.png' })
  const file = page.waitForEvent('download')
  await page.locator('.dialog.export .format').filter({ hasText: 'STL' }).tap()
  const stl = readFileSync(await (await file).path())
  assert.equal(stl.readUInt32LE(80), n)
  await page.locator('header .export').tap()
  await field('Solids to export').selectOption({ index: 1 })
  const save = page.waitForEvent('download')
  await page.locator('.dialog.export .format').filter({ hasText: 'PlaneToPart project' }).tap()
  const doc = JSON.parse(readFileSync(await (await save).path()))
  assert.equal(doc.features.length, 10)
  assert.deepEqual(errors, [])
  console.log('3MF objects, STEP and STL selection, plus complete phone project backup passed')
} finally {
  await browser.close()
}
