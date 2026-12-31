import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const page = await browser.newPage({
  viewport: { width: 1280, height: 840 },
  hasTouch: true,
  acceptDownloads: true,
})
const wait = (n = 450) => page.waitForTimeout(n)
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const field = (name) => page.getByLabel(name, { exact: true })
const edit = async (name, n) => {
  await field(name).fill(String(n))
  await field(name).press('Enter')
}
const doc = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const snap = (name) => page.screenshot({ path: '../' + engine + '-bolt-' + name + '.png' })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(13500)
const flange = {
  id: 'disk',
  body: 'disk',
  shape: 'circle',
  op: 'new',
  color: '#aabbcf',
  name: 'Disk',
  w: 60,
  d: 60,
  h: 6,
  rotation: 0,
  radius: 0,
  size: 0,
  x: 0,
  y: 0,
  z: 0,
  finish: 'fillet',
  rim: 'top',
  hidden: false,
}
async function load(input) {
  await field('Project menu').click()
  const pending = page.waitForEvent('filechooser')
  await click('Open file')
  await (
    await pending
  ).setFiles({
    name: 'Flange.planetopart',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(input)),
  })
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await wait()
}
async function download(title) {
  await page.locator('.export').first().click()
  const pending = page.waitForEvent('download', { timeout: 35000 })
  await page.locator('.format').filter({ hasText: title }).first().click()
  return readFileSync(await (await pending).path())
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await load({ name: 'Flange', features: [flange], selected: flange.id })
  await page.keyboard.press('o')
  await click('Bolt circle')
  await click('Counterbore')
  await click('Enter an expression for Hole diameter')
  assert.equal(await field('Hole diameter').getAttribute('inputmode'), 'text')
  await edit('Hole diameter', '3/16in + 0.7375 mm')
  assert.equal(await field('Hole diameter').inputValue(), '5.5')
  await edit('Head diameter', '9.5')
  await edit('Recess depth', 2.5)
  await edit('Pitch diameter', 44)
  await edit('Hole count', 5)
  await edit('Start angle', 30)
  await wait()
  assert.equal(await page.locator('[data-hole]').count(), 5)
  const mark = page.locator('[data-hole="1"] circle').first()
  const box = await mark.boundingBox()
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 16, y + 28, { steps: 6 })
  await page.mouse.up()
  await wait()
  assert.notEqual(await field('Pitch diameter').inputValue(), '44')
  assert.notEqual(await field('Start angle').inputValue(), '30')
  await edit('Pitch diameter', 44)
  await edit('Hole count', 4)
  await edit('Start angle', 0)
  await snap('layout')
  await page.setViewportSize({ width: 390, height: 844 })
  await wait()
  await edit('Recess depth', 8)
  await click('Cut 4 holes')
  await button('Allow breakthrough').waitFor()
  assert.equal((await doc()).features.length, 1)
  await snap('warning')
  await edit('Recess depth', 2.5)
  await click('Preview')
  await wait()
  await snap('phone')
  await click('Cut 4 holes')
  await wait()
  const cut = await doc()
  assert.equal(cut.features.length, 2)
  assert.deepEqual(cut.features[1].pattern, { count: 4, diameter: 44 })
  await click('Undo')
  await wait()
  assert.equal((await doc()).features.length, 1)
  await click('Redo')
  await wait()
  await page.setViewportSize({ width: 1280, height: 840 })
  await wait()
  const saved = JSON.parse(await download('PlaneToPart project'))
  await load(saved)
  await click('Edit bolt circle')
  await edit('Hole count', '6')
  await edit('Start angle', '15')
  await click('Update circle')
  await wait()
  const result = await doc()
  assert.equal(result.features.length, 2)
  assert.equal(result.features[1].id, cut.features[1].id)
  assert.equal(result.features[1].rotation, 15)
  assert.equal(result.features[1].pattern.count, 6)
  await page.keyboard.press('u')
  await click('Add variable')
  await field('Variable name 1').fill('thickness')
  await field('Expression 1').fill('1 in + 1/2 in')
  assert.equal((await page.locator('.variable-row output').first().innerText()).trim(), '38.1')
  await field('Expression 1').fill('2')
  await click('Link dimension')
  await field('Dimension 1').selectOption('part:disk:h')
  await field('Formula 1').fill('thickness')
  await click('Apply changes')
  await button('Allow breakthrough').waitFor()
  assert.equal((await doc()).features[0].h, 6)
  await click('Allow breakthrough')
  await wait()
  assert.equal((await doc()).features[0].h, 2)
  assert.match(await page.locator('.seat-alert').first().getAttribute('title'), /no Ø5.5/)
  await click('Undo')
  await wait()
  assert.equal((await doc()).features[0].h, 6)
  assert.equal(await page.locator('.seat-alert').count(), 0)
  const file = await download('STEP')
  assert.equal(file.toString().match(/CYLINDRICAL_SURFACE\(/g)?.length, 13)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'bolt circle drag and linking, phone preview, compound inch entry, warning and override, undo, reload and STEP passed.',
  )
} catch (e) {
  await snap('error')
  console.error((await page.locator('body').innerText()).slice(-490), errors)
  throw e
} finally {
  await browser.close()
}
