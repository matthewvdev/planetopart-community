import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
// Draw a 60 x 40 outline, a hole and a second rectangle by typing their sizes.
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 840 } })
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const wait = () => page.waitForTimeout(260)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(6500)
const curves = () =>
  page.evaluate(() => {
    const id = localStorage.getItem('planetopart.designs.v1.active')
    const doc = JSON.parse(localStorage.getItem('planetopart.designs.v1')).find((d) => d.id === id)
    return doc.paths.at(-1).curves.map((c) => (c.kind === 'line' ? [...c.a, ...c.b] : [...c.c, c.r]))
  })
const type = async (text) => {
  for (const k of text) await page.keyboard.press(k)
  await page.keyboard.press('Enter')
  await wait()
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await click('New design')
  await wait()
  await page.keyboard.press('a')
  await wait()
  await page.mouse.click(300, 560)
  await page.mouse.move(520, 566, { steps: 3 })
  await type('60')
  const [first] = await curves()
  assert.ok(Math.abs(first[2] - first[0] - 60) < 1e-6 && first[1] === first[3])
  // Upwards from the end of the first line, a few pixels beside it.
  const scale = await page.evaluate(
    () => document.querySelectorAll('[data-guide=wire] polyline')[0].getBoundingClientRect().width / 60,
  )
  const x = 300 + 60 * scale
  await page.mouse.move(x - 9, 400, { steps: 3 })
  await type('40')
  await page.mouse.move(320, 560 - 40 * scale + 5, { steps: 3 })
  await type('60')
  await page.mouse.click(300, 560)
  await wait()
  const box = await curves()
  assert.equal(box.length, 4)
  for (const [x0, y0, x1, y1] of box) assert.ok(Math.abs(x0 - x1) < 1e-6 || Math.abs(y0 - y1) < 1e-6)
  assert.deepEqual(
    box.map(([x0, y0, x1, y1]) => Math.round(Math.hypot(x1 - x0, y1 - y0) * 1e4) / 1e4),
    [60, 40, 60, 40],
  )
  await click('Circle')
  await page.mouse.move(420, 470)
  await page.mouse.down()
  await page.mouse.move(445, 470, { steps: 3 })
  await page.mouse.up()
  await wait()
  // A number right after drawing goes to the size of what was drawn.
  await type('25')
  assert.equal((await curves())[4][2], 12.5)
  await click('Rectangle')
  await page.mouse.click(700, 300)
  await page.mouse.move(760, 340, { steps: 3 })
  await type('30x20')
  const all = await curves()
  assert.equal(all.length, 9)
  const xs = all.slice(5).flatMap((c) => [c[0], c[2]]),
    ys = all.slice(5).flatMap((c) => [c[1], c[3]])
  assert.deepEqual([Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)], [30, 20])
  // One undo takes back the whole rectangle with its sizes.
  await page.keyboard.press('Control+z')
  await wait()
  assert.equal((await curves()).length, 5)
  await page.screenshot({ path: '../typed-size.png' })
  assert.deepEqual(errors, [])
  console.log('typed sizes ok')
} finally {
  await browser.close()
}
