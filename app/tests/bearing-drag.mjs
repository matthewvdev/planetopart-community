// Exercise the actual top face drag, then inspect every bore in the binary STL.
// No access to in-memory model or renderer state is needed to check the solid.
import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
assert.ok(['chrome', 'webkit', 'firefox'].includes(engine))
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const page = await browser.newPage({
  viewport: { width: 1360, height: 840 },
  acceptDownloads: true,
  hasTouch: true,
})
const url = process.argv[3] || pathToFileURL('standalone/index.html').href
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.setDefaultTimeout(40000)
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
async function drag(x, y, dy) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + dy, { steps: 10 })
  await page.mouse.up()
  await page.waitForTimeout(540)
}
async function solid(height, collar) {
  await page.locator('header .export').click()
  const next = page.waitForEvent('download', { timeout: 90000 })
  await page.locator('.dialog.export .format').filter({ hasText: 'STL' }).first().click()
  const bytes = await readFile(await (await next).path())
  assert.equal(bytes.readUInt32LE(80) * 50 + 84, bytes.length)
  const geometry = new STLLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const part = new Mesh(geometry, material)
  const intersections = (x, y) =>
    new Raycaster(new Vector3(x, y, height + collar + 10), new Vector3(0, 0, -1))
      .intersectObject(part, false)
      // Normalize signed zero after rounding submicron floating-point noise.
      .map((hit) => Math.round(hit.point.z * 1000) / 1000 + 0)
  try {
    // A sample beside each hole also checks that the ray isn't simply missing the part.
    assert.deepEqual(intersections(19.11, 1.31), [height + collar, 0])
    assert.deepEqual(intersections(0.21, 0.32), [])
    for (const x of [-44, 44])
      for (const y of [-26, 26]) {
        assert.deepEqual(intersections(x + 0.35, y + 0.21), [], 'Blocked mounting hole at ' + [x, y])
        assert.deepEqual(intersections(x + 6.03, y + 0.31), [height - 5, 0])
        assert.deepEqual(intersections(x + 9.32, y + 0.11), [height, 0])
      }
  } finally {
    geometry.dispose()
    material.dispose()
  }
  await page.locator('.dialog.export').waitFor({ state: 'detached' })
}
try {
  await page.goto(url + '#editor')
  await page.locator('.arrow').waitFor()
  await page.waitForTimeout(560)
  const original = await state()
  assert.equal(original.features[0].h, 15)
  await page.mouse.click(390, 400)
  const selected = page.locator('[data-selection=face]')
  await selected.waitFor()
  assert.match(await selected.textContent(), /Top of Base plate/)
  await drag(390, 400, -193)
  const raised = await state()
  const [plate, collar, bore, holes, seats] = raised.features
  assert.ok(plate.h > 43, 'The drag must pass both former limits. Got ' + plate.h)
  assert.equal(collar.z, plate.h)
  assert.equal(bore.through, true)
  assert.equal(holes.through, true)
  assert.equal(seats.z, plate.h - 5)
  assert.equal(seats.h, 5)
  await page.keyboard.press('Escape')
  await page.keyboard.press('f')
  await page.mouse.move(1200, 95)
  await page.waitForTimeout(650)
  await page.screenshot({ path: '../' + engine + '-dragged-bearing.png' })
  await solid(plate.h, collar.h)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await page.waitForFunction(
    () => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0].features[0].h === 15,
  )
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await page.waitForFunction(
    (h) => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0].features[0].h === h,
    plate.h,
  )
  await page.reload()
  await page.locator('canvas').first().waitFor()
  await solid(plate.h, collar.h)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'dragged plate from 15 to',
    plate.h,
    'mm. All 5 holes and 4 seats verified in STL after drag and again after undo, redo and reload.',
  )
} catch (e) {
  console.log(
    'Selection',
    await page.locator('[data-selection]').allTextContents(),
    (await state())?.features.map((f) => [f.name, f.h]),
  )
  await page.screenshot({ path: '../' + engine + '-drag-bearing-error.png' })
  throw e
} finally {
  await browser.close()
}
