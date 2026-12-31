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
const screen = page.locator('.paper-content')
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const shot = (name) => page.screenshot({ path: '../sheet-ui-' + name + '.png' })
async function tap(x, y) {
  const b = await screen.boundingBox()
  await page.touchscreen.tap(b.x + (x * b.width) / 297, b.y + (y * b.height) / 210)
  await page.waitForTimeout(170)
}
async function download(type) {
  const x = page.waitForEvent('download')
  await click(type)
  const file = await x
  return readFileSync(await file.path())
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('Export')
  await page.locator('.format').filter({ hasText: 'Drawing sheet' }).click()
  await screen.waitFor()
  await wait()
  await shot('desktop')
  await field('Drawing title').fill('Wheel <sample> & hub')
  await field('Drawing number').fill('W-100')
  await field('Revision').fill('C')
  await field('Note').fill('Review fit')
  await field('Sheet scale').selectOption('2')
  await page.getByRole('alert').filter({ hasText: 'scale' }).waitFor()
  await field('Sheet scale').selectOption('0')
  await wait()
  await click('Dimensions')
  await tap(35.75, 34.75)
  await tap(123.75, 34.75)
  await tap(58, 26)
  await wait()
  assert.ok((await page.locator('.sheet-mark').first().innerText()).includes('88 mm'))
  await field('Dimension type').selectOption('diameter')
  await tap(90.71, 49.79)
  await wait()
  assert.ok((await page.locator('.sheet-mark').last().innerText()).includes('31 mm'))
  await shot('marked')
  const svg = (await download('SVG')).toString('utf8')
  assert.ok(svg.includes('Wheel &lt;sample&gt; &amp; hub') && svg.includes('Ø31') && svg.includes('W-100'))
  assert.ok(svg.includes('stroke-dasharray'))
  const pdf = await download('PDF')
  assert.ok(pdf.toString('ascii').startsWith('%PDF-1.4'))
  assert.ok(pdf.length > 1000)
  await click('Done')
  await wait()
  assert.equal((await state()).sheets[0].marks.length, 2)
  await page.reload()
  await page.locator('.arrow').waitFor()
  await page.keyboard.press('y')
  await screen.waitFor()
  assert.equal(await field('Revision').inputValue(), 'C')
  await click('Dimensions')
  await page.locator('[title="Remove dimension 1"]').click()
  assert.equal(await page.locator('.sheet-mark').count(), 1)
  await click('Layout')
  await field('Paper size').selectOption('A3')
  await field('Sheet units').selectOption('in')
  await field('Hidden lines').uncheck()
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
    [820, 1180],
  ]) {
    await page.setViewportSize({ width, height })
    await wait()
    const before = await screen.boundingBox()
    assert.ok(
      before.x >= 0 && before.y >= 0 && before.x + before.width <= width && before.y + before.height <= height,
      JSON.stringify(before),
    )
    await button('Zoom sheet in').tap()
    assert.ok((await screen.boundingBox()).width > before.width)
    await button('Fit sheet').tap()
    await wait()
    await shot(width)
    const file = await download('PDF')
    assert.ok(file.toString('ascii').includes('/MediaBox [0 0 1190.5512 841.8898]'))
  }
  await click('Done')
  assert.equal((await state()).sheets[0].marks.length, 1)
  assert.equal((await state()).sheets[0].options.unit, 'in')
  assert.deepEqual(errors, [])
  console.log(
    'Drawing sheet, measured spacing, diameter, PDF and SVG, save/reload and four phone/tablet sizes passed',
  )
} catch (e) {
  console.error((await page.locator('body').innerText()).slice(-800))
  await shot('failed')
  throw e
} finally {
  await browser.close()
}
