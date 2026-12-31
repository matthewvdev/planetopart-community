import { readFileSync } from 'node:fs'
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
page.setDefaultTimeout(42000)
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
const button = (name) => page.getByRole('button', { name, exact: true })
const input = (name) => page.getByLabel(name, { exact: true })
const snap = (tag) => page.screenshot({ path: '../' + engine + '-fit-' + tag + '.png' })
const panel = page.locator('.fit-panel')
const ready = async () => {
  await page.locator('.fit-report[data-ready=true]').waitFor()
  await wait(300)
}
const open = async () => {
  await input('Project menu').click()
  await click('Check interference')
  await ready()
}
const parts = [
  box('a', 'Support', { w: 60, d: 50, h: 12 }),
  box('b', 'Pin', { shape: 'circle', x: 17, z: 9, w: 16, d: 16, h: 30 }),
  box('c', 'Stop', { w: 15, d: 50, h: 12, x: 37.52 }),
  box('d', 'Cap', { w: 15, d: 50, h: 4, x: 37.52, z: 12 }),
]
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await load('Inspection', parts)
  await click('Select')
  const before = await state()
  await open()
  assert.match(await panel.innerText(), /1 overlap/)
  assert.match(await panel.innerText(), /603\.18578/)
  await snap('pair')
  await click('Overlap')
  await wait()
  await snap('common')
  await click('Assembly')
  await wait()
  await snap('whole')
  await page.getByRole('button', { name: /Contacts 1/ }).click()
  assert.match(await panel.innerText(), /surfaces meet/)
  await snap('contact')
  await input('Minimum clearance').fill('0.05')
  await input('Minimum clearance').press('Enter')
  await click('Check fit')
  await ready()
  await page.getByRole('button', { name: /Gaps 2/ }).click()
  assert.match(await panel.innerText(), /0\.02 mm/)
  const download = page.waitForEvent('download')
  await click('Export fit report')
  const csv = readFileSync(await (await download).path(), 'utf-8')
  assert.match(csv, /Overlap,603\.1857/)
  assert.match(csv, /Contact,,0/)
  assert.match(csv, /Tight gap,,0\.0/)
  await page.setViewportSize({ width: 390, height: 844 })
  await wait()
  await click('Zoom to result')
  await snap('gap')
  await click('Done')
  await panel.waitFor({ state: 'hidden' })
  assert.deepEqual((await state()).features, before.features)
  await open()
  await snap('phone')
  await page.setViewportSize({ width: 320, height: 568 })
  await wait()
  await snap('320')
  assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth))
  await click('Close inspection')
  await page.setViewportSize({ width: 1280, height: 840 })
  await wait()
  await button('Support').click()
  await button('Pin').click({ modifiers: ['Shift'] })
  await page.locator('.batch-tools[data-count="2"]').waitFor()
  await click('Check interference')
  await ready()
  assert.equal(await input('Inspect bodies').inputValue(), 'picked')
  assert.match(await panel.innerText(), /1 pair checked/)
  await input('Inspect bodies').selectOption('visible')
  await click('Check fit')
  await ready()
  assert.match(await panel.innerText(), /6 pairs checked/)
  await click('Select pair for editing')
  await page.locator('.batch-tools[data-count="2"]').waitFor()
  assert.deepEqual((await state()).features, before.features)
  await load('Clean check', [
    box('x1', 'Left', { x: -125 }),
    box('x2', 'Center'),
    box('x3', 'Right', { x: 125 }),
  ])
  await open()
  assert.match(await panel.innerText(), /No interference/)
  const complete = page.waitForEvent('download')
  await click('Export fit report')
  const text = readFileSync(await (await complete).path(), 'utf8')
  assert.ok(text.includes('Summary,"Clean check","Visible bodies",3,3,0,0,0,0,0,3,0'))
  await click('Done')
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'Interference, contacts, minimum gap, three preview modes, non-destructive report, CSV, multiple selected bodies and phone passed',
  )
} catch (e) {
  console.log(errors, (await page.locator('body').innerText()).slice(-650))
  await snap('error')
  throw e
} finally {
  await browser.close()
}
