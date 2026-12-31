import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1360, height: 840 }, hasTouch: true })
const wait = (n = 490) => page.waitForTimeout(n)
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const field = (name) => page.getByLabel(name, { exact: true })
const snap = (name) => page.screenshot({ path: '../' + engine + '-guide-' + name + '.png' })
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const amount = async (name, val) => {
  await field(name).fill(String(val))
  await field(name).press('Enter')
  await wait(150)
}
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(9000)
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await wait()
  await page.mouse.click(670, 350)
  await page.locator('[data-selection=face]').waitFor()
  await click('Plane')
  await field('Construction plane').waitFor()
  assert.equal(await field('Starting plane').inputValue(), 'face')
  const moveDot = async (dy) => {
    const dot = page.locator('[data-guide=plane-grip] circle').first()
    // The guide overlay redraws when the canvas resizes for its sidebar.
    // Read the current circle atomically after the layout settles.
    await dot.waitFor({ state: 'visible' })
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))
    const b = await dot.evaluate((node) => node.getBoundingClientRect().toJSON())
    const x = b.x + b.width / 2,
      y = b.y + b.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + dy, { steps: 6 })
    await page.mouse.up()
    await wait()
  }
  await moveDot(-45)
  assert.ok(Number(await field('Plane offset').inputValue()) > 10)
  await amount('Plane offset', 12)
  await field('Plane name').fill('Bearing cap')
  await wait()
  await snap('offset')
  await click('Save & sketch')
  await wait()
  const saved = (await state()).planes[0]
  assert.equal(saved.name, 'Bearing cap')
  assert.equal(saved.plane, 'xy')
  assert.equal(saved.level, 45)
  assert.equal(await field('Draw on plane').inputValue(), 'guide.' + saved.id)
  await page.mouse.move(490, 322)
  await page.mouse.down()
  await page.mouse.move(639, 443, { steps: 5 })
  await page.mouse.up()
  await wait()
  const last = (await state()).features.at(-1)
  assert.equal(last.h, 0)
  assert.equal(last.z, 45)
  assert.equal(last.op, 'new')
  await amount('Height', 5)
  await wait()
  await click('Select')
  await click('Sketch on Bearing cap')
  await wait()
  await field('Draw on plane').selectOption('new-plane')
  await click('Angle')
  await wait()
  await moveDot(-20)
  assert.equal(Number(await field('Plane angle').inputValue()), 40)
  await amount('Plane angle', 35)
  await field('Plane name').fill('Diagonal')
  await wait()
  await snap('tilt')
  await click('Save plane')
  await wait()
  const tilted = (await state()).planes[1]
  assert.match(tilted.plane, /^@/)
  await page.reload()
  await wait(1000)
  await click('Sketch on Diagonal')
  await wait()
  await click('Circle')
  await wait()
  assert.equal(await field('Draw on plane').inputValue(), 'guide.' + tilted.id)
  await page.mouse.move(510, 403)
  await page.mouse.down()
  await page.mouse.move(574, 404, { steps: 5 })
  await page.mouse.up()
  await wait()
  const circle = (await state()).features.at(-1)
  assert.equal(circle.shape, 'circle')
  assert.equal(circle.plane, tilted.plane)
  assert.ok(Math.abs(circle.z - tilted.level) < 0.0001)
  await click('Remove Diagonal')
  await wait()
  assert.equal((await state()).planes.length, 1)
  assert.equal((await state()).features.at(-1).plane, tilted.plane)
  await click('Undo')
  await wait()
  assert.equal((await state()).planes.length, 2)
  await page.keyboard.press('n')
  await field('Construction plane').waitFor()
  await click('Midplane')
  await field('Starting plane').selectOption('xy')
  await field('Second plane').selectOption('guide.' + saved.id)
  await wait()
  await snap('midplane')
  await click('Save plane')
  await wait()
  assert.equal((await state()).planes.at(-1).level, 22.5)
  await page.setViewportSize({ width: 390, height: 844 })
  await page
    .locator('.toolbar .tool')
    .filter({ hasText: /^Plane$/ })
    .tap()
  await click('3 points')
  await wait()
  assert.equal(await button('Save & sketch').isEnabled(), false)
  for (const point of [
    [110, 110],
    [221, 160],
    [150, 232],
  ])
    await page.touchscreen.tap(...point)
  await wait()
  assert.equal(await button('Save & sketch').isEnabled(), true)
  await snap('phone')
  await click('Last point')
  assert.equal(await button('Save & sketch').isEnabled(), false)
  await click('Cancel plane')
  await wait()
  assert.equal((await state()).planes.length, 3)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'Face offset and extrusion, named tilt, sketch reuse after reload, delete/undo, midplane and phone 3-point pick passed.',
  )
} catch (e) {
  await snap('failed')
  console.log((await page.locator('body').innerText()).slice(-610), errors)
  throw e
} finally {
  await browser.close()
}
