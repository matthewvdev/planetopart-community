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
  for (const plane of ['xz', 'yz']) {
    await click('New design')
    await field('Draw on plane').selectOption(plane)
    await wait()
    await page.mouse.click(310, 300)
    await page.mouse.click(720, 595)
    await wait()
    const points = await page.locator('.arrow svg').evaluate((svg) => {
      const m = svg.getScreenCTM()
      return [78, 10].map((y) => {
        const p = new DOMPoint(22, y).matrixTransform(m)
        return [p.x, p.y]
      })
    })
    const [[x, y], [tx, ty]] = points
    const dx = tx - x,
      dy = ty - y
    console.log(plane, points)
    assert.ok(Math.abs(dx) > 20)
    await page.mouse.move(x + dx * 0.65, y + dy * 0.65)
    await page.mouse.down()
    await page.mouse.move(x + dx * 1.65, y + dy * 1.65, { steps: 6 })
    await page.mouse.up()
    await wait()
    const state = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0].features[0])
    const f = await state()
    assert.equal(f.plane, plane)
    assert.ok(f.h > 5)
    await click('Shell')
    await wait()
    assert.ok((await state()).shell.wall > 0)
    await page.screenshot({ path: '../pull-' + plane + '.png' })
  }
  assert.deepEqual(errors, [])
  console.log('Both side-plane pull handles and shell passed')
} finally {
  await browser.close()
}
