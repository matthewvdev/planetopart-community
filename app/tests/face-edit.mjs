import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const page = await browser.newPage({
  viewport: { width: 1280, height: 840 },
  hasTouch: true,
  acceptDownloads: true,
})
const wait = (n = 425) => page.waitForTimeout(n)
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const tap = (x, y) => page.touchscreen.tap(x, y)
const snap = (tag) => page.screenshot({ path: '../' + engine + '-press-' + tag + '.png' })
const errors = []
page.setDefaultTimeout(12000)
page.on('pageerror', (e) => errors.push(e.message))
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
const m = page.mouse
const valid = () => page.locator('.form-tools[data-valid=true]').waitFor()
const opened = () => page.locator('.form-tools[data-ready=true]').waitFor()
const preview = async (size) => {
  await entry('Face distance', size)
  await valid()
}
const apply = async () => {
  await click('Apply face operation')
  await page.locator('.form-tools').waitFor({ state: 'detached' })
  await wait()
}
const drag = async (point, dy) => {
  await m.move(...point)
  await m.down()
  await m.move(point[0], point[1] + dy, { steps: 6 })
  await m.up()
  await wait()
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await wait()
  await tap(320, 270)
  await tap(720, 600)
  await wait()
  await entry('Tool amount', 30)
  await click('Select')
  await wait()
  await tap(530, 287)
  await click('Press pull or shell')
  await opened()
  const grip = page.locator('#surface-grip')
  const b = await grip.boundingBox()
  await drag([b.x + b.width / 2, b.y + b.height / 2], -34)
  await valid()
  assert.ok(Number(await field('Face distance').inputValue()) > 0)
  await snap('raised')
  await entry('Face distance', -45)
  await page
    .locator('.feedback')
    .filter({ hasText: /closed|shorter/ })
    .waitFor()
  assert.equal(await page.getByRole('button', { name: 'Apply face operation' }).isDisabled(), true)
  await preview('5+3')
  await apply()
  const start = await project()
  assert.equal(start.features.length, 2)
  const [source, edit] = start.features
  assert.ok(source.hidden)
  assert.equal(edit.faceOperation.kind, 'press')
  assert.equal(edit.faceOperation.size, 8)
  assert.equal(edit.h, 38)
  assert.ok((await download('STEP')).length > 1000)
  await page.reload()
  await click('Edit face operation')
  await valid()
  assert.equal(await field('Face distance').inputValue(), '8')
  await preview(-5)
  await apply()
  const next = await project()
  assert.equal(next.features.length, 2)
  assert.equal(next.features[1].id, edit.id)
  assert.equal(next.features[1].h, 25)
  assert.equal(next.features[1].z, 0)
  await click('Home view')
  await wait()
  await m.click(530, 314)
  await page.getByRole('button', { name: 'Press pull or shell' }).waitFor()
  await drag([530, 314], -24)
  await valid()
  await page.keyboard.press('Escape')
  await wait()
  await click('Press pull or shell')
  await click('Shell from face')
  await preview(3)
  await snap('shell')
  for (const [width, height] of [
    [320, 568],
    [844, 390],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await wait()
    await snap('phone-' + width)
    for (const btn of await page.locator('.form-tools button,.form-tools input').all()) {
      assert.ok(
        await btn.evaluate((el) => {
          const b = el.getBoundingClientRect()
          return el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
        }),
      )
    }
  }
  await apply()
  await page.setViewportSize({ width: 1280, height: 840 })
  await wait()
  const shelled = await project()
  assert.equal(shelled.features.length, 3)
  assert.equal(shelled.features[2].faceOperation.kind, 'shell')
  assert.equal(shelled.features[2].faceOperation.size, 3)
  assert.ok((await download('STEP')).length > 1000)
  await click('Measure')
  await wait()
  const actual = Number.parseFloat(await page.locator('button.volume').innerText())
  assert.ok(Math.abs(actual - (85 * 70 * 25 - 79 * 64 * 22) / 1000) < 0.01, 'Unexpected shell volume ' + actual)
  await page.keyboard.press('Escape')
  await click('Undo')
  await wait()
  assert.equal((await project()).features.length, 2)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'Press/pull, invalid cut, typed revision, STEP, reopen, direct body drag, shell thickness on mobile, volume, cancel and undo passed',
  )
} catch (error) {
  console.log((await page.locator('body').innerText()).slice(-680), errors)
  await snap('error')
  throw error
} finally {
  await browser.close()
}
