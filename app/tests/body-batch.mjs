import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, hasTouch: true })
const m = page.mouse
const wait = (n = 350) => page.waitForTimeout(n)
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(5200)
const box = (id, name, extra = {}) => ({
  id,
  body: id,
  name,
  shape: 'rect',
  op: 'new',
  x: 0,
  y: 0,
  z: 0,
  w: 80,
  d: 50,
  h: 30,
  rotation: 0,
  radius: 0,
  finish: 'chamfer',
  rim: 'both',
  size: 0,
  color: '#b3c1d3',
  hidden: false,
  ...extra,
})
const load = async (name, features, op) => {
  await page.keyboard.press('Escape')
  await wait(100)
  await page.getByLabel('Project menu', { exact: true }).click()
  const result = page.waitForEvent('filechooser')
  await click('Open file')
  const combines = op ? [{ id: 'c', a: 'a', b: 'b', op, hidden: false }] : []
  const doc = {
    id: 'demo' + name.replace(/ /g, ''),
    name,
    features,
    combines,
    modified: Date.now(),
    selected: '',
  }
  await (
    await result
  ).setFiles({
    name: doc.id + '.planetopart',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  })
  await wait(650)
  assert.ok((await page.title()).startsWith(name))
}
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const top = async () => {
  await page.locator('[data-face=top]').click()
  await wait()
}

const snap = (tag) => page.screenshot({ path: '../' + engine + '-batch-' + tag + '.png' })
const group = page.locator('.batch-tools')
const count = async (n) => {
  await page.locator('.batch-tools[data-count="' + n + '"]').waitFor()
  assert.equal(await group.getAttribute('data-count'), String(n))
}
const part = box('a', 'Plate', { h: 12 })
const bore = (x) => ({ x, w: 16, d: 16, shape: 'circle', z: -4 })
const pieces = [
  part,
  box('b', 'Left cutter', bore(-20)),
  box('c', 'Right cutter', bore(20)),
  box('spare', 'Spare', { x: 70, w: 16, d: 16, h: 12 }),
]
const layout = async (selector) => {
  const controls = page.locator(selector + ' button')
  for (const b of await controls.all()) {
    assert.ok(
      await b.evaluate((el) => {
        const box = el.getBoundingClientRect()
        return (
          box.x >= 0 &&
          box.x + box.width <= innerWidth &&
          el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
        )
      }),
      'Unreachable ' + (await b.getAttribute('aria-label')),
    )
  }
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await load('Quick cut', pieces)
  await top()
  await click('Fit to screen (F)')
  await wait()
  await snap('start')
  await m.dblclick(421, 430)
  await page.locator('.body-tools').waitFor()
  await click('Select multiple bodies')
  await count(1)
  await page.touchscreen.tap(301, 430)
  await count(2)
  await m.click(541, 430)
  await count(3)
  await snap('picked')
  await click('Preview Intersect')
  await page
    .locator('.feedback')
    .filter({ hasText: /empty|no material|remove/i })
    .waitFor()
  assert.equal(await page.getByRole('button', { name: 'Apply group operation' }).isDisabled(), true)
  await click('Preview Union')
  await page.locator('.batch-tools[data-preview=true]').waitFor()
  await click('Preview Subtract')
  await page.locator('.batch-tools[data-preview=true]').waitFor()
  await click('Change target')
  await wait()
  assert.equal(await group.getAttribute('data-preview'), 'false')
  await click('Make Plate the target')
  await page.locator('.batch-tools[data-preview=true]').waitFor()
  await snap('cut')
  assert.equal((await state()).combines?.length || 0, 0)
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await wait()
    await layout('.batch-tools')
    await snap('preview-' + width)
  }
  await click('Cancel group preview')
  await count(3)
  await page.setViewportSize({ width: 320, height: 568 })
  await wait()
  await layout('.batch-tools')
  await snap('multi-phone')
  await click('Preview Subtract')
  await click('Apply group operation')
  await wait()
  const applied = await state()
  assert.equal(applied.combines.length, 2)
  assert.deepEqual(
    applied.combines.map((c) => [c.a, c.b, c.op]),
    [
      ['a', 'b', 'cut'],
      ['a', 'c', 'cut'],
    ],
  )
  assert.deepEqual(
    applied.features.map((f) => f.hidden),
    [false, false, false, false],
  )
  await layout('.body-tools')
  await snap('result')
  await page.setViewportSize({ width: 1280, height: 840 })
  await wait()
  await click('Isolate body')
  await page.locator('[aria-label="Exit isolation"]').waitFor()
  await snap('isolated')
  await click('Measure')
  await wait()
  const value = parseFloat(await page.locator('button.volume').innerText())
  assert.ok(Math.abs(value - ((80 * 50 - 2 * Math.PI * 64) * 12) / 1000) < 0.05, 'isolated volume ' + value)
  await click('Exit isolation')
  await page.keyboard.press('Escape')
  await click('Undo')
  await wait()
  assert.equal((await state()).combines?.length || 0, 0)
  await click('Select')
  await click('Fit to screen (F)')
  await wait()
  await page.keyboard.down('Shift')
  await m.click(421, 430)
  await m.click(301, 430)
  await page.keyboard.up('Shift')
  await count(2)
  await click('Export selected bodies')
  assert.equal(await page.getByLabel('Solids to export').inputValue(), '@picked')
  const request = page.waitForEvent('download')
  await page.locator('.format').filter({ hasText: '3MF' }).first().click()
  assert.match((await request).suggestedFilename(), /2 bodies.3mf/)
  await wait()
  await click('Move selected bodies')
  assert.equal(await page.locator('.transform-list input:checked').count(), 2)
  await page.getByLabel('Move X').fill('2')
  await page.getByLabel('Move X').press('Enter')
  await click('Move 2 bodies')
  await wait()
  assert.deepEqual(
    (await state()).features.map((f) => f.x),
    [2, -18, 20, 70],
  )
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'Multi-body picks, previews, reordering, mobile Apply, isolate, undo, group export and transform passed.',
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-640), errors)
  await snap('error')
  throw e
} finally {
  await browser.close()
}
