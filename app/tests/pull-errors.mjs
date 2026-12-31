// Validate a real destructive cut on a fresh in-browser project. The saved
// design and undo stack must survive a drag that would leave nothing behind.
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1160, height: 806 } })
const url = process.argv[2] || pathToFileURL('standalone/index.html').href
const wait = (ms = 370) => page.waitForTimeout(ms)
const shot = async (name) => {
  if (process.env.PTP_TEST_SHOTS)
    await page.screenshot({ path: process.env.PTP_TEST_SHOTS + '/' + name + '.png' })
}
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const saved = () =>
  page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))
    return JSON.parse(localStorage.getItem(key))[0]
  })
page.setDefaultTimeout(14000)
try {
  await page.goto(url + '#editor')
  await page.locator('.arrow').waitFor()
  await wait()
  const original = await saved()
  const plate = { ...original.features[0], h: 15, radius: 0, size: 0 }
  const cutter = {
    ...plate,
    id: 'testcut',
    body: plate.id,
    op: 'cut',
    name: 'Top cut',
    w: 130,
    d: 90,
    z: 10,
    h: 5,
    support: plate.id,
    through: false,
  }
  const fixture = {
    ...original,
    id: 'pulltest1',
    name: 'Pocket depth',
    selected: cutter.id,
    features: [plate, cutter],
    modified: Date.now() + 1,
  }
  await page.evaluate((f) => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))
    localStorage.setItem(key, JSON.stringify([f, ...JSON.parse(localStorage.getItem(key))]))
    localStorage.setItem(key + '.active', f.id)
  }, fixture)
  await page.reload()
  await page.locator('.arrow').waitFor()
  await wait()
  const before = await saved()
  assert.equal(before.id, fixture.id)
  const input = page.getByLabel('Handle dimension', { exact: true })
  const undo = page.getByRole('button', { name: 'Undo', exact: true })
  assert.equal(await input.inputValue(), '5')
  assert.ok(await undo.isDisabled())
  const { x, y, width, height } = await page.locator('.arrow').boundingBox()
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width / 2, y + height / 2 + 85, { steps: 12 })
  await wait()
  assert.ok(Number(await input.inputValue()) > 15)
  await page.mouse.up()
  await wait()
  const warning = page.locator('.feedback[role=alert]')
  await warning.waitFor()
  assert.match(await warning.innerText(), /remove the entire body.*Kept 5 mm.*smaller/i)
  assert.equal(await input.inputValue(), '5')
  assert.ok(await undo.isDisabled())
  assert.deepEqual(await saved(), before)
  await shot('impossible-cut')
  // A subsequent legal change clears the warning and commits exactly once.
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + width / 2, y + height / 2 + 10, { steps: 5 })
  await page.mouse.up()
  await wait()
  assert.equal(await warning.count(), 0)
  const next = (await saved()).features[1].h
  assert.ok(next > 5 && next < 15)
  await undo.click()
  await wait()
  assert.deepEqual((await saved()).features, before.features)
  assert.ok(await undo.isDisabled())
  assert.deepEqual(errors, [])
  console.log(
    'Rejected cut explained, original geometry, save and Undo preserved. Retried successfully at ' +
      next +
      ' mm.',
  )
} catch (e) {
  await shot('cut-error')
  console.log((await page.locator('body').innerText()).slice(0, 449))
  throw e
} finally {
  await browser.close()
}
