import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({
  viewport: { width: 1360, height: 880 },
  hasTouch: true,
  acceptDownloads: true,
})
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const field = (name) => page.getByLabel(name, { exact: true })
const wait = () => page.waitForTimeout(500)
const edit = async (name, value) => {
  await field(name).fill(String(value))
  await field(name).press('Enter')
}
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(9700)
async function download(ext) {
  await click('Export')
  const pending = page.waitForEvent('download')
  await page.locator('.format').filter({ hasText: ext }).first().click()
  return readFileSync(await (await pending).path())
}
const tap = (x, y) => page.touchscreen.tap(x, y)
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const path = async () => (await state()).paths[0]
const newPath = async () => {
  await click('New design')
  await click('Path')
  await wait()
}
const drag = async (a, b) => {
  await page.mouse.move(...a)
  await page.mouse.down()
  await page.mouse.move(...b, { steps: 7 })
  await page.mouse.up()
  await wait()
}
const geometry = () =>
  page
    .locator('[data-guide=wire]')
    .last()
    .locator('polyline')
    .evaluateAll((els) =>
      els.map((e) =>
        e
          .getAttribute('points')
          .split(' ')
          .map((p) => p.split(',').map(Number)),
      ),
    )
const middle = ([a, b]) => [0.5 * (a[0] + b[0]), 0.5 * (a[1] + b[1])]
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await newPath()
  await click('Rectangle')
  await drag([350, 323], [730, 564])
  assert.equal((await path()).curves.length, 4)
  await click('Circle')
  await tap(541, 443)
  await tap(589, 443)
  assert.equal((await path()).curves.length, 5)
  await click('Select')
  await tap(442, 324)
  assert.equal(await page.locator('[data-area=closed]').count(), 2)
  await page.keyboard.type('90')
  await page.keyboard.press('Enter')
  await wait()
  assert.equal((await path()).sketch.constraints.find((r) => r.type === 'length').value, 90)
  await click('Areas')
  await wait()
  await tap(463, 444)
  await page.keyboard.press('e')
  await wait()
  const initial = await state()
  assert.equal(initial.features.length, 2)
  const root = initial.features[0]
  assert.equal(root.w, 90)
  assert.equal(root.pathLink.path, initial.paths[0].id)
  assert.equal(root.pathLink.holes[0], initial.features[1].id)
  await page.screenshot({ path: '../linked.png' })
  await click('Edit linked path')
  await wait()
  const positions = await geometry()
  const top = initial.paths[0].curves.findIndex(
    (c) => c.id === initial.paths[0].sketch.constraints.find((r) => r.type === 'length').line,
  )
  await tap(...middle(positions[top]))
  assert.equal(await field('Curve size').inputValue(), '90')
  await edit('Curve size', 105)
  await wait()
  assert.equal((await state()).features[0].w, 105)
  await click('Undo path edit')
  assert.equal((await state()).features[0].w, 90)
  await click('Redo path edit')
  await click('Done')
  await page.reload()
  await click('Edit linked path')
  await wait()
  await tap(...middle((await geometry())[0]))
  await click('Delete curve')
  assert.ok((await state()).features[0].pathLink.stale)
  assert.equal((await state()).features[0].w, 105)
  await click('Undo path edit')
  await click('Done')
  await click('Unlink profile')
  assert.ok(!(await state()).features[0].pathLink)
  await newPath()
  await click('Rectangle')
  await drag([350, 323], [730, 564])
  await click('Line')
  await tap(542, 220)
  await tap(542, 660)
  await click('End')
  await click('Trim')
  await tap(542, 263)
  assert.ok((await path()).curves.at(-1).a[1] <= 25.001)
  await click('Undo path edit')
  await click('Select')
  const p = (await geometry())[0][0]
  await drag(p, [p[0] - 45, p[1] - 50])
  const changed = (await path()).curves[0]
  assert.ok(changed.a[0] < -40)
  await tap(...(await geometry())[0][0])
  await click('Round corner')
  assert.ok((await path()).curves.some((c) => c.kind === 'arc'))
  await click('Done')
  await newPath()
  await page.getByText('Enter a point', { exact: true }).click()
  await edit('Point X', -30)
  await edit('Point Y', -15)
  await click('Start here')
  await click('Length & angle')
  await edit('New segment length', 45)
  await edit('New segment angle', 90)
  await click('Add point')
  const precise = (await path()).curves[0]
  assert.deepEqual(precise.a, [-30, -15])
  assert.deepEqual(precise.b, [-30, 30])
  await click('End')
  await click('3-point arc')
  await tap(355, 435)
  await tap(490, 289)
  await tap(650, 435)
  assert.equal((await path()).curves[1].kind, 'arc')
  await click('End')
  await click('Done')
  assert.deepEqual(errors, [])
  console.log(
    'Closed path, extrusion with linked opening, dimension rebuild and last valid shape, trim, vertex drag, rounding, precise inputs and three-point arc passed',
  )
} catch (e) {
  console.log(errors, (await page.locator('body').innerText()).slice(-580))
  await page.screenshot({ path: '../path-edit-error.png' })
  throw e
} finally {
  await browser.close()
}
