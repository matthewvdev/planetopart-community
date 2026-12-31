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
const snap = (tag) => page.screenshot({ path: '../' + engine + '-edge-' + tag + '.png' })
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
page.setDefaultTimeout(engine === 'firefox' ? 32000 : 18000)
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
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await start()
  await m.move(440, 397)
  await page.locator('[data-guide=direct-edge]').waitFor()
  await m.click(440, 397)
  await selected(1)
  assert.match(await box.innerText(), /85 mm/)
  await snap('pick')
  await m.down()
  await m.move(440, 337, { steps: 9 })
  await page.locator('.edge-tools[data-preview=true]').waitFor()
  await kind('fillet')
  assert.ok(Number(await field('Edge size').inputValue()) > 0)
  assert.equal((await current()).length, 1)
  await snap('up')
  await m.move(440, 437, { steps: 9 })
  await kind('chamfer')
  await wait()
  await snap('down')
  assert.equal((await current()).length, 1)
  await m.up()
  await applied()
  await wait()
  const finished = await current()
  assert.equal(finished.length, 2)
  assert.ok(finished[0].hidden && finished[1].mesh)
  assert.equal(finished[1].edgeFinish.kind, 'chamfer')
  assert.equal(finished[1].edgeFinish.keys.length, 1)
  await drag(...(await center('#edge-grip')), 0, -100)
  await applied()
  await wait()
  const rounded = await current()
  assert.equal(rounded.length, 2)
  assert.equal(rounded[1].id, finished[1].id)
  assert.equal(rounded[1].edgeFinish.kind, 'fillet')
  await entry('Edge size', '2 + 1/2')
  await applied()
  await wait()
  assert.equal((await current())[1].edgeFinish.size, 2.5)
  await entry('Edge size', 117)
  await page
    .locator('.feedback')
    .filter({ hasText: /smaller|finish|solid|invalid/i })
    .waitFor()
  assert.equal((await current())[1].edgeFinish.size, 2.5)
  await click('Done editing edge')
  const design = await project()
  assert.equal(design.features[1].edgeFinish.size, 2.5)
  assert.ok(design.features[1].sourceSTEP)
  const file = await download('STEP')
  assert.match(file.toString(), /CYLINDRICAL_SURFACE/)
  await page.reload()
  await page.locator('canvas').waitFor()
  await wait(750)
  await click('Measure')
  await wait()
  const actual = Number.parseFloat(await page.locator('button.volume').innerText())
  const expected = (85 * 70 * 30 - 85 * (1 - Math.PI / 4) * 2.5 ** 2) / 1000
  assert.ok(Math.abs(actual - expected) < 0.03, 'Volume ' + actual + ' vs ' + expected)
  await page.keyboard.press('Escape')
  await start()
  await m.click(440, 397)
  await page.keyboard.down('Shift')
  await m.click(700, 386)
  await page.keyboard.up('Shift')
  await selected(2)
  await click('Chamfer edge')
  await page.keyboard.type('2')
  await page.keyboard.press('Enter')
  await applied()
  await wait()
  const multi = (await current()).at(-1).edgeFinish
  assert.equal(multi.kind, 'chamfer')
  assert.equal(multi.keys.length, 2)
  assert.equal(multi.size, 2)
  await click('Undo')
  await wait()
  assert.equal((await current()).length, 1)
  await drag(440, 397, 0, -45)
  await applied()
  await wait()
  assert.equal((await current())[1].edgeFinish.kind, 'fillet')
  await click('Remove this finish')
  await wait()
  assert.equal((await current()).length, 1)
  await page.keyboard.press('Escape')
  await m.click(440, 397)
  await ready()
  const [cx, cy] = await center('#edge-grip')
  await m.move(cx, cy)
  await m.down()
  await m.move(cx, cy - 45, { steps: 5 })
  await page.keyboard.press('Escape')
  await m.up()
  await wait()
  assert.equal((await current()).length, 1)
  await page.keyboard.press('Escape')
  // Edge length, selection, size and drag all survive responsive layout changes.
  await tap(440, 397)
  await ready()
  await click('Select multiple edges')
  await page.getByRole('button', { name: /Top loop/ }).waitFor()
  for (const [width, height] of [
    [390, 844],
    [320, 568],
    [568, 320],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await wait()
    await snap('phone-' + width)
    for (const b of await page
      .locator('.edge-tools button:visible,.edge-tools label:visible,#edge-grip')
      .all()) {
      const bounds = await b.boundingBox()
      if (await b.evaluate((el) => el.closest('.edge-group-menu') !== null)) {
        assert.ok(
          await b.evaluate((el) => {
            const r = el.getBoundingClientRect()
            return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
          }),
          'Shortcut hidden by another control at ' + width,
        )
      }
      assert.ok(
        bounds &&
          bounds.x >= 0 &&
          bounds.x + bounds.width <= width &&
          bounds.y >= 0 &&
          bounds.y + bounds.height <= height,
        JSON.stringify(bounds),
      )
    }
  }
  const groups = page.getByRole('group', { name: 'Edge selection shortcuts' })
  await groups.getByRole('button', { name: /Top loop/ }).click()
  await selected(4)
  await snap('loop')
  await entry('Edge size', 2)
  await applied()
  await wait()
  assert.equal((await current()).at(-1).edgeFinish.keys.length, 4)
  await click('Undo')
  await wait()
  await page.setViewportSize({ width: 1280, height: 840 })
  await wait()
  await tap(440, 397)
  await ready()
  await page
    .getByRole('group', { name: 'Select related edges' })
    .getByRole('button', { name: /Parallel/ })
    .click()
  await selected(4)
  await snap('parallel')
  await page.keyboard.press('Escape')
  await wait()
  await tap(440, 397)
  await ready()
  await page.setViewportSize({ width: 844, height: 390 })
  await wait()
  if (engine === 'chrome') {
    const cdp = await page.context().newCDPSession(page)
    const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
    const [x, y] = await center('#edge-grip')
    const finger = (dy, id = 3) => ({ x, y: y + dy, id })
    await touch('touchStart', [finger(0)])
    await touch('touchMove', [finger(22)])
    await touch('touchStart', [finger(22), { x: x + 50, y, id: 4 }])
    await touch('touchEnd', [])
    await wait()
    assert.equal((await current()).length, 1)
    await touch('touchStart', [finger(0)])
    for (const dy of [10, 22, 33]) await touch('touchMove', [finger(dy)])
    await touch('touchEnd', [])
    await applied()
    await wait()
    assert.equal((await current())[1].edgeFinish.kind, 'chamfer')
    await click('Undo')
    await wait()
  }
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1280, height: 840 })
  await wait()
  await click('New design')
  await wait()
  await click('Circle')
  await wait()
  await tap(410, 310)
  await wait(180)
  await tap(650, 550)
  await wait()
  await entry('Tool amount', 25)
  await click('Select')
  await page.locator('[data-face=top]').click()
  await wait()
  await click('Fit to screen (F)')
  await wait()
  const rect = await page.locator('canvas').boundingBox()
  const hit = [rect.width / 2 + 36, rect.y + rect.height / 2 + 3 - rect.height * 0.345]
  await tap(...hit)
  await selected(1)
  await entry('Edge size', 2)
  await applied()
  await wait()
  const rim = (await current()).at(-1).edgeFinish
  assert.ok(rim.keys[0].startsWith('CIRCLE:'))
  await click('Home view')
  await wait()
  await snap('rim')
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'direct two-way edge drag, preview, validated release, re-edit, cancel, multiple edges, STEP, reopen, touch and ring passed. Worker starts',
    workers.length,
  )
} catch (e) {
  console.log('Failure', engine, errors, (await page.locator('body').innerText()).slice(-720))
  await snap('error')
  throw e
} finally {
  await browser.close()
}
