import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, hasTouch: true })
const m = page.mouse
const wait = (n = 350) => page.waitForTimeout(n)
const click = (name) => page.getByRole('button', { name, exact: true }).click()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(85000)
const box = (id, name, extra = {}) => ({
  id,
  body: id,
  name,
  shape: 'rect',
  op: 'new',
  x: 0,
  y: 0,
  z: 0,
  w: 80,
  d: 50,
  h: 30,
  rotation: 0,
  radius: 0,
  finish: 'chamfer',
  rim: 'both',
  size: 0,
  color: '#b3c1d3',
  hidden: false,
  ...extra,
})
const load = async (name, features, op) => {
  await page.keyboard.press('Escape')
  await wait(100)
  await page.getByLabel('Project menu', { exact: true }).click()
  const result = page.waitForEvent('filechooser')
  await click('Open file')
  const combines = op ? [{ id: 'c', a: 'a', b: 'b', op, hidden: false }] : []
  const doc = {
    id: 'demo' + name.replace(/ /g, ''),
    name,
    features,
    combines,
    modified: Date.now(),
    selected: '',
  }
  await (
    await result
  ).setFiles({
    name: doc.id + '.planetopart',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(doc)),
  })
  await wait(650)
  assert.ok((await page.title()).startsWith(name))
}
const state = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const button = (name) => page.getByRole('button', { name, exact: true })
const input = (name) => page.getByLabel(name, { exact: true })
const snap = (tag) => page.screenshot({ path: '../' + engine + '-align-' + tag + '.png' })
const key = (k) => page.keyboard.press(k)
const panel = page.locator('.align-panel')
const top = async () => {
  await page.locator('[data-face=top]').click()
  await wait(550)
  await key('f')
  await wait()
}
const fit = async () => {
  await key('f')
  await wait()
  const b = await page.locator('canvas').first().boundingBox()
  const compact = page.viewportSize().width <= 900
  const scale = Math.min(((b.width - (compact ? 0 : 90)) * 0.78) / 97, (b.height * 0.69) / 40)
  const x = b.x + b.width * 0.5 + (compact ? 0 : 36),
    y = b.y + b.height * 0.5 + 3
  return (tx, ty = 0) => [x + (tx - 4.5) * scale, y - ty * scale]
}
const enter = async (label, value) => {
  await input(label).fill(String(value))
  await input(label).press('Enter')
  await wait(120)
}
const part = box('a', 'Key', { w: 18, d: 16, h: 17, x: -35 })
const slab = box('b', 'Bed', { w: 56, d: 40, h: 10, x: 25 })
const pin = box('a', 'Shaft', { w: 18, d: 18, h: 17, x: -35, shape: 'circle' })
const bore = box('c', 'Bore', { body: 'b', op: 'cut', w: 20, d: 20, h: 16, x: 25, z: -3, shape: 'circle' })
const reachable = async (name) => {
  const ok = await button(name).evaluate((el) => {
    const b = el.getBoundingClientRect()
    return (
      b.x >= 0 &&
      b.right <= innerWidth + 0.1 &&
      b.y >= 0 &&
      b.bottom <= innerHeight + 0.1 &&
      el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2))
    )
  })
  assert.ok(ok, 'Button out of bounds ' + name)
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await load('Match', [part, slab])
  await click('Select')
  await top()
  let point = await fit()
  await m.click(...point(-36))
  await page.locator('.face-tools').waitFor()
  await reachable('Align faces')
  await click('Align faces')
  await panel.waitFor()
  assert.match(await input('Moving reference').innerText(), /Key/)
  point = await fit()
  await m.click(...point(-35))
  await panel.locator('[role=alert]').waitFor()
  assert.match(await panel.innerText(), /itself/)
  await m.click(...point(27, 3))
  await input('Alignment gap').waitFor()
  await page.locator('[data-align=gap] circle').waitFor()
  assert.equal(await page.locator('#guides [data-reference]').count(), 2)
  const arrow = await page.locator('[data-align=gap] circle').boundingBox()
  const grip = [arrow.x + arrow.width / 2, arrow.y + arrow.height / 2]
  await m.move(...grip)
  await m.down()
  await m.move(grip[0], grip[1] - 56, { steps: 8 })
  await m.up()
  await wait()
  assert.ok(Number(await input('Alignment gap').inputValue()) > 0)
  await enter('Alignment gap', '1/4 in')
  await enter('Slide X', '4')
  await click('Rotate 90 degrees')
  await click('Copy')
  await click('Original')
  await wait()
  await snap('before')
  await click('Preview')
  await wait()
  await snap('preview')
  await click('Swap references')
  await wait()
  assert.match(await input('Moving reference').innerText(), /Bed/)
  await click('Swap references')
  assert.equal((await state()).features.length, 2)
  await click('Align copy')
  await wait(850)
  const copy = await state()
  assert.equal(copy.features.length, 3)
  assert.equal(copy.features[0].x, -35)
  assert.equal(copy.features[1].x, 25)
  assert.equal(copy.selected, copy.features[2].id)
  await key('Control+z')
  await wait(800)
  assert.equal((await state()).features.length, 2)
  await key('q')
  await panel.waitFor()
  point = await fit()
  await m.click(...point(-37))
  await m.click(...point(25))
  await input('Alignment mode').selectOption('plane')
  await click('Face to face')
  await enter('Alignment gap', 2)
  await click('Align')
  await wait(750)
  let first = (await state()).features[0]
  assert.equal(first.x, -35)
  assert.equal(first.z, -5)
  await load('Seat', [pin, slab, bore])
  await top()
  point = await fit()
  await m.click(...point(-35, 9))
  await page.locator('.edge-tools[data-ready=true]').waitFor()
  await key('q')
  await panel.waitFor()
  assert.match(await input('Moving reference').innerText(), /Ø18/)
  point = await fit()
  await m.click(...point(25, -10))
  await input('Alignment gap').waitFor()
  assert.match(await input('Fixed reference').innerText(), /Ø20/)
  await enter('Alignment gap', -10)
  await page.getByRole('button', { name: 'Home view' }).click()
  await wait(500)
  await snap('concentric')
  await key('Escape')
  await wait(500)
  assert.equal((await state()).features[0].x, -35)
  await top()
  for (const [width, height] of [
    [390, 844],
    [320, 568],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    await wait(300)
    await input('Project menu').click()
    await click('Align faces')
    await panel.waitFor()
    point = await fit()
    await page.touchscreen.tap(...point(-35, 9))
    await wait(250)
    await page.touchscreen.tap(...point(25, -10))
    await input('Alignment gap').waitFor()
    await enter('Alignment gap', -10)
    await wait(300)
    await snap('screen-' + width)
    assert.match(await input('Moving reference').innerText(), /Ø18/)
    assert.match(await input('Fixed reference').innerText(), /Ø20/)
    await reachable('Align')
    await reachable('Cancel')
    if (width === 844) {
      await click('Align')
      await wait(850)
      const changed = await state()
      assert.notEqual(changed.features[0].x, -35)
      assert.equal(changed.features[1].x, 25)
      assert.equal(changed.features.length, 3)
      await page.reload()
      await input('Project menu').waitFor()
      assert.deepEqual((await state()).features, changed.features)
    } else await click('Cancel')
  }
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'Face match, same-body rejection, copy, twist, gap, plane mode, undo, rim preselection, touch at 320/390/844 and reopen passed',
  )
} catch (e) {
  console.log(errors, (await page.locator('body').innerText()).slice(-500))
  await snap('error')
  throw e
} finally {
  await browser.close()
}
