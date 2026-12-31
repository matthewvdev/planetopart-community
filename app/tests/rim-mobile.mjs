import { chromium, firefox, webkit } from 'playwright-core'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const page = await browser.newPage({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  acceptDownloads: true,
})
const button = (name) => page.getByRole('button', { name, exact: true })
const snap = (name) => page.screenshot({ path: '../' + engine + '-rim-' + name + '.png' })
const wait = (n = 465) => page.waitForTimeout(n)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(18000)
const load = async (name, buffer) => {
  await page.getByLabel('Project menu').click()
  const chooser = page.waitForEvent('filechooser')
  await button('Open file').click()
  await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer })
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await wait()
}
const save = async (type) => {
  await page.locator('.export').first().click()
  const target = page.waitForEvent('download', { timeout: 35000 })
  await page.locator('.format').filter({ hasText: type }).first().click()
  return readFileSync(await (await target).path())
}
const plate = {
  id: 'disk',
  body: 'disk',
  op: 'new',
  name: 'Disk',
  shape: 'circle',
  w: 60,
  d: 60,
  h: 6,
  color: '#a2b7ca',
  x: 0,
  y: 0,
  z: 0,
  radius: 0,
  size: 0,
  rotation: 0,
  finish: 'fillet',
  rim: 'top',
  hidden: false,
}
const bolts = {
  ...plate,
  id: 'bolts',
  name: 'Bolt circle',
  op: 'cut',
  w: 5.5,
  d: 5.5,
  z: -4,
  h: 10,
  through: true,
  drill: { style: 'bore', head: 9.5, depth: 2.5, side: 1, angle: 90 },
  pattern: { diameter: 44, count: 4 },
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await load(
    'Plate.planetopart',
    Buffer.from(JSON.stringify({ name: 'Test plate', features: [plate, bolts], selected: plate.id })),
  )
  const step = await save('STEP')
  await load('Drilled.step', step)
  await page.locator('[data-face=top]').click()
  await wait()
  for (const [width, height] of [
    [390, 844],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height })
    await page.keyboard.press('f')
    await wait()
    const b = await page.locator('canvas').first().boundingBox()
    const scale = Math.min((b.width * 0.78) / 60, (b.height * 0.69) / 60)
    const center = [b.x + b.width * 0.5 - scale * 22, b.y + b.height * 0.5]
    const at = [center[0], center[1] + scale * 4.75]
    await page.touchscreen.tap(...at)
    await page.locator('.edge-tools[data-ready=true]').waitFor()
    const hint = page.locator('#edge-grip .rim-diameter')
    assert.equal(await hint.innerText(), 'Ø9.5 mm')
    const grip = await page.locator('#edge-grip').boundingBox()
    assert(Math.abs(grip.x + grip.width / 2 - center[0]) > scale * 4.75 + 20)
    await button('Select multiple edges').tap()
    assert.equal(await page.locator('.edge-group-menu .ring-indicator').innerText(), 'Ø9.5 mm')
    await snap(width + '-menu')
    await page
      .getByRole('button', { name: /Same plane/ })
      .first()
      .tap()
    assert.equal(await hint.innerText(), '4 × Ø9.5 mm')
    await snap(width + '-four')
    if (width === 390) await page.keyboard.press('Escape')
  }
  await button('Chamfer edge').tap()
  const amount = page.getByLabel('Edge size', { exact: true })
  await amount.fill('0.6')
  await amount.press('Enter')
  await page.locator('.edge-tools[data-applied=true][data-pending=false]').waitFor()
  await button('Done editing edge').tap()
  await wait()
  const doc = JSON.parse(await save('PlaneToPart project'))
  assert.equal(doc.features.at(-1).edgeFinish.keys.length, 4)
  assert.equal(doc.features.at(-1).edgeFinish.size, 0.6)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'STEP round trip, 390 and 320 px exact rim, displaced grip, 4 × Ø9.5 and grouped chamfer passed.',
  )
} catch (e) {
  await snap('error')
  console.error((await page.locator('body').innerText()).slice(-435), errors)
  throw e
} finally {
  await browser.close()
}
