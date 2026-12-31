// An intermittent capture loss on release used to turn a 433 mm preview
// back into a 324 mm plate. Exercise the real demo, handles and saved state.
import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'

const engine = process.argv[2] || 'chrome'
const url = process.argv[3] || pathToFileURL('standalone/index.html').href
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await { webkit, firefox }[engine].launch()
const page = await browser.newPage({
  viewport: { width: 941, height: 966 },
  hasTouch: true,
  acceptDownloads: true,
})
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.setDefaultTimeout(30000)
const wait = (ms = 320) => page.waitForTimeout(ms)
const button = (name) => page.getByRole('button', { name, exact: true })
const input = page.getByLabel('Handle dimension', { exact: true })
const alert = page.locator('.feedback[role="alert"]')
async function current() {
  return await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))
    return JSON.parse(localStorage.getItem(key))[0].features
  })
}
async function height(name, n) {
  await button(name).click()
  const field = page.getByLabel('Height', { exact: true })
  await field.fill(String(n))
  await field.press('Enter')
  await wait()
}
async function start(steps = 12, by = 123) {
  // React updates the selection name before the renderer positions the grip.
  await page.waitForFunction(() => {
    const svg = document.querySelector('.arrow svg')
    const m = svg?.getScreenCTM()
    if (!m || m.d >= 0) return false
    const p = new DOMPoint(22, 68).matrixTransform(m)
    return !!document.elementFromPoint(p.x, p.y)?.closest('.arrow')
  })
  await page.evaluate(() => {
    window.addEventListener(
      'pointerdown',
      (e) => {
        window.testPointer = e.pointerId
      },
      { capture: true, once: true },
    )
  })
  const [x, y] = await page.locator('.arrow svg').evaluate((el) => {
    const p = new DOMPoint(22, 68).matrixTransform(el.getScreenCTM())
    return [p.x, p.y]
  })
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 3, y + by, { steps })
  await wait(110)
  return { x, y, value: Number(await input.inputValue()) }
}
async function loseCapture() {
  await page.evaluate(() => {
    const c = document.querySelector('canvas')
    if (!c.hasPointerCapture(window.testPointer)) throw Error('Drag did not capture the pointer')
    c.releasePointerCapture(window.testPointer)
  })
}
async function checkSolid(h) {
  const [plate, collar, bore, holes, seats] = await current()
  assert.equal(plate.h, h)
  assert.equal(plate.z, 324 - h)
  assert.equal(collar.z, 324)
  assert.equal(bore.through, true)
  assert.equal(holes.through, true)
  assert.equal(seats.z, 319)
  assert.equal(seats.h, 5)
  await page.locator('header .export').click()
  const d = page.waitForEvent('download', { timeout: 90000 })
  await page.locator('.dialog.export .format').filter({ hasText: 'STL' }).first().click()
  const bytes = await readFile(await (await d).path())
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const geometry = new STLLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))
  const solid = new Mesh(geometry, material)
  const hits = (x, y) =>
    new Raycaster(new Vector3(x, y, 500), new Vector3(0, 0, -1))
      .intersectObject(solid, false)
      .map((v) => Math.round(v.point.z * 1000) / 1000 + 0)
  try {
    assert.deepEqual(hits(19.11, 1.31), [416, 324 - h])
    assert.deepEqual(hits(0.21, 0.32), [])
    for (const x of [-44, 44])
      for (const y of [-26, 26]) {
        assert.deepEqual(hits(x + 0.35, y + 0.21), [])
        assert.deepEqual(hits(x + 6.03, y + 0.31), [319, 324 - h])
        assert.deepEqual(hits(x + 9.32, y + 0.11), [324, 324 - h])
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
  await wait(600)
  await height('Raised collar', 92)
  await height('Base plate', 324)
  await page.keyboard.press('Escape')
  await page.mouse.move(103, 609)
  await page.mouse.down()
  await page.mouse.move(164, 424, { steps: 12 })
  await page.mouse.up()
  await page.keyboard.press('f')
  await wait(650)
  await page.mouse.click(333, 730)
  await page.locator('[data-selection="face"]').filter({ hasText: 'Underside of Base plate' }).waitFor()
  // A genuine cancel must restore the size, explain the interruption, and leave Undo alone.
  const first = await start()
  assert.ok(first.value > 400)
  await page.evaluate(() => {
    document.querySelector('canvas').dispatchEvent(
      new PointerEvent('pointercancel', {
        pointerId: window.testPointer,
        pointerType: 'mouse',
        bubbles: true,
      }),
    )
  })
  await page.mouse.up()
  await alert.waitFor()
  assert.match(await alert.innerText(), /interrupted.*324 mm/i)
  assert.equal(await alert.evaluate((el) => getComputedStyle(el).color), 'rgb(255, 255, 255)')
  assert.equal((await current())[0].h, 324)
  assert.equal(await input.inputValue(), '324')
  if (process.env.PTP_TEST_SHOTS)
    await page.screenshot({ path: process.env.PTP_TEST_SHOTS + '/' + engine + '-interrupted.png' })
  await button('Dismiss message').click()
  await alert.waitFor({ state: 'detached' })
  // Escape cancels intentionally, without reapplying the change when the pointer moves again.
  const esc = await start(6, 70)
  await page.keyboard.press('Escape')
  await page.mouse.move(esc.x, esc.y + 93)
  await page.mouse.up()
  await wait()
  assert.equal((await current())[0].h, 324)
  assert.equal(await input.inputValue(), '324')
  assert.equal(await alert.count(), 0)
  // Let go over the moving arrow just as the canvas loses capture.
  const { value } = await start()
  assert.ok(value >= 430 && value <= 436, 'previewed ' + value)
  await loseCapture()
  await page.mouse.up()
  await wait()
  assert.equal((await current())[0].h, value)
  assert.equal(await input.inputValue(), String(value))
  assert.equal(await alert.count(), 0)
  if (process.env.PTP_TEST_SHOTS)
    await page.screenshot({ path: process.env.PTP_TEST_SHOTS + '/' + engine + '-retained.png' })
  await button('Undo').click()
  await wait()
  assert.equal((await current())[0].h, 324)
  await button('Redo').click()
  await wait()
  assert.equal((await current())[0].h, value)
  await checkSolid(value)
  await page.reload()
  await page.locator('canvas').first().waitFor()
  await wait(620)
  await checkSolid(value)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'Underside pull 324 to ' +
      value +
      ' mm survived release, undo, redo and reload. STL, cancellation notice and Escape passed.',
  )
} catch (e) {
  console.log(
    'State',
    await input.inputValue({ timeout: 900 }).catch(() => '?'),
    await page
      .locator('.feedback')
      .first()
      .textContent({ timeout: 900 })
      .catch(() => '?'),
  )
  if (process.env.PTP_TEST_SHOTS)
    await page.screenshot({ path: process.env.PTP_TEST_SHOTS + '/' + engine + '-failed.png' })
  throw e
} finally {
  await browser.close()
}
