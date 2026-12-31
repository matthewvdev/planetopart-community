import { chromium, firefox, webkit } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const page = await browser.newPage({
  viewport: { width: 1360, height: 840 },
  acceptDownloads: true,
  hasTouch: true,
})
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(45000)
const button = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.getByLabel(name, { exact: true })
const click = (name) => button(name).click()
const wait = (n = 400) => page.waitForTimeout(n)
const snap = async (name) => {
  await wait()
  await page.screenshot({ path: '../' + engine + '-stamp-' + name + '.png' })
}
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const preview = page.getByRole('img', { name: 'Drawing preview' })
const name = 'Badge.svg'
const source =
  '<svg width="6mm" height="7mm" viewBox="0 0 6 7"><path fill="#185fee" fill-rule="evenodd" d="M0 0H6V7H0Z M1 1H4V3H1Z"/></svg>'
const file = { name, mimeType: 'image/svg+xml', buffer: Buffer.from(source) }
const picked = page.locator('[data-selection=face]')
const onFace = async () => {
  await picked.waitFor()
  await click('Project menu')
  const pending = page.waitForEvent('filechooser')
  await click('Insert into design')
  await (await pending).setFiles(file)
  await preview.waitFor()
  await button('Engrave').waitFor({ timeout: 6800 })
  assert.match(await page.locator('.art-destination').innerText(), /52 × 52/)
}
const undo = async () => {
  await page.keyboard.press('Control+z')
  await wait(560)
  const restored = await state()
  assert.equal(restored.features.length, 5)
  assert.ok(!restored.combines?.length)
}
const placed = async (label) => {
  await click(label)
  await preview.waitFor({ state: 'hidden', timeout: 12000 })
  await wait()
  return state()
}
const artworkX = field('Artwork x offset')
const artworkY = field('Artwork y offset')
const originalPlane = async () => {
  await page.reload()
  await page.locator('.arrow').waitFor()
  await wait(650)
  await page.mouse.click(670, 350)
  await picked.waitFor()
}
async function pictureFace(op) {
  await originalPlane()
  await click('Project menu')
  const file = page.waitForEvent('filechooser')
  await click('Trace picture')
  await (await file).setFiles('examples/artwork/Mounting plate.png')
  await preview.waitFor()
  await click(op)
  await field('Picture width').fill('12')
  await artworkY.fill('-20')
  await field('Picture thickness').fill('0.8')
  await snap('picture-' + op)
  const doc = await placed(op + ' artwork')
  const engraving = op === 'Engrave'
  assert.deepEqual(
    doc.combines.map((c) => c.op),
    [engraving ? 'cut' : 'join'],
  )
  assert.equal(doc.features[5].outlines.filter((o) => o.kind === 'hole').length, 2)
  assert.equal(doc.features[5].pathLink.path, doc.paths[0].id)
  assert.equal(doc.features[5].h, 0.8)
  await click('Export')
  const download = page.waitForEvent('download')
  await page.locator('.dialog.export .format').filter({ hasText: 'STL' }).first().click()
  const bytes = readFileSync(await (await download).path())
  const mesh = new Mesh(
    new STLLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length)),
    new MeshBasicMaterial({ side: DoubleSide }),
  )
  const surface = (x, y) =>
    new Raycaster(new Vector3(x, y, 70), new Vector3(0, 0, -1)).intersectObject(mesh, false)[0]?.point.z
  assert.ok(Math.abs(surface(0.13, -20.1) - (engraving ? 32.2 : 33.8)) < 0.01)
  for (const x of [-4, 4]) assert.ok(Math.abs(surface(x, -20) - 33) < 0.01)
  assert.equal(surface(0.1, 0.17), undefined)
  mesh.geometry.dispose()
  mesh.material.dispose()
  await undo()
}
try {
  await page.goto((process.argv[3] || pathToFileURL('standalone/index.html').href) + '#editor')
  await page.locator('.arrow').waitFor()
  await wait(600)
  await page.mouse.click(670, 350)
  await onFace()
  await click('XY plane')
  assert.equal(await button('Engrave').count(), 0)
  await click('Extrude fills')
  await page.locator('.art-destination button').first().click()
  await click('Engrave')
  await field('SVG thickness').fill('0.8')
  await field('Artwork angle').fill('370')
  assert.equal(await button('Engrave artwork').isEnabled(), false)
  await field('Artwork angle').fill('0')
  await click('Engrave artwork')
  await page
    .locator('.art-buttons .error')
    .filter({ hasText: 'misses the selected face' })
    .waitFor({ timeout: 10000 })
  assert.equal((await state()).features.length, 5)
  const xy = await preview.evaluate((svg) => {
    const p = (x) => new DOMPoint(x, 0).matrixTransform(svg.getScreenCTM())
    return [p(0).x, p(0).y, p(20).x]
  })
  await page.mouse.move(xy[0], xy[1])
  await page.mouse.down()
  await page.mouse.move(xy[2], xy[1], { steps: 9 })
  await page.mouse.up()
  assert.ok(Math.abs(parseFloat(await artworkX.inputValue()) - 20) < 0.7, await artworkX.inputValue())
  await click('Center')
  assert.equal(await artworkX.inputValue(), '0')
  await field('Artwork angle').fill('90')
  await artworkX.fill('20')
  await snap('engrave')
  const cut = await placed('Engrave artwork')
  assert.deepEqual(
    cut.combines.map((c) => c.op),
    ['cut'],
  )
  assert.equal(cut.features[5].h, 0.8)
  assert.equal(cut.features[5].pathLink.path, cut.paths[0].id)
  assert.equal(cut.features.length, 6)
  assert.deepEqual(
    cut.features[5].outlines.map((o) => o.kind),
    ['hole'],
  )
  await snap('solid')
  await page.locator('header .export').click()
  const promise = page.waitForEvent('download', { timeout: 90000 })
  await page.locator('.dialog.export .format').filter({ hasText: 'STEP' }).first().click()
  const data = readFileSync(await (await promise).path(), 'utf8')
  assert.match(data, /MANIFOLD_SOLID_BREP/)
  await wait(550)
  await undo()
  await originalPlane()
  await onFace()
  await click('Raise')
  await click('Fit')
  assert.ok(Number(await field('SVG height').inputValue()) > 30)
  await page.getByTitle('Reset SVG size').click()
  await artworkY.fill('-20')
  await field('SVG thickness').fill('2')
  await field('SVG thickness').press('Tab')
  for (const [width, height] of [
    [320, 615],
    [390, 844],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await wait()
    const dialog = page.locator('.dialog.artwork')
    const dims = await dialog.evaluate((el) => {
      el.scrollTop = 0
      return [el.scrollWidth, el.clientWidth]
    })
    assert.ok(dims[0] <= dims[1] + 1, JSON.stringify(dims))
    await snap('phone-' + width)
  }
  const up = await placed('Raise artwork')
  assert.deepEqual(
    up.combines.map((c) => c.op),
    ['join'],
  )
  assert.ok(up.features[5].h === 2)
  await undo()
  await page.setViewportSize({ width: 1360, height: 840 })
  await pictureFace('Engrave')
  await pictureFace('Raise')
  console.log(
    engine,
    'PNG engraving and embossing verified on exported STL, including both openings and the center bore',
  )
  await originalPlane()
  await onFace()
  await artworkY.fill('20')
  const flat = await placed('Place sketch')
  assert.equal(flat.features.length, 5)
  assert.equal(flat.paths[0].support, 'boss')
  assert.equal(flat.paths[0].level, 33)
  assert.ok(!flat.paths[0].hidden)
  await snap('placed-path')
  await page.reload()
  await wait(750)
  assert.deepEqual((await state()).paths, flat.paths)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'face artwork, hole rejection, drag, dimensions, rotation, placement, engrave, raise, undo, STEP and phone layouts passed',
  )
} catch (error) {
  await snap('error')
  console.error(
    errors,
    (await page.locator('.dialog,.feedback').allInnerTexts()).map((t) => t.slice(0, 470)),
  )
  throw error
} finally {
  await browser.close()
}
