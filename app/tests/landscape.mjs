import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({
  viewport: { width: 1360, height: 880 },
  hasTouch: true,
  acceptDownloads: true,
})
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const field = (name) => page.getByLabel(name, { exact: true })
const wait = () => page.waitForTimeout(500)
const edit = async (name, value) => {
  await field(name).fill(String(value))
  await field(name).press('Enter')
}
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(9700)
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await field('Project menu').click()
  const choose = page.waitForEvent('filechooser')
  await click('Open file')
  await (await choose).setFiles('examples/files/01-Overlap.planetopart')
  await wait()
  await click('Edit operation 1')
  for (const [width, height] of [
    [844, 390],
    [667, 375],
    [740, 360],
  ]) {
    await page.setViewportSize({ width, height })
    await wait()
    const p = await page.locator('.combine-panel').boundingBox()
    assert.ok(p.x + p.width < width / 2, JSON.stringify(p))
    await button('Subtract').tap()
    await wait()
    await page.screenshot({ path: '../combine-' + width + '.png' })
    await button('Union').tap()
    await button('Intersect').tap()
  }
  await button('Union').tap()
  await button('Update').tap()
  await wait()
  assert.deepEqual(errors, [])
  const d = await page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
  assert.equal(d.combines[0].op, 'join')
  console.log('Combine stays beside the model on landscape phones and can apply a new operation')
} finally {
  await browser.close()
}
