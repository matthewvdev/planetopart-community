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
const snap = (name) => page.screenshot({ path: '../' + engine + '-offset-hole-' + name + '.png' })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(30000)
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
  const plate = {
    ...flange,
    id: 'plate',
    body: 'plate',
    name: 'Plate',
    shape: 'rect',
    w: 72,
    d: 60,
    h: 8,
    x: 18.572,
    y: 29.97,
    z: 9,
  }
  await load({ name: 'Plate test', features: [plate], selected: plate.id })
  await page.keyboard.press('o')
  await click('Counterbore')
  await edit('Hole diameter', 5.5)
  await edit('Head diameter', 9.5)
  await edit('Recess depth', 3.5)
  await click('At face center')
  await click('Face center')
  assert.equal(Number(await field('Hole offset X').inputValue()), 0)
  await edit('Hole offset X', 24)
  assert.ok(await button('Mirror across center').isVisible())
  await edit('Hole offset Y', -21)
  await click('Plane origin')
  assert.equal(Number(await field('Hole center X').inputValue()), 42.572)
  assert.equal(Number(await field('Hole center Y').inputValue()), 8.97)
  await click('Face center')
  await click('Mirror to four corners')
  await wait()
  assert.equal(await page.locator('[data-hole]').count(), 4)
  await snap('mirrored')
  await page.setViewportSize({ width: 390, height: 844 })
  await wait()
  await page.getByTitle('Center 2', { exact: true }).tap()
  assert.equal(Number(await field('Hole offset X').inputValue()), -24)
  assert.equal(Number(await field('Hole offset Y').inputValue()), -21)
  await field('Hole offset Y').scrollIntoViewIfNeeded()
  await snap('phone')
  await button('Cut 4 holes').tap()
  await button('Cancel hole').waitFor({ state: 'hidden' })
  await wait()
  const after = JSON.parse(await download('PlaneToPart project'))
  assert.deepEqual(
    after.features.slice(1).map((f) => [f.x, f.y]),
    [
      [42.572, 8.97],
      [-5.428, 8.97],
      [42.572, 50.97],
      [-5.428, 50.97],
    ],
  )
  await page.keyboard.press('Control+z')
  await wait()
  assert.equal((await doc()).features.length, 1)
  await page.keyboard.press('Control+y')
  await wait()
  assert.equal((await doc()).features.length, 5)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'Face-relative entry, mirror to four counterbores, mobile coordinate selection, project, undo/redo passed',
  )
} catch (e) {
  console.log(errors, (await page.locator('body').innerText()).slice(-650))
  await snap('error')
  throw e
} finally {
  await browser.close()
}
