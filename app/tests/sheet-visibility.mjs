import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const { base } = await import(pathToFileURL('src/model.ts').href)
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  acceptDownloads: true,
})
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const marks = page.locator('.sheet-mark')
const screen = page.locator('.paper-content')
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(45000)
const tap = async (radius) => {
  const b = await screen.boundingBox()
  await page.touchscreen.tap(b.x + ((79.75 + radius) * b.width) / 297, b.y + (57 * b.height) / 210)
  await page.waitForTimeout(250)
}
const save = async (type) => {
  const f = page.waitForEvent('download')
  await click(type)
  return readFileSync(await (await f).path(), 'utf8')
}
const setHidden = async (value) => {
  await click('Layout')
  await field('Hidden lines').setChecked(value)
  await click('Dimensions')
  await page.waitForTimeout(280)
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  const points = Array.from({ length: 24 }, (_, i) => [
    Math.cos((i * Math.PI) / 12) / 2,
    Math.sin((i * Math.PI) / 12) / 2,
  ])
  const grip = { ...base, w: 48, d: 48, z: 4, h: 12, radius: 0, size: 0, shape: 'polygon', points }
  const boss = { ...base, id: 'boss', shape: 'circle', w: 26, d: 26, h: 4.2, op: 'join', size: 0, radius: 0 }
  const bore = { ...boss, id: 'bore', op: 'cut', w: 6.5, d: 6.5, z: -1, h: 18 }
  const recess = { ...bore, id: 'recess', w: 13, d: 13, z: 13.5, h: 3.5 }
  const doc = {
    name: 'Selector',
    id: 'selector',
    features: [grip, boss, bore, recess],
    selected: 'plate',
    modified: 1,
  }
  await field('Project menu').click()
  const prompt = page.waitForEvent('filechooser')
  await click('Open file')
  await (
    await prompt
  ).setFiles({
    name: 'Selector.planetopart',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  })
  await page.waitForFunction(() => document.title.startsWith('Selector'))
  await page.keyboard.press('y')
  await screen.waitFor()
  for (const option of ['Hidden lines', 'Center marks', 'Overall dimensions']) await field(option).uncheck()
  await click('Dimensions')
  await field('Dimension type').selectOption('diameter')
  await page.waitForTimeout(450)
  await tap(24)
  await tap(13)
  assert.equal(await marks.count(), 0)
  await tap(6.5)
  await marks.first().waitFor()
  assert.match(await marks.first().innerText(), /13 mm/)
  await setHidden(true)
  await tap(13)
  await marks.nth(1).waitFor()
  assert.match(await marks.nth(1).innerText(), /26 mm/)
  assert.match(await save('SVG'), /Ø26/)
  await setHidden(false)
  assert.match(await marks.nth(1).innerText(), /hidden/i)
  await page.screenshot({ path: '../' + engine + '-sheet-visibility.png' })
  const svg = await save('SVG'),
    pdf = await save('PDF')
  assert.match(svg, /Ø13/)
  assert.doesNotMatch(svg, /Ø26/)
  assert.match(pdf, /<d83133>/i)
  assert.doesNotMatch(pdf, /<d83236>/i)
  await click('Done')
  await page.waitForTimeout(570)
  await page.reload()
  await page.keyboard.press('y')
  await screen.waitFor()
  await click('Dimensions')
  assert.match(await marks.nth(1).innerText(), /hidden/i)
  await setHidden(true)
  assert.match(await marks.nth(1).innerText(), /26 mm/)
  assert.match(await save('PDF'), /<d83236>/i)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    '390 px touch: grip, blank, visible & suppressed diameters, both saved formats, reload and restore passed',
  )
} catch (error) {
  console.error((await page.locator('body').innerText()).slice(-800))
  await page.screenshot({ path: '../' + engine + '-sheet-error.png' })
  throw error
} finally {
  await browser.close()
}
