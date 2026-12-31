import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const page = await browser.newPage({
  viewport: { width: 1280, height: 840 },
  hasTouch: true,
  acceptDownloads: true,
})
page.setDefaultTimeout(28000)
const wait = (n = 530) => page.waitForTimeout(n)
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const field = (name) => page.getByLabel(name, { exact: true })
const type = async (name, num) => {
  await field(name).fill(String(num))
  await field(name).press('Enter')
  await wait(200)
}
const snap = (name) => page.screenshot({ path: '../' + engine + '-search-' + name + '.png' })
const search = field('Search tools and items')
const list = page.locator('.command-list').getByRole('option').filter({ visible: true })
const pick = (name) => page.locator('.command-list').getByRole('option', { name, exact: true })
const open = async (key = 'Control+k') => {
  if (key === 'menu') {
    await click('Project menu')
    await click('Find tools and items')
  } else if (key === 'touch') await button('Find tools').tap()
  else await page.keyboard.press(key)
  await search.waitFor()
  assert.ok(await search.evaluate((el) => el === document.activeElement))
}
const find = async (q, name) => {
  await search.fill(q)
  await pick(name).waitFor()
  assert.equal(await list.first().getAttribute('aria-label'), name)
}
const run = async (q, name) => {
  await find(q, name)
  await search.press('Enter')
  await search.waitFor({ state: 'hidden' })
}
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await open()
  await find('screw hole', 'Hole')
  await find('line up', 'Align faces')
  await find('make a copy', 'Duplicate')
  await find('3D print', 'Export')
  await find('base plate', 'Base plate')
  await search.press('Enter')
  await field('Width').waitFor()
  await open('/')
  await snap('desktop')
  await find('bevel', 'Chamfer')
  await search.fill('edge')
  assert.equal(await list.first().getAttribute('aria-selected'), 'true')
  await search.press('ArrowDown')
  assert.equal(await list.nth(1).getAttribute('aria-selected'), 'true')
  await search.press('ArrowUp')
  await search.press('Escape')
  await search.waitFor({ state: 'hidden' })
  await open('Meta+k')
  await run('variable', 'Variables')
  await page.getByRole('dialog', { name: 'Design variables' }).waitFor()
  await click('Close')
  await click('New design')
  await wait()
  await open('touch')
  await find('bore', 'Hole')
  assert.equal(await pick('Hole').getAttribute('aria-disabled'), 'true')
  await search.press('Enter')
  assert.ok(await search.isVisible())
  await search.fill('qwertyasdf')
  assert.equal(await list.count(), 0)
  await run('square', 'Rectangle')
  await wait()
  await page.touchscreen.tap(320, 270)
  await page.touchscreen.tap(720, 600)
  await wait()
  await type('Tool amount', 30)
  await click('Select')
  await wait()
  await page.touchscreen.tap(440, 397)
  await page.locator('.edge-tools[data-ready=true]').waitFor()
  await open()
  await run('bevel', 'Chamfer')
  assert.equal(await button('Chamfer edge').getAttribute('aria-pressed'), 'true')
  await open('touch')
  await run('round', 'Fillet')
  assert.equal(await button('Round edge').getAttribute('aria-pressed'), 'true')
  await open()
  await find('variable radius', 'Advanced finish')
  await snap('edge')
  await search.press('Escape')
  assert.ok(await page.locator('.edge-tools[data-ready=true]').isVisible())
  await page.mouse.click(820, 660)
  await click('Rectangle')
  await field('Draw on plane').selectOption('xy')
  await wait()
  await page.touchscreen.tap(420, 350)
  await page.touchscreen.tap(600, 490)
  await wait()
  await type('Tool amount', 60)
  await click('Select')
  await wait()
  for (const [q, name] of [
    ['cut', 'Subtract'],
    ['join', 'Union'],
    ['common', 'Intersect'],
  ]) {
    await open()
    await run(q, name)
    await page.locator('.combine-panel .on').first().waitFor()
    assert.equal(await page.locator('.combine-panel .on').first().innerText(), name)
    await page.keyboard.press('Escape')
  }
  for (const [width, height] of [
    [844, 390],
    [390, 844],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height })
    await wait()
    const fit = await page.evaluate(() => [document.querySelector('header').scrollWidth, innerWidth])
    assert.ok(fit[0] <= fit[1], 'header ' + fit)
    await open(width < 386 ? 'menu' : 'touch')
    await wait(240)
    await snap(String(width))
    const panel = await page.locator('.command-palette').boundingBox()
    assert.ok(panel.x >= 0 && panel.x + panel.width <= width + 1 && panel.y + panel.height <= height + 1)
    await find('hexagon', 'Regular polygon')
    await pick('Regular polygon').tap()
    await search.waitFor({ state: 'hidden' })
    await page.locator('.tool.active').filter({ hasText: 'Polygon' }).waitFor()
    await click('Select')
    await wait()
  }
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'Command search for selected edges, blocked tools, named items, all Boolean operations, arrows, keyboard shortcuts and phone sizes passed',
  )
} catch (e) {
  console.log(errors, (await page.locator('body').innerText()).slice(-620))
  await snap('error')
  throw e
} finally {
  await browser.close()
}
