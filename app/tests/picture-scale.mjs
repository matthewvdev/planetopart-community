// A real import from a padded raster. Verify the actual exports in a fresh browser.
import { chromium, firefox, webkit } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { unzipSync, strFromU8 } from 'fflate'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const phone = process.argv.includes('--phone')
const tiny = process.argv.includes('--tiny')
const touch = phone || tiny
const width = tiny ? 320 : phone ? 390 : 1360
const height = tiny ? 568 : phone ? 844 : 840
const url =
  process.argv.find((s) => s.startsWith('file:') || s.startsWith('http')) ||
  pathToFileURL('standalone/index.html').href
const dir = process.env.PTP_GUIDE_DIR
if (dir) await mkdir(dir, { recursive: true })
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, acceptDownloads: true })
const errors = [],
  network = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('request', (r) => {
  if (/^https?:/.test(r.url()) && url.startsWith('file:')) network.push(r.url())
})
page.setDefaultTimeout(18000)
const button = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.getByLabel(name, { exact: true })
const act = (loc) => (touch ? loc.tap() : loc.click())
const click = (name) => act(button(name))
const at = (x, y) => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
const snap = async (name) => {
  await page.waitForTimeout(180)
  if (dir) await page.screenshot({ path: dir + '/' + engine + '-' + width + '-' + name + '.png' })
  const metrics = await page
    .locator('.dialog.artwork,.dialog.spacing,.dialog.plate')
    .evaluateAll((els) => els.map((e) => [e.clientWidth, e.scrollWidth]))
  for (const [client, scroll] of metrics) assert.ok(scroll <= client + 1, 'Overflow ' + [client, scroll])
}
const state = () =>
  page.evaluate(
    () => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))))[0],
  )
const preview = page.getByRole('img', { name: 'Drawing preview' })
const snapPoints = page.locator('[data-snap=center]')
const near = (a, b, tol) => assert.ok(Math.abs(a - b) < tol, a + ' expected ' + b + ' +/- ' + tol)
const select = async (key, value) => {
  await field(key).selectOption(value)
  await page.waitForFunction(
    ([key, value]) => {
      const select = document.querySelector('select[aria-label="' + key + '"]')
      return select && !select.matches(':disabled') && select.value === value
    },
    [key, value],
  )
}
async function open(entry, file) {
  await click('Project menu')
  const next = page.waitForEvent('filechooser')
  await click(entry)
  const picker = await next
  if (entry === 'Trace picture') {
    assert.equal(picker.isMultiple(), false)
    assert.doesNotMatch(await picker.element().getAttribute('accept'), /\.step/)
  }
  await picker.setFiles(file)
}
async function download(label, ext, name = 'Mounting plate') {
  await click('Export')
  const pending = page.waitForEvent('download', { timeout: 90000 })
  await act(page.locator('.dialog.export .format').filter({ hasText: label }).first())
  const file = await pending
  assert.ok(file.suggestedFilename().toLowerCase().endsWith(ext))
  const bytes = await readFile(await file.path())
  if (dir) await writeFile(dir + '/' + name + '.' + ext, bytes)
  return bytes
}
const rayTest = (bytes, z, pitch = 50, radius = 3) => {
  assert.equal(bytes.length, 84 + bytes.readUInt32LE(80) * 50)
  const geometry = new STLLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const part = new Mesh(geometry, material)
  const hits = (x, y) =>
    new Raycaster(new Vector3(x, y, 100), new Vector3(0, 0, -1))
      .intersectObject(part, false)
      .map((hit) => Math.round(hit.point.z * 1000) / 1000 + 0)
  geometry.computeBoundingBox()
  const box = geometry.boundingBox.getSize(new Vector3())
  console.log('STL bounds', box.toArray())
  near(box.x, 75, 0.14)
  near(box.y, 30, 0.14)
  near(box.z, z, 0.001)
  for (const x of [-pitch / 2, pitch / 2]) {
    assert.deepEqual(hits(x + 0.15, 0.3), [], 'Hole should pass through')
    assert.deepEqual(hits(x + radius - 0.11, 0.1), [], 'Open to the intended size')
    assert.deepEqual(hits(x + radius + 0.11, 0.1), [z, 0], 'Material beside hole')
  }
  assert.deepEqual(hits(0.4, 0.17), [z, 0])
  geometry.dispose()
  material.dispose()
}
const measures = async () => {
  await click('Set scale')
  await page.locator('.pic-stage').waitFor()
  await page.waitForFunction(() => document.querySelector('.pic-frame canvas')?.width === 400)
  assert.equal(await snapPoints.count(), 2)
  assert.ok(await button('Apply scale').isDisabled())
  const centers = await snapPoints.evaluateAll((els) =>
    els
      .map((e) => {
        const r = e.getBoundingClientRect()
        return [r.x + r.width / 2, r.y + r.height / 2]
      })
      .sort((a, b) => a[0] - b[0]),
  )
  await at(centers[0][0] + 4, centers[0][1] + 2)
  assert.equal(await page.locator('[data-mark]').count(), 1)
  assert.ok(await field('Known distance').isDisabled())
  await at(centers[1][0] - 4, centers[1][1] + 2)
  assert.equal(await page.locator('[data-mark]').count(), 2)
  const dist = field('Known distance')
  await dist.fill('-1')
  assert.ok(await button('Apply scale').isDisabled())
  await dist.fill('2 in')
  await page
    .locator('.pic-known strong')
    .filter({ hasText: /76\.[12]/ })
    .waitFor()
  await dist.fill('50')
  await button('Apply scale').waitFor()
  assert.ok(await button('Apply scale').isEnabled())
  await snap('ruler')
  await click('Apply scale')
  near(+(await field('Picture width').inputValue()), 75, 0.1)
  near(+(await field('Picture height').inputValue()), 30, 0.1)
}
try {
  await page.goto(url + '#editor')
  await page.locator('.arrow').waitFor({ timeout: 60000 })
  const initial = await state()
  const source = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 400
    canvas.height = 210
    const g = canvas.getContext('2d')
    g.fillStyle = 'white'
    g.fillRect(0, 0, 400, 210)
    g.fillStyle = '#2361cc'
    g.beginPath()
    g.roundRect(40, 45, 300, 120, 24)
    for (const x of [90, 290]) {
      g.moveTo(x + 12, 105)
      g.arc(x, 105, 12, 0, 2 * Math.PI)
    }
    g.fill('evenodd')
    return canvas.toDataURL('image/png').split(',')[1]
  })
  const buffer = Buffer.from(source, 'base64')
  const picture = { name: 'Mounting plate.png', mimeType: 'image/png', buffer }
  if (dir) await writeFile(dir + '/Mounting plate.png', buffer)
  await open('Trace picture', picture)
  await preview.waitFor()
  await measures()
  await click('Set scale')
  await page.waitForFunction(() => document.querySelector('.pic-frame canvas')?.width === 400)
  await click('Overlay')
  assert.equal(await button('Overlay').getAttribute('aria-pressed'), 'false')
  await click('Snap')
  assert.equal(await snapPoints.count(), 0)
  await click('Start over')
  assert.ok(await button('Apply scale').isDisabled())
  await click('Back')
  near(+(await field('Picture width').inputValue()), 75, 0.1)
  await click('Cancel')
  assert.deepEqual(await state(), initial)
  await open('Open file', picture)
  await preview.waitFor()
  await measures()
  await select('Picture background', 'keep')
  near(+(await field('Picture width').inputValue()), 100, 0.1)
  await select('Picture background', 'drop')
  near(+(await field('Picture width').inputValue()), 75, 0.1)
  await select('Trace detail', '1')
  await click('Extrude fills')
  await field('Picture thickness').fill('4')
  await snap('extrude')
  await click('Import solids')
  await preview.waitFor({ state: 'hidden' })
  await page.waitForTimeout(740)
  const doc = await state()
  assert.deepEqual(
    doc.features.map((f) => f.op),
    ['new', 'cut', 'cut'],
  )
  assert.equal(doc.paths.length, 1)
  const holes = doc.paths[0].curves.filter((c) => c.kind === 'circle')
  assert.equal(holes.length, 2)
  near(Math.abs(holes[0].c[0] - holes[1].c[0]), 50, 0.001)
  await snap('plate')
  await page.reload()
  await page.locator('header .export').waitFor()
  await page.waitForTimeout(850)
  assert.deepEqual((await state()).features, doc.features)
  const saved = await download('PlaneToPart project', 'planetopart')
  assert.ok(saved.length < 50000)
  assert.doesNotMatch(saved.toString(), /data:image|anchors|\.png/i)
  const stl = await download('STL', 'stl')
  rayTest(stl, 4)
  if (!touch) {
    const mf = await download('3MF', '3mf')
    const model = strFromU8(unzipSync(mf)['3D/3dmodel.model'])
    assert.equal((model.match(/<object /g) || []).length, 1)
    const step = await download('STEP', 'step')
    assert.match(step.toString(), /MANIFOLD_SOLID_BREP/)
    await open('Open file', { name: 'Saved.planetopart', mimeType: 'application/json', buffer: saved })
    await page.waitForTimeout(850)
    assert.deepEqual(
      (await state()).features.map((f) => f.op),
      ['new', 'cut', 'cut'],
    )
    rayTest(await download('STL', 'stl'), 4)
  }
  const before = await state()
  if (touch) {
    if (tiny) {
      await click('Project menu')
      await click('Find tools and items')
    } else await click('Find tools')
    await field('Search tools and items').fill('hole spacing')
    await act(page.locator('.command-row').filter({ hasText: 'Hole spacing' }).first())
  } else await click('Hole spacing')
  const spacing = field('Center spacing')
  await spacing.fill('3')
  assert.match(await page.getByRole('alert').innerText(), /overlap/)
  await spacing.fill('60')
  await click('Hole A')
  assert.match(await page.getByRole('alert').innerText(), /outside edge/)
  assert.ok(await button('Apply spacing').isDisabled())
  await click('Midpoint')
  await spacing.fill('50 + 5')
  await field('Both diameters').fill('1/4 in')
  assert.ok(await button('Apply spacing').isEnabled())
  await snap('spacing')
  assert.deepEqual((await state()).features, before.features)
  await click('Apply spacing')
  await spacing.waitFor({ state: 'hidden' })
  await page.waitForTimeout(400)
  const spaced = await state()
  const fixed = spaced.features[0]
  assert.equal(fixed.h, 4)
  assert.equal(fixed.w, before.features[0].w)
  assert.equal(fixed.pathLink.holes.length, 2)
  assert.ok(!fixed.pathLink.stale)
  for (const hole of spaced.features.slice(1)) {
    near(Math.abs(hole.x), 27.5, 0.02)
    assert.equal(hole.w, 6.35)
    assert.equal(hole.through, true)
  }
  await click('Undo')
  await page.waitForTimeout(385)
  assert.deepEqual((await state()).features, before.features)
  await click('Redo')
  await page.waitForTimeout(385)
  assert.deepEqual((await state()).features, spaced.features)
  await page.reload()
  await page.locator('header .export').waitFor()
  await page.waitForTimeout(780)
  assert.deepEqual((await state()).features, spaced.features)
  await snap('finished')
  const name = 'Mounting plate 55 mm'
  await download('PlaneToPart project', 'planetopart', name)
  rayTest(await download('STL', 'stl', name), 4, 55, 3.175)
  if (!touch) {
    await download('3MF', '3mf', name)
    await download('STEP', 'step', name)
  }
  console.log('PASS 55 mm spacing, 1/4 inch bores, undo, redo, reload and STL')
  const active = () =>
    page.evaluate(() =>
      localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('.designs.v1.active'))),
    )
  await open('Open file', { name: 'Original plate.stl', mimeType: 'model/stl', buffer: stl })
  await page.waitForFunction(() => document.title.startsWith('Original plate'))
  const originalId = await active()
  assert.ok(originalId && originalId !== spaced.id)
  const recover = async () => {
    if (touch) {
      await click('Project menu')
      await click('Find tools and items')
      const command = tiny ? 'Hole spacing' : 'Edit STL plate'
      await field('Search tools and items').fill(command)
      await act(page.locator('.command-row').filter({ hasText: command }).first())
    } else await click('Edit STL plate')
    await page.getByRole('img', { name: 'Editable plate preview' }).waitFor()
  }
  await recover()
  await snap('recover')
  await click('Cancel')
  assert.equal(await active(), originalId)
  await recover()
  await click('Create editable copy')
  await spacing.waitFor()
  near(Number(await spacing.inputValue()), 50, 0.01)
  const copy = await state()
  assert.notEqual(copy.id, originalId)
  assert.match(copy.name, /Editable/)
  assert.ok(!copy.features.some((x) => x.mesh))
  assert.ok(copy.paths[0].sketch)
  await spacing.fill('55')
  await field('Both diameters').fill('1/4 in')
  await click('Apply spacing')
  await spacing.waitFor({ state: 'hidden' })
  await page.waitForTimeout(475)
  rayTest(await download('STL', 'stl', 'Recovered 55 mm'), 4, 55, 3.175)
  await click('Undo')
  await page.waitForTimeout(450)
  assert.deepEqual((await state()).features, copy.features)
  await page.reload()
  await page.locator('header .export').waitFor()
  await page.waitForTimeout(720)
  await click('Project menu')
  await click('My designs')
  await act(
    page.locator('.library-entry .format').filter({ has: page.getByText('Original plate', { exact: true }) }),
  )
  await page.waitForFunction(() => document.title.startsWith('Original plate'))
  assert.equal(await active(), originalId)
  rayTest(await download('STL', 'stl', 'Original reopened'), 4)
  console.log('PASS STL recovery, cancel, separate editable design, new spacing, undo, reload and original STL')
  assert.deepEqual(errors, [])
  assert.deepEqual(network, [])
  console.log(
    'PASS',
    engine,
    width,
    'scale, retrace, cancel, 50 mm centers, two through holes, backup and print export',
  )
} catch (e) {
  console.error(
    errors,
    network,
    (await page.locator('.dialog').allInnerTexts()).map((t) => t.slice(0, 600)),
  )
  if (dir) await page.screenshot({ path: dir + '/debug.png' })
  throw e
} finally {
  await browser.close()
}
