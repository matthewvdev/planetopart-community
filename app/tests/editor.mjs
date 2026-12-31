import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader'],
})
const url = process.argv[2] || pathToFileURL('standalone/index.html').href
const errors = []
async function open(mobile = false) {
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1360, height: 840 },
    isMobile: mobile,
    hasTouch: mobile,
    acceptDownloads: true,
  })
  page.on('pageerror', (err) => {
    errors.push(err.message)
    console.error(err)
  })
  page.on('console', (ev) => {
    if (ev.type() === 'error') console.warn(ev.text().slice(0, 300))
  })
  page.setDefaultTimeout(6500)
  await page.goto(url + '#editor')
  await page.locator('.arrow').waitFor({ state: 'visible' })
  return page
}
let page
const button = (name) => page.getByRole('button', { name, exact: true })
const tool = (name) => page.locator('nav').getByText(name, { exact: true })
const field = (name) => page.getByLabel(name, { exact: true })
const input = async (name, value) => {
  const b = field(name)
  await b.fill(String(value))
  await b.press('Enter')
}
const wait = async (ms = 410) => page.waitForTimeout(ms)
const state = async () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const snap = async (n) => {
  await wait()
  await page.screenshot({ path: '../' + n + '.png' })
}
const drag = async (x, y, dx, dy) => {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 5 })
  await page.mouse.up()
  await wait()
}
async function download(ext) {
  await page.locator('header .export').click()
  const format = page.locator('.format').filter({ hasText: ext }).first()
  const d = page.waitForEvent('download', { timeout: 22000 })
  await format.click()
  const file = await d
  const bytes = readFileSync(await file.path())
  console.log(file.suggestedFilename(), bytes.length)
  if (ext === 'STEP') assert.match(bytes.toString(), /MANIFOLD_SOLID_BREP/)
  if (ext === 'STL') assert.equal(bytes.readUInt32LE(80) * 50 + 84, bytes.length)
  if (ext === 'DXF') assert.match(bytes.toString(), /CIRCLE/)
  return bytes
}
try {
  page = await open()
  await snap('desktop')
  await download('STEP')
  await download('DXF')
  await download('STL')
  const project = await download('PlaneToPart project')
  assert.equal(JSON.parse(project).features.length, 5)
  await button('New design').click()
  await wait()
  await button('Square').click()
  await drag(430, 345, 205, 138)
  let f = (await state()).features[0]
  assert.ok(f && f.d === f.w && !f.h)
  await snap('sketch')
  let handle = await page.locator('.arrow').boundingBox()
  await drag(handle.x + 22, handle.y + 28, 0, -90)
  assert.ok((await state()).features[0].h > 0)
  await input('Height', f.w)
  await tool('Chamfer').click()
  await input('Distance', 3)
  await field('Edges').selectOption('both')
  assert.equal((await state()).features[0].size, 3)
  await snap('cube')
  await tool('Circle').click()
  // Explicitly start a separate body rather than drawing on the selected top.
  await field('Draw on plane').selectOption('xy')
  await wait()
  await drag(574, 380, 70, 0)
  await input('Height', f.w + 10)
  await tool('Combine').click()
  await snap('boolean')
  for (const choice of ['Union', 'Intersect', 'Subtract']) {
    await button(choice).click()
    await wait(200)
  }
  await button('Apply').click()
  assert.equal((await state()).combines[0].op, 'cut')
  await snap('cut')
  await page.keyboard.press('Meta+z')
  assert.equal((await state()).combines, undefined)
  await page.keyboard.press('Meta+Shift+z')
  assert.equal((await state()).combines[0].op, 'cut')
  await page.reload()
  await page.locator('.arrow').waitFor({ state: 'visible' })
  assert.equal((await state()).combines[0].op, 'cut')
  await download('STEP')
  await button('New design').click()
  await tool('Polyline').click()
  await field('Draw on plane').selectOption('xz')
  await wait()
  for (const [x, y] of [
    [330, 470],
    [480, 470],
    [520, 380],
    [380, 330],
  ])
    await page.mouse.click(x, y)
  await button('Close loop').click()
  await wait()
  await input('Height', 25)
  assert.equal((await state()).features[0].plane, 'xz')
  await snap('polygon')
  await tool('Revolve').click()
  await page.locator('.context .primary').click()
  await wait()
  await download('STEP')
  console.log('desktop passed')
  await page.close()
  page = await open(true)
  await snap('phone')
  await page.locator('header .export').tap()
  const box = await page.locator('.dialog.export').boundingBox()
  assert.ok(box.width > 300)
  await snap('phone-export')
  const mobileDownload = page.waitForEvent('download')
  await page.locator('.dialog.export .format').filter({ hasText: 'STL' }).first().tap()
  const mobileSTL = readFileSync(await (await mobileDownload).path())
  assert.equal(mobileSTL.readUInt32LE(80) * 50 + 84, mobileSTL.length)
  await wait()
  await field('Project menu').tap()
  await button('New design').tap()
  await wait()
  await page.touchscreen.tap(105, 285)
  await page.touchscreen.tap(262, 420)
  await wait()
  await input('Tool amount', 28)
  await snap('phone-extrude')
  assert.equal((await state()).features[0].h, 28)
  await tool('Fillet').tap()
  await input('Tool amount', 2)
  assert.equal((await state()).features[0].finish, 'fillet')
  await page.locator('header .mobile[title="Items and properties"]').tap()
  await input('Width', 55)
  assert.equal((await state()).features[0].w, 55)
  assert.deepEqual(errors, [])
  console.log('phone passed')
} catch (err) {
  console.log((await page?.locator('body').innerText())?.slice(-650))
  await page?.screenshot({ path: '../failure.png' })
  throw err
} finally {
  await browser.close()
}
