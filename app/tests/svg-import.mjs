import { chromium, firefox, webkit } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const page = await browser.newPage({
  viewport: { width: 1300, height: 840 },
  acceptDownloads: true,
  hasTouch: true,
})
const errors = [],
  network = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('request', (r) => {
  if (/^https?:/.test(r.url())) network.push(r.url())
})
page.setDefaultTimeout(33000)
const button = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.getByLabel(name, { exact: true })
const click = (name) => button(name).click()
const snap = async (name) => {
  await page.waitForTimeout(400)
  await page.screenshot({ path: '../' + engine + '-svg-' + name + '.png' })
}
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const preview = page.getByRole('img', { name: 'Drawing preview' })
const source =
  '<svg xmlns="http://www.w3.org/2000/svg" width="100mm" height="60mm" viewBox="0 0 100 60"><rect width="80" height="60" rx="6" fill="#1962f0"/><circle cx="40" cy="30" r="12" fill="#ffffff"/><circle cx="92" cy="30" r="8" fill="#eb7121"/><text x="4" y="15">A</text><image href="https://example.invalid/ignore.png"/><script>window.svgTouched=true</script></svg>'
const open = async (art = source, insert = false) => {
  await click('Project menu')
  const chosen = page.waitForEvent('filechooser')
  await click(insert ? 'Insert into design' : 'Open file')
  const picker = await chosen
  assert.match(await picker.element().getAttribute('accept'), /\.svg/)
  await picker.setFiles({ name: 'Gasket.SVG', mimeType: 'image/svg+xml', buffer: Buffer.from(art) })
  await preview.waitFor()
}
async function download(label) {
  await page.locator('header .export').click()
  const d = page.waitForEvent('download', { timeout: 80000 })
  await page.locator('.dialog.export .format').filter({ hasText: label }).first().click()
  return readFileSync(await (await d).path())
}
const applied = async (label) => {
  await click(label)
  await preview.waitFor({ state: 'hidden' })
  await page.waitForTimeout(380)
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  const old = await state()
  await open()
  assert.equal(await field('SVG width').inputValue(), '100')
  assert.equal(await field('SVG height').inputValue(), '60')
  assert.match(await page.locator('.dialog.artwork').innerText(), /Convert text to outlines/)
  await snap('preview')
  await click('Cancel')
  assert.deepEqual(await state(), old)
  await open()
  await click('Extrude fills')
  await field('SVG width').fill('2 in')
  assert.equal(await field('SVG height').inputValue(), '30.48')
  await field('SVG width').fill('100')
  await field('SVG thickness').fill('3/8 in')
  await click('Include #ffffff')
  assert.equal(await field('SVG thickness').inputValue(), '9.525')
  await snap('colors')
  await applied('Import solids')
  const imported = await state()
  assert.deepEqual(
    imported.features.map((f) => f.op),
    ['new', 'cut', 'new'],
  )
  assert.equal(imported.features[0].h, 9.525)
  assert.equal(imported.features[0].pathLink.path, imported.paths[0].id)
  assert.equal(imported.features[0].pathLink.holes[0], imported.features[1].id)
  assert.equal(imported.features[2].color, '#eb7121')
  await snap('model')
  const backup = JSON.parse(await download('PlaneToPart project'))
  assert.equal(backup.features.length, 3)
  const step = (await download('STEP')).toString()
  assert.match(step, /MANIFOLD_SOLID_BREP/)
  await open(source, true)
  await field('SVG height').fill('30')
  await applied('Insert sketch')
  const added = await state()
  assert.equal(added.paths.length, 2)
  assert.notEqual(added.paths[0].id, added.paths[1].id)
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(310)
  assert.equal((await state()).paths.length, 1)
  const stroke =
    '<svg viewBox="0 0 90 40" xmlns="http://www.w3.org/2000/svg"><path d="M0 10C20 35 55 40 90 0" stroke="black" fill="none"/></svg>'
  await page.setViewportSize({ width: 390, height: 844 })
  await open(stroke)
  assert.equal(await button('Extrude fills').isEnabled(), false)
  assert.match(await page.locator('.dialog.artwork').innerText(), /no physical units/)
  await field('SVG width').fill('72')
  await snap('stroke')
  await applied('Import sketch')
  assert.equal((await state()).features.length, 0)
  await snap('open-sketch')
  for (const width of [320, 390, 844]) {
    await page.setViewportSize({ width, height: width > 450 ? 390 : 735 })
    await open()
    await click('Extrude fills')
    await click('Include #ffffff')
    await field('SVG thickness').fill('-4')
    assert.equal(await button('Import solids').isEnabled(), false)
    await field('SVG thickness').fill('2')
    await button('Import solids').scrollIntoViewIfNeeded()
    await snap('phone-' + width)
    const dims = await page.locator('.dialog.artwork').evaluate((el) => [el.scrollWidth, el.clientWidth])
    assert.ok(dims[0] <= dims[1] + 1, JSON.stringify(dims))
    await button('Cancel').tap()
  }
  assert.equal(await page.evaluate(() => window.svgTouched), undefined)
  assert.deepEqual(network, [])
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'SVG sketch and editable colored solids, white knockout, units, undo, exit, no external requests, STEP, desktop and three phone sizes passed',
  )
} catch (e) {
  await snap('error')
  console.error(errors, network)
  console.error((await page.locator('.dialog,.feedback').allInnerTexts()).map((s) => s.slice(0, 360)))
  throw e
} finally {
  await browser.close()
}
