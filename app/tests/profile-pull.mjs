import { chromium, firefox, webkit } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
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
page.setDefaultTimeout(15000)
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const button = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.getByLabel(name, { exact: true })
const click = (name) => button(name).click()
const tap = (x, y) => page.touchscreen.tap(x, y)
const wait = (ms = 420) => page.waitForTimeout(ms)
const snap = async (name) => {
  await wait(530)
  await page.screenshot({ path: '../' + engine + '-profile-' + name + '.png' })
}
const type = async (n) => {
  await page.keyboard.type(String(n))
  await page.keyboard.press('Enter')
  await wait()
}
const check = async (n) =>
  page.waitForFunction(
    (n) => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0].features.length === n,
    n,
  )
const profile = page.locator('[data-profile-pull=ready]')
const shade = page.locator('[data-area=closed]')
const drag = async (dy) => {
  const r = await page.locator('#gizmo .arrow').boundingBox()
  assert.ok(r)
  const x = r.x + r.width / 2,
    y = r.y + r.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + dy, { steps: 7 })
  await wait()
  await page.mouse.up()
  await wait(600)
}
const exportSolid = async () => {
  await page.locator('header .export').click()
  const pending = page.waitForEvent('download', { timeout: 90000 })
  await page.locator('.dialog.export .format').filter({ hasText: 'STEP' }).first().click()
  assert.match(await readFile(await (await pending).path(), 'utf8'), /MANIFOLD_SOLID_BREP/)
  await page.locator('.dialog.export').waitFor({ state: 'detached' })
}
try {
  await page.goto((process.argv[3] || pathToFileURL('standalone/index.html').href) + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await wait()
  await tap(330, 270)
  await tap(780, 600)
  await wait()
  await type(28)
  await click('Chamfer')
  await type(2)
  await click('Select')
  await wait()
  const base = (await state()).features[0]
  assert.equal(base.h, 28)
  assert.equal(base.size, 2)
  await page.mouse.click(540, 300)
  await click('Path on face')
  await wait(650)
  await snap('plane')
  await tap(400, 517)
  await tap(660, 517)
  await tap(530, 334)
  await click('Close')
  await wait(350)
  await snap('closed')
  assert.equal(await shade.count(), 1)
  const path = (await state()).paths[0]
  assert.equal(path.curves.length, 3)
  assert.equal(path.on.of, base.id)
  assert.equal(path.on.key, 'top')
  await tap(530, 449)
  await profile.waitFor()
  await snap('selected')
  assert.equal((await state()).features.length, 1)
  assert.equal(await field('Region operation').inputValue(), 'join')
  await drag(-57)
  await check(2)
  const [root, added] = (await state()).features
  assert.equal(root.h, 28)
  assert.equal(added.support, root.id)
  assert.equal(added.op, 'join')
  assert.ok(added.h > 0)
  assert.equal(added.z, 28)
  assert.equal(added.pathLink.path, path.id)
  assert.equal(added.points.length, 3)
  await snap('raised')
  await exportSolid()
  await click('Undo')
  await check(1)
  await wait()
  assert.equal((await state()).paths[0].hidden, false)
  await click('Redo')
  await check(2)
  await click('Undo')
  await check(1)
  await page.locator('.path-item .entry').first().click()
  await wait(400)
  await click('Done')
  await wait(500)
  await snap('done')
  assert.equal(await shade.count(), 1)
  const center = await shade.boundingBox()
  await page.mouse.click(center.x + center.width / 2, center.y + center.height * 0.68)
  await profile.waitFor()
  await wait(450)
  await type(-7)
  await check(2)
  const cut = (await state()).features[1]
  assert.equal(cut.op, 'cut')
  assert.equal(cut.h, 7)
  assert.equal(cut.z, 21)
  assert.equal(cut.pathLink.path, path.id)
  await snap('pocket')
  await page.reload()
  await check(2)
  assert.equal((await state()).features[1].h, 7)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    '28 mm base with 2 mm chamfer, triangle closed on face, raised by drag, linked STEP export, undo and redo, Done, tap inside, type a 7 mm recess and reload passed',
  )
} catch (e) {
  await snap('error')
  console.log('Errors', errors.slice(0, 3), (await page.locator('body').innerText()).slice(-560))
  throw e
} finally {
  await browser.close()
}
