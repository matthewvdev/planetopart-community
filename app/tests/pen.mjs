import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })
const cdp = await page.context().newCDPSession(page)
const pen = (type, x, y) =>
  cdp.send('Input.dispatchMouseEvent', {
    type,
    x,
    y,
    button: 'left',
    pointerType: 'pen',
    buttons: type === 'mouseReleased' ? 0 : 1,
    clickCount: 1,
    force: 0.5,
  })
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).tap()
const field = (name) => page.getByLabel(name, { exact: true })
const sleep = () => page.waitForTimeout(380)
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
page.setDefaultTimeout(6200)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await page.locator('header .add').tap()
  await sleep()
  await page.locator('.keep').tap()
  await pen('mousePressed', 225, 332)
  await pen('mouseMoved', 410, 520)
  await page.touchscreen.tap(700, 755)
  await pen('mouseMoved', 580, 690)
  await pen('mouseReleased', 580, 690)
  await sleep()
  const old = (await state()).features
  assert.equal(old.length, 1)
  const cube = await page.locator('#cube').innerHTML()
  await page.touchscreen.tap(450, 460)
  await page.touchscreen.tap(610, 630)
  assert.equal((await state()).features.length, 1)
  const finger = (type, x, y) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 10 }] })
  await finger('touchStart', 250, 590)
  await finger('touchMove', 400, 730)
  await finger('touchEnd')
  await sleep()
  assert.notEqual(await page.locator('#cube').innerHTML(), cube)
  assert.equal((await state()).features.length, 1)
  await page.locator('[title="Grid and snapping"]').tap()
  await field('Touch input').selectOption('all')
  await click('Close')
  await page.touchscreen.tap(438, 370)
  await page.touchscreen.tap(610, 630)
  await sleep()
  assert.equal((await state()).features.length, 2)
  for (const [width, height] of [
    [390, 844],
    [320, 640],
    [844, 390],
    [820, 1180],
  ]) {
    await page.setViewportSize({ width, height })
    await sleep()
    const info = await page.evaluate(() =>
      [...document.querySelectorAll('header button,footer button,.home')]
        .map((el) => [el.title, ...['x', 'width', 'height'].map((k) => el.getBoundingClientRect()[k])])
        .filter((a) => a[2]),
    )
    for (const [name, x, w, h] of info) {
      assert.ok(x >= 0 && x + w <= width + 0.5 && h >= 44, name + ' ' + JSON.stringify([x, w, h, width]))
      if (name !== '') assert.ok(w >= 44 || name === 'Design library', name + ' ' + w)
    }
    await page.screenshot({ path: '../touch-' + width + '.png' })
  }
  await page.reload()
  await sleep()
  assert.equal(await page.evaluate(() => localStorage.getItem('planetopart.penMode')), 'all')
  assert.deepEqual(errors, [])
  console.log('pen, simultaneous touch rejection, finger orbit, drawing override and 4 touch sizes passed')
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-500), errors)
  await page.screenshot({ path: '../pen-error.png' })
  throw e
} finally {
  await browser.close()
}
