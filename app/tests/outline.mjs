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
  viewport: { width: 1360, height: 840 },
  hasTouch: true,
  acceptDownloads: true,
})
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const wait = (n = 450) => page.waitForTimeout(n)
const snap = (name) => page.screenshot({ path: '../' + engine + '-outline-' + name + '.png' })
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(75000)
const save = async (format) => {
  const result = page.waitForEvent('download')
  await click('Save ' + format)
  const f = await result
  assert.ok(f.suggestedFilename().endsWith('.' + format.toLowerCase()))
  return readFileSync(await f.path(), 'utf8')
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await wait()
  await page.mouse.click(670, 350)
  await page.locator('.face-tools').waitFor()
  const original = (await state()).features
  await click('Trace face')
  await page.locator('.dialog.outline').waitFor()
  await page.keyboard.press('Escape')
  await page.locator('.dialog.outline').waitFor({ state: 'detached' })
  await click('Trace face')
  await page.locator('.contour-preview').waitFor()
  await snap('collar')
  assert.match(await page.locator('.contour-preview').innerText(), /52 × 52/)
  assert.equal(await field('Outline boundaries').inputValue(), 'all')
  const dxf = await save('DXF')
  assert.equal((dxf.match(/CIRCLE/g) || []).length, 2)
  assert.match(dxf, /40\s+15\.5/)
  assert.match(dxf, /40\s+26/)
  await field('Outline boundaries').selectOption('outside')
  const svg = await save('SVG')
  assert.equal((svg.match(/Z/g) || []).length, 1)
  assert.match(svg, /width="53mm"/)
  await field('Start DXF at lower left (0, 0)').check()
  const outside = await save('DXF')
  assert.equal((outside.match(/CIRCLE/g) || []).length, 1)
  assert.match(outside, /10\s+26\s+20\s+26/)
  await click('Close')
  await page.setViewportSize({ width: 390, height: 844 })
  await wait()
  await click('Export')
  await page.locator('.trace-shortcut').click()
  await page.locator('.contour-preview').waitFor()
  await snap('mobile')
  await page.setViewportSize({ width: 320, height: 568 })
  await wait()
  const dialog = page.locator('.dialog.outline')
  assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await snap('small')
  await click('Create sketch')
  await page.locator('.path-panel').waitFor()
  await wait(700)
  const copy = await state()
  assert.deepEqual(copy.features, original)
  assert.equal(copy.paths.length, 1)
  const path = copy.paths[0]
  assert.equal(path.curves.length, 2)
  assert.equal(path.level, 33)
  assert.ok(path.curves.every((c) => c.kind === 'circle'))
  await click('Done')
  await wait(400)
  await click('Undo')
  await wait(500)
  assert.equal((await state()).paths?.length || 0, 0)
  await click('Redo')
  await wait(600)
  await page.reload()
  await field('Project menu').waitFor()
  assert.deepEqual((await state()).paths[0].curves, path.curves)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'Selected face preview, cancellation, DXF, origin and openings, 1:1 SVG, editable path, undo, reload and phone passed.',
  )
} catch (e) {
  console.log(errors, (await page.locator('body').innerText()).slice(-580))
  await snap('error')
  throw e
} finally {
  await browser.close()
}
