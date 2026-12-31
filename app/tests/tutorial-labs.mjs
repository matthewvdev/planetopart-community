import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
if (process.env.PTP_GUIDE_DIR) await mkdir(process.env.PTP_GUIDE_DIR, { recursive: true })
const engine = process.argv[2] || 'chrome'
const url = process.argv.find((u) => /^(https?:|file:)/.test(u)) || pathToFileURL('standalone/index.html').href
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const viewport = process.argv.includes('--tiny')
  ? { width: 320, height: 568 }
  : process.argv.includes('--phone')
    ? { width: 390, height: 844 }
    : { width: 1366, height: 860 }
const page = await browser.newPage({ viewport, hasTouch: true })
const errors = []
// Keep a local Vite reload from interrupting a half-finished sketch.
if (url.startsWith('http')) await page.routeWebSocket('**/*', () => {})
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(14000)
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const field = (name) => page.getByLabel(name, { exact: true })
const coach = page.locator('.coach')
const wait = (ms = 400) => page.waitForTimeout(ms)
const input = async (name, value) => {
  await field(name).fill(String(value))
  await field(name).press('Enter')
  await wait(190)
}
const snap = async (name) => {
  await wait(380)
  await page.screenshot({
    path:
      (process.env.PTP_GUIDE_DIR || '..') +
      '/' +
      engine +
      (viewport.width < 500 ? '-' + viewport.width : '') +
      '-lab-' +
      name +
      '.png',
  })
}
const dot = async (n = 1) => {
  const node = page.locator('[data-target="' + n + '"]>circle').first()
  const box = await node.boundingBox()
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await wait(510)
}
const aim = async (label, hit = true) => {
  const marker = page.locator('.lesson-anchor:visible')
  await marker.waitFor({ timeout: 5000 })
  await wait(220)
  const key = await marker.getAttribute('data-aim')
  assert.match(key, label)
  assert.equal(await coach.locator('.coach-action').count(), 0)
  if (hit) {
    const { x, y, width, height } = await marker.boundingBox()
    await page.mouse.click(x + width / 2, y + height / 2)
    await wait(520)
  }
}
const menu = async (name) => {
  await aim(/Project menu/)
  await aim(name)
}
const onFace = async (name) => {
  await dot()
  await aim(new RegExp(name + ' on face'))
  await wait(260)
}
const properties = async () => {
  if (viewport.width < 500) await aim(/Items and properties/)
  if (await page.locator('.lesson-anchor[data-aim*="data-item-id"]:visible').count()) await aim(/data-item-id/)
}
const runs = {
  combine: async () => {
    await aim(/Combine/)
    for (const name of ['Union', 'Intersect', 'Subtract']) {
      await click(name)
      await snap(name)
    }
    await click('Apply')
    if (viewport.width < 500) await page.getByTitle('Items and properties').click()
    await field('Operation 1').selectOption('intersect')
    await wait()
    assert.equal(await field('Operation 1').inputValue(), 'intersect')
  },
  edge: async () => {
    await dot()
    await click('Round edge')
    await input('Edge size', 2)
    await button('Done editing edge').click({ timeout: 34000 })
  },
  plane: async () => {
    await dot()
    await aim(/Plane/)
    await click('Angle')
    await input('Plane angle', 25)
    await click('Save & sketch')
  },
  rules: async () => {
    if (await page.locator('.path-tools [data-help-tool=Select][aria-pressed=false]').count())
      await aim(/Select/)
    await dot()
    await input('Curve size', 31)
  },
  loft: async () => {
    await aim(/Loft/)
    await field('Section profile').selectOption('circle')
    await input('Section diameter', 16)
    await input('Section height', 24)
    await button('Create loft').click({ timeout: 30000 })
  },
  turn: async () => {
    await aim(/Revolve/)
    await aim(/context/)
    await properties()
    await input('Sweep angle', 270)
    await input('Axis offset', 8)
  },
  align: async () => {
    await menu(/Align faces/)
    await snap('rims')
    await dot(1)
    await dot(2)
    await input('Alignment gap', -36)
    await input('Twist', 30)
    await click('Align')
  },
  fit: async () => {
    await menu(/Check interference/)
    await input('Minimum clearance', 0.25)
    await click('Check fit')
  },
  art: async () => {
    await dot()
    await aim(/Project menu/)
    const pick = page.waitForEvent('filechooser')
    await aim(/Insert into design/)
    await (await pick).setFiles('examples/artwork/Direction marker.svg')
    await wait(600)
    await click('Engrave')
    await field('SVG thickness').fill('0.8')
    await click('Engrave artwork')
  },
  split: async () => {
    await aim(/Measure/)
    await aim(/Section view/)
    await aim(/split-open/)
    await click('YZ')
    await input('Section position', 0)
    await click('Create 2 bodies')
  },
  variables: async () => {
    await menu(/Variables/)
    await click('Add variable')
    await field('Variable name 1').fill('pitch')
    await field('Expression 1').fill('15 mm')
    await click('Link dimension')
    await field('Dimension 1').selectOption('part:case:w')
    await field('Formula 1').fill('pitch * 7')
    await click('Apply changes')
  },
  offset: async () => {
    await onFace('Offset')
    await input('Offset distance', 4)
    await click('Create offset')
  },
  text: async () => {
    await onFace('Path')
    await aim(/Text/)
    await dot()
    await field('Text').fill('P8')
    await field('Text').blur()
    await wait(570)
    await click('Extrude or engrave this text')
    await field('Region operation').selectOption('cut')
    await input('Region height', 1)
    await page.locator('.region-bar .primary').click()
    await wait(410)
    const mark = await page.evaluate(
      () =>
        JSON.parse(localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))))[0]
          .features[1],
    )
    assert.equal(mark.outlines.filter((o) => o.kind === 'hole').length, 3)
  },
  ring: async () => {
    await onFace('Path')
    await aim(/Circle/)
    await dot(1)
    await dot(2)
    await dot(1)
    await dot(2)
    await aim(/Select/)
    const box = await page.locator('[data-area=closed]').first().boundingBox()
    await page.touchscreen.tap(box.x + box.width * 0.875, box.y + box.height * 0.5)
    await field('Region operation').selectOption('cut')
    await input('Handle dimension', 4)
  },
  spacing: async () => {
    const marker = (label) =>
      page
        .locator('[data-aim*="' + label + '"]')
        .first()
        .waitFor({ timeout: 4000 })
    await properties()
    await aim(/Hole spacing/)
    await marker('Center spacing')
    await field('Center spacing').fill('50 + 5')
    await field('Center spacing').press('Enter')
    await marker('Both diameters')
    await click('Hole A')
    await field('Both diameters').fill('1/4 in')
    await marker('Midpoint')
    await click('Midpoint')
    await marker('Apply spacing')
    await snap('spacing-apply')
    const arrow = await page.locator('[data-aim="=Apply spacing"] .lesson-arrow svg').boundingBox()
    const cancel = await button('Cancel').boundingBox()
    assert.ok(arrow.x >= cancel.x + cancel.width, 'Apply pointer covers Cancel')
    const dialog = page.locator('.dialog.spacing')
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await click('Apply spacing')
    await coach.locator('.coach-go').waitFor()
    await click('Undo')
    await page.locator('.coach[data-task="spacing"][data-checked=false]').waitFor()
    await click('Redo')
  },
}
const subset = process.argv
  .find((s) => s.startsWith('--only='))
  ?.slice(7)
  .split(',')
let failed = []
try {
  await page.goto(url + '?tutorial=learn')
  await button('Skill practice').waitFor({ timeout: 36000 })
  await click('Skill practice')
  for (const [key, run] of Object.entries(runs)) {
    if (subset && !subset.includes(key)) continue
    try {
      if (await page.locator('.dialog.learn').count()) {
        await click('Skill practice')
        await page.locator('.course-labs button').nth(Object.keys(runs).indexOf(key)).click()
      } else await page.goto(url + '?tutorial=' + key)
      await page.locator('.coach[data-task="' + key + '"][data-checked=false]').waitFor()
      await wait(760)
      await run()
      await page.locator('.coach[data-task="' + key + '"][data-checked=true]').waitFor({ timeout: 20000 })
      if (await page.locator('.lesson-anchor[data-aim*="Close sidebar"]:visible').count())
        await aim(/Close sidebar/)
      await snap(key)
      await coach.getByRole('button', { name: 'Finish', exact: true }).click()
      await page.locator('.dialog.learn').waitFor()
      console.log('PASS', key)
    } catch (e) {
      failed.push(key)
      console.log('FAIL', key, e.message.slice(0, 224))
      console.log((await page.locator('body').innerText()).slice(0, 310))
      console.log(
        await page
          .locator('.coach')
          .innerText()
          .catch(() => ''),
        await page
          .locator('.lesson-anchor')
          .getAttribute('data-aim', { timeout: 400 })
          .catch(() => ''),
      )
      await snap('failed-' + key)
      await page.goto('about:blank')
    }
  }
  assert.deepEqual(failed, [])
  assert.deepEqual(errors, [])
  console.log(engine, 'Interactive skill practice and completion checks passed.')
} finally {
  await browser.close()
}
