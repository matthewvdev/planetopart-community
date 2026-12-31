import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
page.setDefaultTimeout(6000)
const field = (name) => page.getByLabel(name, { exact: true })
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const edit = async (name, n) => {
  const input = field(name)
  await input.fill('' + n)
  await input.press('Enter')
}
const drag = async (x, y, endX, endY) => {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(endX, endY, { steps: 4 })
  await page.mouse.up()
  await page.waitForTimeout(350)
}
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const wait = () => page.waitForTimeout(500)
try {
  await page.goto((process.argv[2] || pathToFileURL('standalone/index.html').href) + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await click('Stay in 2D')
  await drag(424, 310, 730, 624)
  await click('Circle')
  await wait()
  await drag(580, 454, 650, 454)
  await click('Combine')
  await wait()
  await page.screenshot({ path: '../two-shape.png' })
  await click('Apply')
  assert.equal((await state()).combines[0].op, 'cut')
  await edit('Height', '1 1/2 in')
  await wait()
  const doc = await state()
  assert.equal(doc.features[0].h, 38.1)
  assert.equal(doc.features[1].h, 38.1)
  await click('Measure')
  await wait()
  const volume = await page.locator('button.volume').innerText()
  const [a, b] = doc.features
  assert.ok(Math.abs(parseFloat(volume) - ((a.w * a.d - (Math.PI * b.w * b.w) / 4) * a.h) / 1000) < 0.12)
  await page.keyboard.press('Escape')
  await click('New design')
  await click('Stay in 2D')
  await drag(450, 300, 770, 610)
  await edit('Height', 20)
  await click('Circle')
  await field('Draw on plane').selectOption({ label: 'On Rectangle 1' })
  await wait()
  await drag(610, 465, 665, 465)
  await field('Extrusion type').selectOption('cut')
  await edit('Cut depth', 5)
  await wait()
  assert.equal((await state()).features[1].z, 15)
  await field('Through all').check()
  await wait()
  await click('Measure')
  await wait()
  const vol = parseFloat(await page.locator('button.volume').innerText())
  const [c, d] = (await state()).features
  assert.ok(Math.abs(vol - ((c.w * c.d - (Math.PI * d.w * d.w) / 4) * c.h) / 1000) < 0.1)
  console.log(
    'overlapping sketches, synchronized extrusion, mixed units, supported cut, through all, measured volume passed',
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-600))
  await page.screenshot({ path: '../overlap-error.png' })
  throw e
} finally {
  await browser.close()
}
