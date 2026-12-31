import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
assert.ok(['chrome', 'webkit', 'firefox'].includes(engine))
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const page = await browser.newPage({
  viewport: { width: 1280, height: 840 },
  hasTouch: true,
  acceptDownloads: true,
})
const wait = (n = 400) => page.waitForTimeout(n)
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const tap = (x, y) => page.touchscreen.tap(x, y)
const snap = (tag) => page.screenshot({ path: '../' + engine + '-revisit-' + tag + '.png' })
const m = page.mouse
const box = page.locator('.edge-tools')
const ready = async () => page.locator('.edge-tools[data-ready="true"]').waitFor()
const applied = async () =>
  page.locator('.edge-tools[data-applied=true][data-pending=false][data-preview=false]').waitFor()
const selected = async (n) => {
  await ready()
  assert.equal((await page.locator('.picked-edges').textContent()).split(' ')[0], String(n))
}
const errors = []
const workers = []
page.setDefaultTimeout(80000)
page.on('pageerror', (e) => errors.push(e.message))
page.on('worker', (w) => workers.push(w))
const entry = async (label, n) => {
  await field(label).fill(String(n))
  await field(label).press('Enter')
  await wait()
}
const download = async (format) => {
  await click('Export')
  const request = page.waitForEvent('download')
  await page.locator('.format').filter({ hasText: format }).first().click()
  return readFileSync(await (await request).path())
}
const project = async () => JSON.parse(await download('PlaneToPart project'))
const current = () =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const db = indexedDB.open('planetopart.archive')
        db.onerror = () => reject(db.error)
        db.onsuccess = () => {
          const read = db.result
            .transaction('projects', 'readonly')
            .objectStore('projects')
            .get(localStorage.getItem('planetopart.designs.v1.active'))
          read.onsuccess = () => {
            db.result.close()
            resolve(
              read.result.features.map((f) => ({
                id: f.id,
                hidden: f.hidden,
                h: f.h,
                mesh: !!f.mesh,
                edgeFinish: f.edgeFinish,
              })),
            )
          }
          read.onerror = () => reject(read.error)
        }
      }),
  )
const center = async (selector) => {
  const { x, y, width, height } = await page.locator(selector).boundingBox()
  return [x + width / 2, y + height / 2]
}
const drag = async (x, y, dx, dy, steps = 8) => {
  await m.move(x, y)
  await m.down()
  await m.move(x + dx, y + dy, { steps })
  await m.up()
}
const kind = async (type) =>
  assert.equal(
    await page
      .getByRole('button', { name: type === 'fillet' ? 'Round edge' : 'Chamfer edge', exact: true })
      .getAttribute('aria-pressed'),
    'true',
  )
const start = async () => {
  await click('New design')
  await wait()
  await tap(320, 270)
  await tap(720, 600)
  await wait()
  await entry('Tool amount', 30)
  await click('Select')
  await wait()
}
const revise = page.locator('.finish-again')
const finished = async () => {
  await click('Done editing edge')
  await page.locator('.edge-tools').waitFor({ state: 'hidden' })
  await wait(500)
}
const begin = async () => {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await start()
  await m.click(440, 397)
  await ready()
}
try {
  await begin()
  await entry('Edge size', 2.5)
  await applied()
  await finished()
  const orig = await current()
  assert.equal(orig.length, 2)
  const id = orig[1].id
  assert.equal(orig[1].edgeFinish.size, 2.5)
  await tap(520, 320)
  await revise.waitFor()
  await snap('face')
  await revise.click()
  await selected(1)
  await applied()
  await snap('loaded')
  assert.equal(Number(await field('Edge size').inputValue()), 2.5)
  assert.ok(Math.abs((await center('#edge-grip'))[0] - 440) < 108)
  await drag(...(await center('#edge-grip')), 0, 115)
  await applied()
  await wait(600)
  let after = await current()
  assert.equal(after.length, 2)
  assert.equal(after[1].id, id)
  assert.equal(after[1].edgeFinish.kind, 'chamfer')
  assert.deepEqual(after[1].edgeFinish.keys, orig[1].edgeFinish.keys)
  await snap('resized')
  await entry('Edge size', 3.125)
  await applied()
  await finished()
  await m.dblclick(520, 320)
  await page.locator('.body-tools').waitFor()
  await revise.click()
  await selected(1)
  assert.equal(Number(await field('Edge size').inputValue()), 3.125)
  await click('Round edge')
  await applied()
  await wait()
  after = await current()
  assert.equal(after[1].id, id)
  assert.equal(after[1].edgeFinish.kind, 'fillet')
  await click('Remove this finish')
  await box.waitFor({ state: 'hidden' })
  await wait()
  after = await current()
  assert.equal(after.length, 2)
  assert.ok(after[0].hidden && after[1].mesh && !after[1].edgeFinish)
  const originalStep = await download('STEP')
  assert.doesNotMatch(originalStep.toString(), /CYLINDRICAL_SURFACE/)
  await click('Undo')
  await wait(600)
  assert.equal((await current())[1].edgeFinish.size, 3.125)
  await page.reload()
  await page.locator('canvas').waitFor()
  await wait(1200)
  await click('Fit to screen (F)')
  await wait(600)
  const cv = await page.locator('canvas').boundingBox()
  await tap(cv.x + cv.width / 2 + 8, cv.y + cv.height / 2 - 46)
  await revise.waitFor()
  for (const [width, height] of [
    [390, 844],
    [320, 568],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await wait(600)
    const r = await revise.boundingBox()
    assert.ok(r && r.x >= 0 && r.x + r.width <= width && r.y >= 0 && r.y + r.height <= height)
    await snap('phone-' + width)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await wait()
  await revise.tap()
  await selected(1)
  await snap('phone-edit')
  await entry('Edge size', 1.75)
  await applied()
  await finished()
  after = await current()
  assert.equal(after.length, 2)
  assert.equal(after[1].id, id)
  assert.equal(after[1].edgeFinish.size, 1.75)
  await page.setViewportSize({ width: 1280, height: 840 })
  await wait()
  await start()
  await m.click(440, 397)
  await page.keyboard.down('Shift')
  await m.click(700, 386)
  await page.keyboard.up('Shift')
  await selected(2)
  await entry('Edge size', 2)
  await applied()
  await finished()
  await tap(520, 320)
  await revise.click()
  await selected(2)
  await entry('Edge size', 3)
  await applied()
  await finished()
  after = await current()
  assert.equal(after.length, 2)
  assert.equal(after[1].edgeFinish.keys.length, 2)
  assert.equal(after[1].edgeFinish.size, 3)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'Revisit from face and body, cross zero, remove, STEP, undo, reopen, mobile and two-edge revision passed',
  )
} catch (error) {
  console.log(errors, (await page.locator('body').innerText()).slice(-540))
  await snap('failure')
  throw error
} finally {
  await browser.close()
}
