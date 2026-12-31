import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const engine = process.argv[2] || 'chrome'
const url = process.argv.find((s) => s.startsWith('http')) || pathToFileURL('standalone/index.html').href
const tiny = process.argv.includes('--tiny')
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const page = await browser.newPage({
  viewport: tiny ? { width: 320, height: 568 } : { width: 390, height: 844 },
  hasTouch: true,
  isMobile: engine !== 'firefox',
})
const errors = []
// Keep a local Vite reload from interrupting a half-finished sketch.
if (url.startsWith('http')) await page.routeWebSocket('**/*', () => {})
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(10000)
const prefix = (process.env.PTP_GUIDE_DIR || '..') + '/' + engine + (tiny ? '-tiny' : '-phone') + '-practice-'
const snap = async (name) => {
  await wait(350)
  await page.screenshot({ path: prefix + name + '.png' })
}
const wait = (ms = 470) => page.waitForTimeout(ms)
const button = (name) => page.getByRole('button', { name, exact: true })
const tap = async (name) => {
  await button(name).tap()
  await wait(240)
}
const coach = page.locator('.coach')
const is = async (task, ok = false) => {
  await page.locator('.coach[data-task="' + task + '"][data-checked="' + ok + '"]').waitFor({ timeout: 25000 })
  await wait(440)
}
const field = (name) => page.getByLabel(name, { exact: true })
const state = () =>
  page.evaluate(
    () => JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))))[0],
  )
const open = async (task) => {
  await page.goto(url + '?tutorial=' + task)
  await is(task)
}
const dot = async (n) => {
  const box = await page
    .locator('[data-target="' + n + '"]>circle')
    .first()
    .boundingBox()
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  const over = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName, [x, y])
  assert.ok(
    x > 0 && y > 0 && x < page.viewportSize().width && y < page.viewportSize().height,
    JSON.stringify([x, y, over]),
  )
  await page.touchscreen.tap(x, y)
  await wait()
  return [x, y]
}
const follow = async (expected) => {
  const marker = page.locator('.lesson-anchor:visible')
  await marker.waitFor({ timeout: 4600 })
  await wait(300)
  const key = await marker.getAttribute('data-aim')
  assert.match(key, expected)
  const { x, y, width, height } = await marker.boundingBox()
  await page.touchscreen.tap(x + width / 2, y + height / 2)
  await wait()
}
const sketch = async (name) => {
  await dot(1)
  await follow(/Path on face/)
  await follow(new RegExp(name))
}
const enter = async (n) => {
  await field('Handle dimension').fill(String(n))
  await field('Handle dimension').press('Enter')
  await wait()
}
const resume = async (where) => {
  await tap(where)
  await page.locator('.course-resume').tap()
  await wait()
}
const menu = async () => {
  await tap('Project menu')
  await page.locator('.dialog.project').getByRole('button', { name: 'Learn PlaneToPart', exact: true }).tap()
  await wait()
}
const fit = async () => {
  const over = await page
    .locator('.coach,.coach-line,.text-fields,.course,.dialog.learn,.profile-bar,.coach-controls')
    .evaluateAll((list) =>
      list
        .filter((e) => e.scrollWidth > e.clientWidth + 2)
        .map((e) => [e.className, e.clientWidth, e.scrollWidth]),
    )
  assert.deepEqual(over, [])
}
try {
  await open('raise')
  const start = await state()
  // Simulate the previous release's in-progress lesson.
  await page.evaluate((id) => {
    localStorage.removeItem('planetopart.lesson.v2:' + id)
    localStorage.setItem('planetopart.lesson.v1', JSON.stringify({ id, task: 'raise', paused: true }))
  }, start.id)
  await open('text')
  const earlier = await state()
  await open('text')
  const label = await state()
  assert.notEqual(label.name, earlier.name)
  await sketch('Text')
  await wait()
  await snap('type')
  await dot(1)
  await field('Text').waitFor()
  await field('Text').fill('P8')
  await wait(640)
  await snap('typing')
  if (await page.locator('.text-done').isVisible()) await page.locator('.text-done').tap()
  else await field('Text').blur()
  await wait()
  await fit()
  await tap('Done')
  await wait(730)
  await snap('letter')
  const paths = page.locator('[data-area=text]')
  assert.equal(await paths.count(), 2)
  // A point inside the ink of the first glyph, avoiding its counter.
  const [x, y] = await paths.evaluateAll((nodes) => {
    const a = nodes.sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)[0]
    const r = a.getBoundingClientRect()
    const m = a.getScreenCTM().inverse()
    let best = 0,
      where = [0, 0]
    // Touch taps land on CSS pixels. Test the exact pixel being sent.
    for (let x = Math.ceil(r.left); x <= r.right; x += 1)
      for (let y = Math.ceil(r.top); y <= r.bottom; y += 1) {
        const inside = (dx, dy) => a.isPointInFill(new DOMPoint(x + dx, y + dy).matrixTransform(m))
        if (!inside(0, 0)) continue
        let score = 1
        while (score < 12 && inside(score, 0) && inside(-score, 0) && inside(0, score) && inside(0, -score))
          score++
        if (score > best) {
          where = [x, y]
          best = score
        }
      }
    return where
  })
  assert.ok(x > 0 && y > 0)
  await page.touchscreen.tap(x, y)
  await page.locator('[data-profile-pull=ready]').waitFor()
  await wait()
  await snap('text-pull')
  await field('Region operation').selectOption('cut')
  await enter(1)
  await is('text', true)
  const mark = (await state()).features[1]
  assert.equal(mark.name, '“P8”')
  assert.equal(mark.outlines.filter((o) => o.kind === 'hole').length, 3)
  await snap('engraved')
  await tap('Pause tutorial')
  await page.reload()
  await page.locator('header').waitFor()
  await wait(970)
  assert.equal(await coach.count(), 0)
  await menu()
  await resume('Guided builds')
  await is('raise')
  assert.equal((await state()).id, start.id)
  await tap('Pause tutorial')
  await menu()
  await resume('Skill practice')
  await is('text', true)
  assert.equal((await state()).id, label.id)
  await coach.getByRole('button', { name: 'Finish', exact: true }).tap()
  await wait()
  const saved = page.locator('.course-resume')
  assert.match(await saved.innerText(), /Resume earlier copy/)
  assert.equal(await saved.locator('small').innerText(), earlier.name)
  await fit()
  await snap('earlier')
  await saved.tap()
  await is('text')
  assert.equal((await state()).id, earlier.id)
  await sketch('Text')
  await wait()
  await dot(1)
  await field('Text').waitFor()
  await wait()
  if (await page.locator('.text-done').isVisible()) await page.locator('.text-done').tap()
  else await field('Text').blur()
  await tap('Done')
  await wait()
  await follow(/Items and properties/)
  await follow(/path-item/)
  await follow(/data-area="text"/)
  await field('Text').fill('P8')
  await wait(600)
  if (await page.locator('.text-done').isVisible()) await page.locator('.text-done').tap()
  else await field('Text').blur()
  await snap('engrave')
  await follow(/Extrude or engrave this text/)
  await field('Region operation').selectOption('cut')
  await field('Region height').fill('1')
  await field('Region height').blur()
  await wait()
  await page.locator('.region-bar .primary').tap()
  await is('text', true)
  assert.equal((await state()).features[1].outlines.filter((o) => o.kind === 'hole').length, 3)
  await coach.getByRole('button', { name: 'Finish', exact: true }).tap()
  await wait()
  assert.equal(await saved.count(), 0)
  await resume('Guided builds')
  await is('raise')
  assert.equal((await state()).id, start.id)
  console.log('PASS text engraving, edit default label and resume earlier copy by name')
  console.log('PASS editable text from tap on ink, three counters, migration, independent progress and resume')
  await open('ring')
  await sketch('Circle')
  await wait()
  await snap('ring-dots')
  await dot(1)
  await dot(2)
  await snap('inner-dots')
  const first = await dot(1),
    second = await dot(2)
  assert.ok(Math.hypot(first[0] - second[0], first[1] - second[1]) > 24, 'targets too close')
  await follow(/Select/)
  await wait()
  await snap('band')
  await fit()
  const box = await page.locator('[data-area=closed]').first().boundingBox()
  await page.touchscreen.tap(box.x + box.width * 0.875, box.y + box.height / 2)
  await page.locator('[data-profile-pull=ready]').waitFor()
  await field('Region operation').selectOption('cut')
  await enter(2)
  await is('ring', false)
  await page.reload()
  await is('ring', false)
  await follow(/Items and properties/)
  if (await page.locator('.lesson-anchor[data-aim*="data-item-id"]:visible').count())
    await follow(/data-item-id/)
  await field('Cut depth').fill('4')
  await field('Cut depth').press('Enter')
  await wait()
  await follow(/Close sidebar/)
  await is('ring', true)
  await snap('ring')
  assert.equal((await state()).features[1].outlines[0].kind, 'hole')
  await fit()
  console.log('PASS cut a ring, retry after reload and keep the center')
  assert.deepEqual(errors, [])
} catch (e) {
  console.log(errors)
  await snap('failed')
  console.log((await page.locator('body').innerText()).slice(0, 500))
  throw e
} finally {
  await browser.close()
}
