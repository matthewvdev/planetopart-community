import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const page = await browser.newPage({
  viewport: { width: 1360, height: 890 },
  acceptDownloads: true,
  hasTouch: true,
})
const key = 'planetopart.designs.v1'
const state = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0], key)
const button = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.getByLabel(name, { exact: true })
const wait = (n = 390) => page.waitForTimeout(n)
const errors = []
const get = process.argv[3] || pathToFileURL('standalone/index.html').href
const live = get.startsWith('https')
const shot = async (name) => {
  await wait(480)
  await page.screenshot({ path: '../' + engine + '-bearing-' + (live ? 'live-' : '') + name + '.png' })
}
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(36000)
const setHeight = async (what, n) => {
  await button(what).click()
  const height = field('Height')
  await height.fill(String(n))
  await height.press('Enter')
  await wait()
  const doc = await state()
  assert.equal(doc.features.find((f) => f.name === what).h, n)
  const [plate, collar, bore, holes, seats] = doc.features
  assert.equal(collar.z, plate.h)
  assert.equal(seats.z, plate.h - 5)
  assert.equal(bore.through, true)
  assert.equal(holes.through, true)
  assert.ok(!seats.through)
}
try {
  const response = await page.goto(get + '#editor')
  if (live) assert.equal(response.status(), 200)
  await page.locator('.arrow').waitFor()
  const start = await state()
  assert.equal(start.features[2].through, true)
  assert.equal(start.features[3].through, true)
  assert.ok(!start.features[4].through)
  for (const n of [27, 47, 62]) await setHeight('Base plate', n)
  await page.locator('button.entry').filter({ hasText: 'Mounting holes' }).click()
  assert.ok(await field('Through all').isChecked())
  await button('Center bore').click()
  assert.ok(await field('Through all').isChecked())
  await page.locator('button.entry').filter({ hasText: 'Counterbores' }).click()
  assert.ok(!(await field('Through all').isChecked()))
  await page.keyboard.press('Escape')
  await page.keyboard.press('f')
  await shot('62')
  await setHeight('Raised collar', 45)
  await setHeight('Base plate', 85)
  await page.reload()
  await page.locator('.arrow').waitFor()
  assert.equal((await state()).features[0].h, 85)
  assert.equal((await state()).id, start.id)
  await page.keyboard.press('Escape')
  await page.keyboard.press('f')
  await shot('85')
  await page.locator('header .export').click()
  const request = page.waitForEvent('download', { timeout: 90000 })
  await page.locator('.format').filter({ hasText: 'STEP' }).first().click()
  const data = readFileSync(await (await request).path(), 'utf8')
  assert.match(data, /MANIFOLD_SOLID_BREP/)
  await page.locator('.dialog.export').waitFor({ state: 'detached' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.keyboard.press('f')
  await shot('phone')
  assert.deepEqual(errors, [])
  console.log(
    engine,
    '27, 47, 62, 85 mm base and 45 mm collar, five open holes, five mm seat depth, reload, phone and STEP passed',
  )
} catch (e) {
  await shot('error')
  console.log((await page.locator('body').innerText()).slice(-510))
  throw e
} finally {
  await browser.close()
}
