import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

// Defaults to the local standalone file and installed Chrome. Optional
// engines test the same selection workflow using Playwright's browser builds.
const engine = process.argv[2] || 'chrome'
assert.ok(['chrome', 'webkit', 'firefox'].includes(engine))
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const prefix = engine === 'chrome' ? '../' : '../' + engine + '-'
const page = await browser.newPage({ viewport: { width: 1360, height: 840 }, hasTouch: true })
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const field = (name) => page.getByLabel(name, { exact: true })
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const wait = () => page.waitForTimeout(400)
const tap = (x, y) => page.touchscreen.tap(x, y)
const selected = async (level, name) => {
  const tools = page.locator('[data-selection]')
  if (!level) {
    await tools.waitFor({ state: 'detached' })
    return
  }
  await page.locator('[data-selection=' + level + ']').waitFor()
  if (name) assert.ok((await tools.textContent()).includes(name), await tools.textContent())
}
// Sample the actual WebGL render, including faces that belong to a solid's cutters.
const pixel = async (x, y) => {
  const [r, g, b, a] = await page.locator('canvas').evaluate(
    (c, [x, y]) => {
      const rect = c.getBoundingClientRect(),
        ctx = document.createElement('canvas').getContext('2d')
      const u = ((x - rect.x) * c.width) / rect.width,
        v = ((y - rect.y) * c.height) / rect.height
      ctx.drawImage(c, Math.floor(u), Math.floor(v), 1, 1, 0, 0, 1, 1)
      return [...ctx.getImageData(0, 0, 1, 1).data]
    },
    [x, y],
  )
  assert.ok(a > 0)
  return [r, g, b, a]
}
const blue = async (x, y, expected) => {
  const [r, g, b, a] = await pixel(x, y)
  assert.equal(b - r > 84, expected, 'pixel at ' + [x, y] + ' has color ' + [r, g, b, a])
}
const drag = async (x, y, dx, dy) => {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 7 })
  await page.mouse.up()
  await wait()
}
const errors = []
page.setDefaultTimeout(8000)
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await wait()
  const steel = await pixel(540, 450)
  await page.mouse.move(570, 460)
  await wait()
  await selected(null)
  assert.notDeepEqual(await pixel(540, 450), steel)
  await page.mouse.move(1100, 120)
  await wait()
  assert.deepEqual(await pixel(540, 450), steel)
  await page.mouse.click(670, 350)
  await selected('face', 'Top of Raised collar')
  await wait()
  await blue(670, 350, true)
  await blue(540, 450, false)
  await blue(390, 400, false)
  await page.screenshot({ path: prefix + 'picked-face.png' })
  await page.waitForTimeout(510)
  await page.mouse.click(475, 345)
  await selected('body', 'Base plate')
  await wait()
  await blue(670, 350, true)
  await blue(540, 450, true)
  await blue(390, 400, true)
  await blue(540, 345, true)
  assert.equal(await page.locator('.arrow:visible').count(), 0)
  assert.ok((await page.locator('.body-info').textContent()).includes('33 mm'))
  await page.screenshot({ path: prefix + 'picked-body.png' })
  await page.mouse.click(570, 460)
  await selected('face', 'Curved face')
  await wait()
  await blue(540, 450, true)
  await blue(670, 350, false)
  await blue(540, 345, false)
  await click('Select body')
  await selected('body', 'Base plate')
  await click('Move body')
  assert.equal(await field('Move scope').inputValue(), 'body')
  await page.keyboard.press('Escape')
  await page.mouse.click(180, 582)
  await selected(null)
  await page.mouse.dblclick(541, 345)
  await selected('body', 'Base plate')
  await page.keyboard.press('Escape')
  await selected(null)
  await page.mouse.click(540, 345)
  await selected('face')
  await page.mouse.dblclick(540, 345)
  await selected('body', 'Base plate')
  await page.keyboard.press('Escape')
  await field('Project menu').click()
  await click('Example projects')
  await click('Angle bracket')
  await wait()
  const part = await state()
  assert.ok(part.combines.length)
  await page.mouse.click(713, 421)
  await selected('face')
  await wait()
  await page.mouse.click(713, 421)
  await selected('body', 'Mounting foot')
  await wait()
  await blue(710, 420, true)
  await blue(530, 510, true)
  await blue(450, 440, true)
  await page.screenshot({ path: prefix + 'picked-bracket.png' })
  await click('Amber')
  await wait()
  await selected('body', 'Mounting foot')
  assert.notEqual((await state()).features[0].color, part.features[0].color)
  assert.deepEqual((await state()).features.slice(1), part.features.slice(1))
  await click('Undo')
  await wait()
  await selected(null)
  await page.mouse.dblclick(713, 421)
  await selected('body', 'Mounting foot')
  await click('Duplicate body')
  await wait()
  const pair = await state()
  assert.equal(pair.features.length, 2 * part.features.length)
  assert.equal(pair.combines.length, 2 * part.combines.length)
  await selected('body', 'Mounting foot copy')
  await blue(375, 451, false)
  await blue(710, 558, true)
  await page.screenshot({ path: prefix + 'picked-pair.png' })
  await click('Export body')
  assert.equal(await field('Solids to export').inputValue(), pair.selected)
  await click('Close')
  await page.keyboard.press('Delete')
  await page.locator('.dialog .danger').click()
  await wait()
  assert.deepEqual((await state()).features, part.features)
  assert.deepEqual((await state()).combines, part.combines)
  await selected(null)
  await click('Undo')
  await wait()
  assert.equal((await state()).features.length, pair.features.length)
  await selected(null)

  await page.setViewportSize({ width: 1280, height: 840 })
  await click('New design')
  await wait()
  await tap(320, 270)
  await tap(720, 600)
  await wait()
  await field('Tool amount').fill('30')
  await field('Tool amount').press('Enter')
  await wait()
  await tap(420, 450)
  await selected('face')
  await wait()
  const name = await page.locator('.face-tools').textContent()
  await tap(530, 300)
  await selected('face')
  assert.notEqual(await page.locator('.face-tools').textContent(), name)
  await wait()
  await drag(530, 300, 0, -43)
  assert.ok((await state()).features[0].h > 30)
  await click('Undo')
  await wait()
  assert.equal((await state()).features[0].h, 30)
  await selected(null)
  // The first press places a grab handle over this point. The next touch
  // should still pick the body when WebKit targets that control's SVG.
  await tap(420, 450)
  await tap(420, 450)
  await selected('body')
  const before = await page.locator('#cube').innerHTML()
  await drag(530, 300, 41, 17)
  assert.notEqual(await page.locator('#cube').innerHTML(), before)
  assert.equal((await state()).features[0].h, 30)
  await selected('body')
  await click('Home view')
  await wait()
  await page.keyboard.press('Escape')
  await selected(null)
  for (const [width, height, x, y] of [
    [390, 844, 198, 426],
    [844, 390, 426, 221],
    [320, 568, 164, 283],
  ]) {
    await page.setViewportSize({ width, height })
    await wait()
    await tap(x, y)
    await selected('face')
    await wait()
    await tap(x, y)
    await selected('body')
    await wait()
    const toolbar = await page.locator('.body-tools').boundingBox()
    assert.ok(toolbar.x >= 0 && toolbar.x + toolbar.width <= width)
    for (const b of await page.locator('.body-tools button').all()) {
      const r = await b.boundingBox()
      assert.ok(r.x >= 0 && r.x + r.width <= width && r.y + r.height < height)
    }
    await page.screenshot({ path: prefix + 'selected-' + width + '.png' })
    await page.getByRole('button', { name: 'Clear selection', exact: true }).tap()
    await selected(null)
  }
  await page.setViewportSize({ width: 1280, height: 840 })
  await wait()
  if (browser.browserType().name() === 'chromium') {
    const cdp = await page.context().newCDPSession(page)
    // Two simultaneous fingers on the same face must not count as two taps.
    await tap(420, 450)
    await selected('face')
    const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
    await touch('touchStart', [
      { x: 430, y: 450, id: 12 },
      { x: 550, y: 490, id: 14 },
    ])
    await touch('touchEnd', [])
    await wait()
    await selected('face')
    await page.keyboard.press('Escape')
    await selected(null)
    const pen = async () => {
      for (const type of ['mousePressed', 'mouseReleased'])
        await cdp.send('Input.dispatchMouseEvent', {
          type,
          x: 420,
          y: 450,
          pointerType: 'pen',
          button: 'left',
          buttons: type === 'mousePressed' ? 1 : 0,
          clickCount: 1,
          force: 0.5,
        })
    }
    await pen()
    await selected('face')
    await pen()
    await selected('body')
    await page.keyboard.press('Escape')
  }
  await page.mouse.click(420, 450)
  await selected('face')
  // A handle under the pen sometimes retains focus on its native button.
  // Recreate it even in browsers that would usually clear focus on mouseup.
  const handle = page.locator('#gizmo .arrow')
  if (await handle.isVisible()) await handle.focus()
  const view = await page.locator('#cube').innerHTML()
  // Focus updates the next rendered frame. It may be later than the
  // animation duration on a busy mobile GPU.
  await page.keyboard.press('Space')
  await page.waitForFunction((old) => document.getElementById('cube').innerHTML !== old, view)
  assert.notEqual(await page.locator('#cube').innerHTML(), view)
  await selected('face')
  await page.mouse.click(533, 393)
  await selected('body')
  await click('Fit selected body')
  await wait()
  await selected('body')
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'face and body highlights, repeat taps, focus, orbit, direct pull and Boolean actions passed',
    engine === 'chrome' ? 'including simultaneous touches and stylus input' : '',
  )
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-500), errors)
  console.log(
    'Focused control',
    await page.evaluate(
      () => document.activeElement?.tagName + ' ' + document.activeElement?.getAttribute('title'),
    ),
  )
  await page.screenshot({ path: prefix + 'pick-error.png' })
  throw e
} finally {
  await browser.close()
}
