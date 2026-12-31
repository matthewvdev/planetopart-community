import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const context = await browser.newContext({
  viewport: { width: 1280, height: 840 },
  hasTouch: true,
  acceptDownloads: true,
})
const page = await context.newPage()
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const wait = (n = 350) => page.waitForTimeout(n)
const sketch = async () => (await state()).paths[0].sketch
const curves = async (kind) => Object.values((await sketch()).curves).filter((c) => c.kind === kind)
const shot = (name) => page.screenshot({ path: '../spline-' + name + '.png' })
/** A place on the first curve, away from its points. */
const along = (share) =>
  page.evaluate((share) => {
    const [line] = document.querySelectorAll('g[data-guide=wire] polyline'),
      { points } = line,
      p = points[Math.floor(points.length * share)],
      m = line.getScreenCTM()
    return [p.x * m.a + m.e, p.y * m.d + m.f]
  }, share)
const taps = async (points) => {
  for (const [x, y] of points) await page.mouse.click(x, y)
  await wait()
}
const drag = async (a, b) => {
  await page.mouse.move(...a)
  await page.mouse.down()
  await page.mouse.move(...b, { steps: 8 })
  await page.mouse.up()
  await wait()
}
/** Where the points of the splines are on the screen, in the order they were drawn. */
const pins = async () => {
  const dots = page.locator('g[data-guide=wire] circle')
  await dots.nth(2).waitFor({ state: 'visible' })
  // Capture every handle in the same frame, before the next overlay rebuild.
  return dots.evaluateAll((nodes) =>
    nodes.map((node) => {
      const r = node.getBoundingClientRect()
      return [r.x + r.width / 2, r.y + r.height / 2]
    }),
  )
}
const near = (a, b, tol, why = '') => assert.ok(Math.abs(a - b) <= tol, why + ' ' + a + ' should be ' + b)
const file = async (format) => {
  await page.locator('header .export').click()
  const download = page.waitForEvent('download', { timeout: 60000 })
  await page.locator('.format').filter({ hasText: format }).first().click()
  const data = readFileSync(await (await download).path())
  await wait()
  return data
}
page.setDefaultTimeout(6500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await click('Path')
  await wait()

  // Tap by tap, take one back, close with a line, and pull the area.
  await click('Spline')
  await taps([
    [260, 520],
    [360, 380],
    [480, 480],
    [600, 330],
    [640, 300],
  ])
  await page.keyboard.press('Control+z')
  await taps([
    [700, 520],
    [700, 520],
  ])
  assert.equal((await curves('spline')).length, 1)
  assert.equal((await curves('spline'))[0].via.length, 5)
  await click('Line')
  await taps([
    [700, 520],
    [260, 520],
  ])
  await page.keyboard.press('Escape')
  await wait()
  assert.equal(await page.locator('[data-area=closed]').count(), 1)
  await shot('outline')
  await click('Areas')
  await wait()
  await page.mouse.click(420, 500)
  await wait()
  await shot('area')
  const apply = page.getByRole('button', { name: /^(Apply|Extrude|Create|Make)/ })
  await apply.last().click()
  await wait(700)
  let doc = await state()
  assert.equal(doc.features.length, 1)
  const [part] = doc.features
  assert.equal(Object.keys(part.splines).length, 1)
  await shot('solid')
  const step = (await file('STEP')).toString()
  assert.equal((step.match(/B_SPLINE_CURVE_WITH_KNOTS/g) ?? []).length > 0, true)
  assert.doesNotMatch(step, /CIRCLE\(/, 'a spline, not arcs')

  // The solid follows when a point of the spline is dragged.
  await click('Edit linked path')
  await wait()
  await click('Select')
  const before = await sketch(),
    [, , low] = await pins()
  await drag(low, [low[0], low[1] - 60])
  const moved = (await curves('spline'))[0],
    s = await sketch()
  assert.ok(s.points[moved.via[2]][1] > before.points[moved.via[2]][1] + 5, 'the point went up')
  assert.notDeepEqual((await state()).features[0].points, part.points)
  await page.keyboard.press('Escape')
  await wait()
  await page.mouse.click(...(await along(0.12)))
  await wait()
  await shot('selected')
  await click('Add point')
  assert.equal((await curves('spline'))[0].via.length, 6)
  await page.keyboard.press('Delete')
  await wait()
  assert.equal((await curves('spline'))[0].via.length, 5)
  await click('Done')
  await wait()

  // An ellipse with typed sizes, cut by a line.
  await click('New design')
  await click('Path')
  await wait()
  await click('Ellipse')
  await page.mouse.click(480, 420)
  await page.mouse.move(600, 422, { steps: 4 })
  await page.keyboard.type('60x40')
  await page.keyboard.press('Enter')
  await wait()
  let [oval] = await curves('ellipse')
  near(oval.r, 20, 1e-6)
  await click('Select')
  await page.mouse.click(...(await along(0.3)))
  await wait()
  await shot('ellipse')
  await field('Ellipse width').fill('30')
  await field('Ellipse width').press('Enter')
  await wait()
  ;[oval] = await curves('ellipse')
  near(oval.r, 15, 1e-6)
  await page.keyboard.press('Escape')
  await click('Line')
  await taps([
    [300, 420],
    [660, 420],
  ])
  await page.keyboard.press('Escape')
  await click('Trim')
  const under = await along(0.75)
  await page.mouse.move(...under)
  await wait()
  await shot('trim')
  await page.mouse.click(...under)
  await wait()
  ;[oval] = await curves('ellipse')
  assert.ok(oval?.from && oval.to, 'half an ellipse')
  await shot('half')

  // A tube along a spline.
  await click('Done')
  await click('New design')
  await click('Path')
  await wait()
  await click('Spline')
  await taps([
    [260, 520],
    [380, 360],
    [520, 500],
    [680, 380],
  ])
  await click('Sweep')
  await wait(1500)
  await shot('sweep')
  assert.deepEqual(errors, [])
  console.log(
    'splines and ellipses: drawing, closing, pulling, editing, typed sizes, trimming, STEP and sweep passed',
  )
} catch (e) {
  await shot('error')
  console.log((await page.locator('body').innerText()).slice(-700), errors)
  throw e
} finally {
  await browser.close()
}
