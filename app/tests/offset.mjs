import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, hasTouch: true })
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const wait = () => page.waitForTimeout(380)
page.setDefaultTimeout(6000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await wait()
  await page.mouse.click(330, 280)
  await page.mouse.click(700, 600)
  await wait()
  await page.keyboard.type('25')
  await page.keyboard.press('Enter')
  await click('Item actions')
  await click('Offset profile')
  await field('Offset distance').fill('500')
  await field('Offset distance').press('Enter')
  await page.getByRole('alert').waitFor()
  assert.ok(await page.getByRole('button', { name: 'Create offset' }).isDisabled())
  await field('Offset distance').fill('4')
  await field('Offset distance').press('Enter')
  await page.screenshot({ path: '../offset.png' })
  await click('Create offset')
  await wait()
  const [body, inner] = (await state()).features
  assert.deepEqual([inner.z, inner.w, inner.d, inner.support], [25, body.w - 8, body.d - 8, body.id])
  await page.keyboard.type('-20')
  await page.keyboard.press('Enter')
  await wait()
  assert.equal((await state()).features[1].op, 'cut')
  assert.equal((await state()).features[1].z, 5)
  await click('Measure')
  await wait()
  const volume = parseFloat(await page.locator('button.volume').innerText())
  assert.ok(Math.abs(volume - (body.w * body.d * 25 - inner.w * inner.d * 20) / 1000) < 0.001)
  assert.deepEqual(errors, [])
  console.log('offset preview, collapse guard, new sketch and supported pocket with uniform walls passed')
} catch (err) {
  console.log((await page.locator('body').innerText()).slice(-650))
  await page.screenshot({ path: '../offset-error.png' })
  throw err
} finally {
  await browser.close()
}
