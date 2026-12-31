import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const context = await browser.newContext({
  viewport: { width: 1280, height: 840 },
  hasTouch: true,
  acceptDownloads: true,
})
const errors = []
let page = await context.newPage()
const ready = async () => {
  page.setDefaultTimeout(6500)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
}
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const field = (name) => page.getByLabel(name, { exact: true })
const words = () => page.locator('textarea')
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const wait = (n = 350) => page.waitForTimeout(n)
const text = async () =>
  Object.values((await state()).paths?.[0]?.sketch.curves ?? {}).find((c) => c.kind === 'text')?.words
const near = (a, b, tol, why = '') => assert.ok(Math.abs(a - b) <= tol, why + ' ' + a + ' should be ' + b)
const enter = async (name, value) => {
  await field(name).fill(String(value))
  await field(name).press('Enter')
  await wait()
}
const font = async (name) => {
  await page.locator('.font-now').click()
  await page.getByRole('option', { name, exact: true }).click()
  await wait(500)
}
const file = async (format) => {
  await page.locator('header .export').click()
  const download = page.waitForEvent('download', { timeout: 60000 })
  await page.locator('.format').filter({ hasText: format }).first().click()
  const data = readFileSync(await (await download).path())
  await wait()
  return data
}
try {
  await ready()
  await click('New design')
  await click('Path')
  await wait()

  // One tap places it, typing replaces the words, and all of the typing is one step.
  await page.keyboard.press('w')
  assert.equal(await button('Text').getAttribute('aria-pressed'), 'true')
  await wait(400)
  await page.mouse.click(420, 470)
  await words().waitFor()
  await wait()
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'TEXTAREA', 'ready to type')
  await page.keyboard.type('Pattern & Co')
  await wait()
  await words().blur()
  await wait()
  let now = await text()
  assert.equal(now.text, 'Pattern & Co')
  assert.equal(now.font, 'inter-700')
  // Undo takes back the words, not a letter, and then the text itself.
  await page.keyboard.press('Control+z')
  await wait()
  assert.equal((await text()).text, 'Text')
  await page.keyboard.press('Control+z')
  await wait()
  assert.equal(await text(), undefined)
  await page.keyboard.press('Control+Shift+z')
  await page.keyboard.press('Control+Shift+z')
  await wait()
  assert.equal((await text()).text, 'Pattern & Co')

  // Its fields.
  await click('Select')
  await page.mouse.click(425, 462)
  await words().waitFor()
  await enter('Letter height', 20)
  assert.equal((await text()).size, 20)
  await enter('Text width', 100)
  near(Number(await field('Text width').inputValue()), 100, 0.01, 'width')
  await enter('Text angle', 15)
  await enter('Letter spacing', 10)
  now = await text()
  assert.deepEqual([now.turn, now.gap], [15, 0.1])
  await enter('Text angle', 0)
  await enter('Letter spacing', 0)
  await click('Point in the middle')
  await wait()
  assert.equal((await text()).align, 'center')
  await click('Point at the left')

  // The list shows every font in its own letters.
  await page.locator('.font-now').click()
  await wait(900)
  assert.equal(await page.locator('.font-list [role=option]').count(), 10)
  assert.equal(await page.locator('.font-list [role=option] svg').count(), 10)
  await page.screenshot({ path: '../text-fonts.png' })
  await page.getByRole('option', { name: 'Pacifico' }).click()
  await wait(600)
  now = await text()
  assert.equal(now.fontName, 'Pacifico')
  assert.equal(now.text, 'Pattern & Co')
  await page.screenshot({ path: '../text-sketch.png' })

  // A letter that a font does not have is said, not left out in silence.
  await words().fill('龍 mega')
  await wait(500)
  await page.getByText('This font has no 龍').waitFor()
  await words().fill('Pattern & Co')
  await wait(400)
  await words().blur()
  await wait()

  // Straight on to a solid: one item for the whole text.
  await click('Extrude or engrave this text')
  await wait(600)
  await page.locator('.region-bar .primary').click()
  await wait(900)
  let doc = await state()
  assert.equal(doc.features.length, 1)
  assert.equal(doc.features[0].name, '“Pattern & Co”')
  const parts = doc.features[0].outlines.length + 1
  await page.screenshot({ path: '../text-solid.png' })

  // Other words from the solid, and it follows.
  await click('Edit text')
  await words().waitFor()
  assert.equal(await words().inputValue(), 'Pattern & Co')
  await font('Inter Bold')
  await words().fill('OK!')
  await wait(400)
  await words().blur()
  await wait(500)
  await click('Done')
  await wait(700)
  doc = await state()
  assert.equal(doc.features.length, 1)
  assert.equal(doc.features[0].name, '“OK!”')
  assert.notEqual(doc.features[0].outlines.length + 1, parts)
  assert.deepEqual(
    doc.features[0].outlines.map((o) => o.kind).sort(),
    ['hole', 'island', 'island', 'island'],
    'O with its hole, K, ! with its dot',
  )
  const step = (await file('STEP')).toString()
  assert.equal(step.match(/MANIFOLD_SOLID_BREP/g).length, 4)
  assert.ok(step.includes('B_SPLINE_CURVE_WITH_KNOTS'), 'letters keep their curves')

  // Everything is there after a reload.
  await page.reload()
  await page.locator('.arrow').waitFor()
  assert.equal((await text()).text, 'OK!')
  assert.equal((await state()).features[0].outlines.length, 4)

  // Engraved into the front of a block.
  await click('New design')
  await wait()
  await page.touchscreen.tap(320, 270)
  await page.touchscreen.tap(720, 600)
  await wait()
  await page.keyboard.type('30')
  await page.keyboard.press('Enter')
  await wait()
  await click('Select')
  await wait()
  await page.touchscreen.tap(420, 450)
  await wait()
  await click('Path on face')
  await wait()
  await click('Text')
  await wait(400)
  await page.touchscreen.tap(430, 420)
  await words().waitFor()
  await wait()
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'TEXTAREA', 'also after a tap')
  await page.keyboard.type('N8')
  await wait(400)
  await click('Extrude or engrave this text')
  await wait(500)
  await field('Region operation').selectOption('cut')
  await wait()
  await page.screenshot({ path: '../text-engrave.png' })
  await page.locator('.region-bar .primary').click()
  await wait(900)
  doc = await state()
  const [block, cut] = doc.features
  assert.equal(cut.op, 'cut')
  assert.equal(cut.on.of, block.id)
  assert.equal(cut.name, '“N8”')
  assert.deepEqual(
    cut.outlines.map((o) => o.kind),
    ['island', 'hole', 'hole'],
  )
  await page.screenshot({ path: '../text-engraved.png' })

  // A font of one's own stays on the device, and a design does not hold it.
  await click('Edit text')
  await words().waitFor()
  await page.locator('.font-now').click()
  const chooser = page.waitForEvent('filechooser')
  await click('Open a font file')
  await (await chooser).setFiles('src/fonts/BebasNeue.woff')
  await wait(700)
  now = await text()
  assert.equal(now.text, 'N8')
  assert.match(now.font, /^own/)
  assert.ok(JSON.stringify(await state()).length < 60000, 'no font inside the design')
  await click('Done')
  await wait(500)
  await page.reload()
  await page.locator('.arrow').waitFor()
  await page.getByText('“N8”', { exact: true }).first().click()
  await wait()
  await click('Edit text')
  await words().waitFor()
  await wait(400)
  await page.locator('.font-now').click()
  await wait(400)
  assert.equal(await page.locator('.font-list [role=option]').count(), 11, 'still there')
  assert.equal(await page.locator('.font-list [aria-selected=true]').count(), 1)
  await page.locator('.font-row .icon').click()
  await wait(400)
  assert.equal(await page.locator('.font-list [role=option]').count(), 10)
  await page.getByText('is not on this device').waitFor()
  await words().fill('N9')
  await wait(500)
  assert.equal((await text()).text, 'N8', 'the letters stay when their font is gone')
  // Something that is no font is refused in words.
  const again = page.waitForEvent('filechooser')
  if (!(await button('Open a font file').isVisible())) await page.locator('.font-now').click()
  await click('Open a font file')
  await (await again).setFiles('package.json')
  await wait(400)
  assert.equal((await text()).text, 'N8')

  // On a phone the field stays above the keyboard and the panel can be reached.
  await page.close()
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  })
  page = await phone.newPage()
  await ready()
  await page.getByTitle('Start a new design').first().tap()
  await wait()
  if (!(await button('Path').first().isVisible())) await button('More tools').tap()
  await wait()
  await button('Path').first().tap()
  await wait()
  await button('Text').tap()
  await wait(500)
  await page.touchscreen.tap(60, 200)
  await words().waitFor()
  await wait()
  const box = await words().boundingBox()
  assert.ok(box.y < 500, 'the field is above an on-screen keyboard: ' + box.y)
  await page.keyboard.type('Madelynne')
  await wait(500)
  await button('Extrude or engrave this text').tap()
  await wait(500)
  await page.locator('.region-bar .primary').tap()
  await wait(900)
  doc = await state()
  assert.deepEqual([doc.features.length, doc.features[0].name], [1, '“Madelynne”'])
  await page.screenshot({ path: '../text-phone.png' })
  assert.deepEqual(errors, [])
  console.log('text: type, fonts, sizes, undo, solid, edit, STEP, engrave, own font and phone passed')
} finally {
  await browser.close()
}
