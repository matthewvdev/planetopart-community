import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const context = await browser.newContext({
  viewport: { width: 1280, height: 840 },
  hasTouch: true,
  acceptDownloads: true,
})
const page = await context.newPage()
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const wait = () => page.waitForTimeout(400)
const set = async (name, value) => {
  await field(name).fill(String(value))
  await field(name).press('Enter')
  await wait()
}
const amount = async (n) => {
  await page.keyboard.type(String(n))
  await page.keyboard.press('Enter')
  await wait()
}
const near = (a, b, tol, why = '') => assert.ok(Math.abs(a - b) <= tol, why + ' ' + a + ' should be ' + b)
/** Where a point of the model is on the screen, with the camera the view uses. */
const position = async () => {
  if (
    !(await field('Rotation')
      .isVisible()
      .catch(() => false))
  )
    await page.locator('summary').filter({ hasText: 'Position' }).first().click()
  await wait()
}
page.setDefaultTimeout(6500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()

  // A turned box. Its wall looks nowhere along X or Y.
  await click('New design')
  await wait()
  await page.touchscreen.tap(320, 270)
  await page.touchscreen.tap(720, 600)
  await wait()
  await amount(30)
  await set('Width', 80)
  await set('Depth', 50)
  await position()
  await set('Rotation', 30)
  await click('Select')
  await page.mouse.click(250, 740)
  await wait()
  const front = await page.locator('canvas').first().boundingBox()
  const middle = [front.x + front.width / 2 - 20, front.y + front.height / 2 + 30]
  await page.mouse.click(...middle)
  await wait()
  await click('Circle on face')
  await wait()
  assert.match(await field('Draw on plane').inputValue(), /face/)
  await page.mouse.move(520, 400)
  await page.mouse.down()
  await page.mouse.move(540, 400, { steps: 6 })
  await page.mouse.up()
  await wait()
  await amount(12)
  let [box, boss] = (await state()).features
  assert.equal(boss.plane, '@-60,90')
  assert.equal(boss.on.key, '-y')
  assert.equal(boss.op, 'join')
  assert.equal(boss.h, 12)
  await page.screenshot({ path: '../slope-boss.png' })

  // Turning the part takes the boss along, to the same place on the same wall.
  await click('Select')
  await page.getByRole('button', { name: box.name, exact: true }).click()
  await position()
  await set('Rotation', 75)
  const turned = (await state()).features[1]
  assert.equal(turned.plane, '@-15,90')
  assert.equal(turned.on.key, '-y')
  await set('Rotation', 30)
  const back = (await state()).features[1]
  assert.equal(back.plane, boss.plane)
  for (const k of ['x', 'y', 'z']) near(back[k], boss[k], 1e-6, k)

  // Tilt the whole part. Exact volume before and after.
  const volume = async () => {
    await page.locator('header .export').click()
    const download = page.waitForEvent('download', { timeout: 60000 })
    await page.locator('.format').filter({ hasText: 'STL' }).first().click()
    const data = readFileSync(await (await download).path())
    let sum = 0
    for (let i = 0; i < data.readUInt32LE(80); i++) {
      const [a, b, c] = [0, 1, 2].map((k) =>
        [0, 1, 2].map((j) => data.readFloatLE(96 + 50 * i + 12 * k + 4 * j)),
      )
      sum +=
        (a[0] * (b[1] * c[2] - b[2] * c[1]) -
          a[1] * (b[0] * c[2] - b[2] * c[0]) +
          a[2] * (b[0] * c[1] - b[1] * c[0])) /
        6
    }
    await wait()
    return sum
  }
  const flat = await volume()
  await click('Move')
  await click('By value')
  await field('Turn around').selectOption('x')
  await set('Turn by', 25)
  await click('Move 1 body')
  await wait()
  near(await volume(), flat, 0.5, 'volume')
  assert.equal((await state()).features[0].plane, '@-90,25')
  await click('Finish tool')
  await wait()
  await position()
  assert.equal(await field('Sketch plane').locator('option:checked').innerText(), 'Sloped 25°')
  await page.screenshot({ path: '../slope-tilted.png' })
  await page.reload()
  await page.locator('canvas').first().waitFor()
  await page.waitForTimeout(1200)
  assert.equal((await state()).features[1].on.key, '-y')
  assert.equal((await state()).features[0].plane, '@-90,25')

  // On a phone: a drafted block, a pocket and a hole in its leaning side.
  await page.setViewportSize({ width: 390, height: 844 })
  await wait()
  await click('Start a new design')
  await wait()
  await page.touchscreen.tap(120, 300)
  await page.touchscreen.tap(290, 470)
  await wait()
  await amount(40)
  await click('Items and properties')
  await wait()
  await set('Draft angle', 12)
  await page.keyboard.press('Escape')
  await wait()
  await click('Select')
  await wait()
  const canvas = await page.locator('canvas').first().boundingBox()
  await page.touchscreen.tap(canvas.x + canvas.width / 2 - 45, canvas.y + canvas.height / 2 - 20)
  await wait()
  await page.screenshot({ path: '../slope-phone.png' })
  await click('Hole on face')
  await wait()
  await page.touchscreen.tap(195, 190)
  await wait()
  await click('Cut hole')
  await wait()
  await page.screenshot({ path: '../slope-hole-phone.png' })
  const [block, hole] = (await state()).features
  assert.equal(block.draft, 12)
  assert.match(hole.plane, /^@-?\d+,78$/)
  assert.ok(hole.through && hole.on)
  await page.screenshot({ path: '../slope-hole-phone.png' })

  // Press a leaning side, turn the finished part, and change the distance where it stands now.
  await page.setViewportSize({ width: 1280, height: 840 })
  await wait()
  await click('New design')
  await wait()
  await page.touchscreen.tap(320, 270)
  await page.touchscreen.tap(720, 600)
  await wait()
  await amount(40)
  await set('Draft angle', 12)
  await click('Select')
  await page.mouse.click(250, 740)
  await wait()
  await page.mouse.click(front.x + front.width / 2 - 90, front.y + front.height / 2 + 60)
  await wait()
  await click('Press pull or shell')
  await page.locator('.form-tools[data-ready=true]').waitFor()
  await set('Face distance', 6)
  await page.locator('.form-tools[data-valid=true]').waitFor()
  await page.screenshot({ path: '../slope-press.png' })
  await click('Apply face operation')
  await page.locator('.form-tools').waitFor({ state: 'detached' })
  await wait()
  const pressed = await volume()
  await click('Move')
  await click('By value')
  await field('Turn around').selectOption('y')
  await set('Turn by', 20)
  await click('Move 1 body')
  await wait()
  near(await volume(), pressed, 1, 'pressed and turned')
  await click('Finish tool')
  await wait()
  await click('Edit face operation')
  await page.locator('.form-tools[data-valid=true]').waitFor()
  await page.screenshot({ path: '../slope-press-turned.png' })
  await set('Face distance', -6)
  await page.locator('.form-tools[data-valid=true]').waitFor()
  await click('Apply face operation')
  await page.locator('.form-tools').waitFor({ state: 'detached' })
  await wait()
  const deeper = await volume()
  assert.ok(deeper < pressed - 1000, 'pushed in instead of pulled out')
  // A finished part is saved with its STEP data, so read the project file.
  await page.locator('header .export').click()
  const saved = page.waitForEvent('download')
  await page.locator('.format').filter({ hasText: 'PlaneToPart project' }).first().click()
  const done = JSON.parse(readFileSync(await (await saved).path())).features.at(-1)
  assert.equal(done.faceOperation.size, -6)
  assert.match(done.plane, /^@/)
  assert.deepEqual(errors, [])
  console.log(
    'sketches on turned and leaning walls, turning and tilting a part, holes in a slope on a phone, pressing a slope passed',
  )
} finally {
  await browser.close()
}
