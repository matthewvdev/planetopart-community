import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const url = process.argv.find((u) => u.startsWith('http')) || pathToFileURL('standalone/index.html').href
const small = process.argv.includes('--phone')
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const page = await browser.newPage({
  viewport: small ? { width: 390, height: 844 } : { width: 1370, height: 865 },
  hasTouch: true,
  acceptDownloads: true,
})
const errors = []
// Keep a local Vite reload from interrupting a half-finished sketch.
if (url.startsWith('http')) await page.routeWebSocket('**/*', () => {})
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(22000)
const state = () =>
  page.evaluate(
    () => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))))[0],
  )
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const coach = page.locator('.coach')
const wait = (ms = 430) => page.waitForTimeout(ms)
const field = (name) => page.getByLabel(name, { exact: true })
const input = async (name, value) => {
  await field(name).fill(String(value))
  await field(name).press('Enter')
  await wait(220)
}
const prefix = (process.env.PTP_GUIDE_DIR || '..') + '/' + engine + (small ? '-phone' : '') + '-lesson-'
const snap = async (name) => {
  await wait(290)
  await page.screenshot({ path: prefix + name + '.png' })
}
const now = async (name, checked) => {
  await page
    .locator(
      '.coach[data-task="' + name + '"]' + (checked === undefined ? '' : '[data-checked="' + checked + '"]'),
    )
    .waitFor()
}
const next = async (task) => {
  await now(task, true)
  await coach.getByRole('button', { name: 'Next', exact: true }).click()
  await wait(410)
}
const tap = (x, y) => (small ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
const point = async (n) => {
  const target = page.locator('[data-target="' + n + '"]>circle').first()
  const box = await target.boundingBox()
  const p = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  assert.ok(
    p.x > 0 && p.y > 0 && p.x < page.viewportSize().width && p.y < page.viewportSize().height,
    JSON.stringify(p),
  )
  return p
}
const dot = async (n) => {
  const p = await point(n)
  await tap(p.x, p.y)
  await wait(160)
}
const fill = async () => {
  await wait(500)
  const area = page.locator('[data-area=closed]').first()
  const box = await area.boundingBox()
  assert.ok(box && box.width > 8)
  await tap(box.x + box.width * 0.38, box.y + box.height * 0.52)
  await page.locator('[data-profile-pull=ready]').waitFor()
  await wait(480)
}
const assertFit = async () => {
  const over = await page
    .locator('.coach,.coach-controls,.coach-line,.course,.dialog.learn,.profile-bar')
    .evaluateAll((list) => list.filter((el) => el.scrollWidth > el.clientWidth + 2).map((el) => el.className))
  assert.deepEqual(over, [])
}
const menu = async () => {
  if (small) await click('Project menu')
  await page
    .locator(small ? '.dialog.project' : 'header')
    .getByRole('button', { name: 'Learn PlaneToPart', exact: true })
    .click()
}
const launch = async (task) => {
  await page.goto(url + '?tutorial=' + task)
  await now(task)
  await wait(680)
}
const choose = async (name, v) => {
  await field(name).selectOption(v)
  await wait(200)
}
const aim = async (name) => {
  await wait(290)
  const marker = page.locator('.lesson-anchor:visible')
  await marker.waitFor({ timeout: 5000 })
  const key = await marker.getAttribute('data-aim')
  console.log(await coach.getAttribute('data-task'), key)
  assert.match(key, name)
  const { x, y, width, height } = await marker.boundingBox()
  await tap(x + width / 2, y + height / 2)
  await wait()
}
const onFace = async (name) => {
  await aim(/data-target="1"/)
  await aim(new RegExp(name + ' on face'))
}
const stroke = async () => {
  await wait(540)
  const a = await point(1),
    b = await point(2)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 7 })
  await page.mouse.up()
  await wait(500)
}
const continueBuild = async (start) => {
  let run = false
  const at = (key) => {
    if (start === key) run = true
    return run
  }
  if (at('dial')) {
    await onFace('Circle')
    await wait(560)
    await snap('dial-dots')
    await stroke()
    await choose('Extrusion type', 'new')
    await input('Handle dimension', 10)
    await snap('dial')
    await next('dial')
  }
  if (at('round')) {
    await aim(/Fillet/)
    await input('Handle dimension', 2)
    await next('round')
  }
  if (at('shell')) {
    if (small) await aim(/Items and properties/)
    await aim(/Shell/)
    await choose('Shell opening', 'bottom')
    await input('Wall thickness', 6)
    await snap('shell')
    if (small) await aim(/Close sidebar/)
    await next('shell')
  }
  if (at('mounts')) {
    await onFace('Hole')
    await click('Counterbore')
    await input('Hole diameter', 5)
    await input('Head diameter', 10)
    await input('Recess depth', 3)
    await click('At face center')
    await click('Face center')
    await input('Hole offset X', 45)
    await input('Hole offset Y', 25)
    await click('Mirror to four corners')
    await snap('mounts')
    assert.equal(await page.locator('[data-hole]').count(), 4)
    await click('Preview')
    await wait(450)
    await click('Cut 4 holes')
    await next('mounts')
  }
  if (at('grips')) {
    await onFace('Hole')
    await click('Bolt circle')
    await input('Hole diameter', 2.5)
    await input('Pitch diameter', 22)
    await input('Hole count', 10)
    await click('Blind')
    await input('Hole depth', 1.5)
    await snap('grips')
    await click('Cut 10 holes')
    await next('grips')
  }
  if (at('slot')) {
    await onFace('Rectangle')
    await choose('Sketch shape', 'slot')
    await input('Slot width', 6)
    await stroke()
    await choose('Extrusion type', 'cut')
    await input('Handle dimension', 4)
    await wait()
    await snap('track')
    await next('slot')
  }
  if (at('slider')) {
    await onFace('Rectangle')
    await stroke()
    await choose('Extrusion type', 'new')
    await input('Handle dimension', 5)
    const slider = (await state()).features.at(-1)
    assert.equal(slider.w, 10)
    assert.equal(slider.d, 12)
    await snap('slider')
    await next('slider')
  }
  if (at('lights')) {
    await onFace('Circle')
    await wait(560)
    await snap('light-start')
    await stroke()
    await choose('Extrusion type', 'new')
    await input('Handle dimension', 1.5)
    assert.equal((await state()).features.at(-1).w, 4)
    if (small) await aim(/Items and properties/)
    for (const x of [28, 36]) {
      await aim(/actions/)
      if (await page.locator('.position-fields:not([open])').count()) await aim(/position-fields/)
      await input('Horizontal', x)
    }
    if (small) await aim(/Close sidebar/)
    await snap('lights')
    await next('lights')
  }
  if (at('route')) {
    await aim(/Path/)
    if ((await field('Path plane').inputValue()) !== 'xy') await choose('Path plane', 'xy')
    await input('Path plane offset', 14)
    await wait(750)
    await snap('cable-dots')
    await dot(1)
    await dot(2)
    await click('Tangent')
    await dot(3)
    await click('Line')
    await dot(4)
    await click('End')
    await snap('cable')
    await next('route')
  }
  if (at('sweep')) {
    if (!(await page.locator('.path-panel').count())) {
      if (small) await aim(/Items and properties/)
      await aim(/path-item/)
    }
    await aim(/Sweep/)
    await input('Sweep width', 5)
    await snap('sweep')
    await button('Create sweep').click({ timeout: 50000 })
    await next('sweep')
  }
  if (at('measure')) {
    await aim(/Measure/)
    await choose('Measure mode', 'edges')
    await wait(770)
    await dot(1)
    await wait(450)
    await snap('measure')
    await page
      .getByText(/fit.*Ø.*5 mm/i)
      .first()
      .waitFor({ timeout: 3000 })
    await next('measure')
  }
  if (at('section')) {
    await aim(/Measure/)
    await aim(/Section view/)
    await click('XZ')
    await input('Section position', 25)
    await wait()
    await snap('section')
    await next('section')
  }
  if (at('drawing')) {
    await aim(/export/)
    await aim(/Drawing sheet/)
    await field('Drawing title').fill('Desktop controller')
    await wait()
    await snap('sheet')
    await page.locator('.sheet-top .primary').click()
    await next('drawing')
  }
  if (at('export')) {
    await aim(/export/)
    const pending = page.waitForEvent('download', { timeout: 31000 })
    await page.locator('.dialog.export .format').filter({ hasText: 'PlaneToPart project' }).click()
    const file = await pending
    const project = JSON.parse(await readFile(await file.path(), 'utf8'))
    assert.ok(project.features.some((f) => f.sweep))
    assert.ok(project.features.filter((f) => f.through).length === 4)
    assert.equal(project.features.find((f) => f.pattern?.count === 10).h, 1.5)
    assert.ok(project.sheets.length)
    assert.equal(project.features.find((f) => f.id === project.features[0].id).h, 28)
    assert.equal(project.features.find((f) => f.shape === 'circle' && f.w > 20).w, 32)
    assert.equal(project.features.filter((f) => f.op === 'new').length, 8)
    await now('export', true)
    await snap('finished')
    await coach.getByRole('button', { name: 'Finish', exact: true }).click()
    await page.locator('.dialog.learn').waitFor()
    assert.equal(await coach.count(), 0)
    console.log('completed project', project.features.length, project.sheets.length)
  }
}
try {
  const start = process.argv.find((a) => a.startsWith('--from='))?.slice(7)
  if (start) {
    await launch(start)
    await continueBuild(start)
    assert.deepEqual(errors, [])
    console.log(engine, 'all tutorial steps from', start, 'through export passed')
  } else {
    await page.goto(url)
    await page.locator('.studio-home').waitFor()
    const original = await state()
    await click('Guided builds')
    await assertFit()
    await snap('learn')
    await click('Skill practice')
    assert.equal(await page.locator('.course-labs button').count(), 15)
    await click('Guided builds')
    await page.locator('.controller-chapters summary').click()
    if (small && !process.argv.includes('--full')) {
      await click('Jump to triangle')
    } else {
      await click('Start from scratch')
      await now('outline', false)
      await wait(540)
      await snap('outline')
      await dot(1)
      await dot(2)
      await wait(490)
      await next('outline')
      await input('Handle dimension', 28)
      await next('height')
      if (small) await aim(/Items and properties/)
      await input('Corner radius', 7)
      if (small) await aim(/Close sidebar/)
      await aim(/Chamfer/)
      await input('Handle dimension', 2)
      await snap('bevel')
      await next('bevel')
    }
    await now('triangle', false)
    const doc = await state()
    assert.notEqual(doc.id, original.id)
    assert.equal(doc.features[0].h, 28)
    assert.equal(doc.features[0].size, 2)
    await wait(520)
    await snap('face')
    await dot(1)
    await aim(/Path on face/)
    await next('triangle')
    await now('close', false)
    await wait(610)
    await snap('dots')
    await assertFit()
    await dot(1)
    await dot(2)
    await dot(3)
    await snap('two-lines')
    if (small && !process.argv.includes('--full')) {
      await click('End')
      await click('Close loop')
    } else await dot(1)
    await now('close', true)
    await snap('shaded')
    await next('close')
    if (small && !process.argv.includes('--full')) await click('Done')
    await snap('ready')
    await fill()
    await snap('pull')
    await assertFit()
    assert.equal(await field('Region operation').inputValue(), 'join')
    await input('Handle dimension', 6)
    await now('raise', true)
    assert.equal((await state()).features[1].h, 6)
    await snap('raised')
    await next('raise')
    await aim(/Undo/)
    await fill()
    if (small) {
      await field('Region operation').selectOption('cut')
      await input('Handle dimension', 3)
    } else await input('Handle dimension', -3)
    await next('recess')
    assert.equal((await state()).features[1].op, 'cut')
    await snap('recess')
    await aim(/Undo/)
    await fill()
    await field('Region operation').selectOption('new')
    await input('Handle dimension', 6)
    await next('button')
    await snap('key')
    if (process.argv.includes('--full')) {
      await continueBuild('dial')
      assert.deepEqual(errors, [])
      console.log(engine, 'Full walkthrough, from first rectangle through export passed.')
    } else {
      assert.equal((await state()).features[1].op, 'new')
      await assertFit()
      await click('Minimize tutorial')
      await page.locator('.coach-expand').click()
      await click('Pause tutorial')
      await coach.waitFor({ state: 'detached' })
      await menu()
      await page.locator('.course-resume').click()
      await now('dial')
      await page.reload()
      await now('dial')
      assert.equal((await state()).id, doc.id)
      assert.equal(
        await page.evaluate(
          (id) =>
            JSON.parse(
              localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))),
            ).some((d) => d.id === id),
          original.id,
        ),
        true,
      )
      await click('Tutorial steps')
      await page.locator('.coach-index button').nth(5).click()
      await now('raise')
      assert.notEqual((await state()).id, doc.id)
      await click('Step hint')
      await snap('hint')
      await click('Close tutorial details')
      await launch('triangle')
      await assertFit()
      assert.equal((await state()).features[0].h, 28)
      await page.goto(url + '?tutorial=finished')
      await page.getByTitle('Desktop controller', { exact: true }).waitFor()
      await wait(1120)
      await snap('complete')
      await page.locator('header .export').click()
      const pending = page.waitForEvent('download', { timeout: 32000 })
      await page.locator('.dialog.export .format').filter({ hasText: 'PlaneToPart project' }).click()
      const downloaded = JSON.parse(await readFile(await (await pending).path(), 'utf8'))
      assert.equal(downloaded.features.filter((f) => f.through).length, 4)
      assert.equal(downloaded.features.filter((f) => f.op === 'new').length, 8)
      assert.equal(downloaded.features.find((f) => f.sweep).sweep.width, 5)
      assert.deepEqual(errors, [])
      console.log(
        engine,
        small ? 'phone' : 'desktop',
        'tutorial from menu, through triangle union, pocket and new body, checkpoints, pause, resume, reload, library preservation, finished project export passed',
      )
    }
  }
} catch (e) {
  await snap('error')
  console.log('errors', errors.slice(0, 4))
  console.log('status', (await page.locator('body').innerText()).slice(0, 410))
  console.log(
    'model',
    (await state().catch(() => undefined))?.features
      ?.map(({ id, h, x, y, w, d, size, op, radius }) => ({ id, h, x, y, w, d, size, op, radius }))
      .slice(0, 3),
  )
  throw e
} finally {
  await browser.close()
}
