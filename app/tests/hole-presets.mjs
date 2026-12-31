// node tests/hole-presets.mjs chrome [local-editor-url]
// node tests/hole-presets.mjs webkit [local-editor-url]
import { chromium, webkit } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import assert from 'node:assert/strict'

const engine = process.argv[2] ?? 'chrome'
const url = process.argv[3] ?? pathToFileURL('standalone/index.html').href
const browser =
  engine === 'webkit'
    ? await webkit.launch({ executablePath: process.env.WEBKIT_BIN })
    : await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, hasTouch: true })
page.setDefaultTimeout(15000)
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
const button = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.getByLabel(name, { exact: true })
const size = field('Metric screw size')
const clearance = field('Screw clearance')
const value = async (name, expected) => assert.equal(await field(name).inputValue(), String(expected), name)
const edit = async (name, number) => {
  await field(name).fill(String(number))
  await field(name).press('Enter')
}
const shot = async (name) => {
  const path = process.env.PTP_TEST_SHOTS
  if (path) await page.screenshot({ path: join(path, engine + '-presets-' + name + '.png') })
}

try {
  await page.goto(url + '#editor')
  await page.locator('.arrow').waitFor()
  await field('Project menu').click()
  const choose = page.waitForEvent('filechooser')
  await button('Open file').click()
  const plate = {
    id: 'block',
    body: 'block',
    name: 'Plate',
    op: 'new',
    shape: 'rect',
    x: 0,
    y: 0,
    z: 0,
    w: 72,
    d: 60,
    h: 9,
    size: 0,
    rotation: 0,
    radius: 4,
    rim: 'both',
    finish: 'chamfer',
    color: '#adc4df',
    hidden: false,
  }
  await (
    await choose
  ).setFiles({
    name: 'Plate.planetopart',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ features: [plate], name: 'Plate test', selected: plate.id })),
  })
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await page.locator('header .doc', { hasText: 'Plate test' }).waitFor()
  await page.keyboard.press('o')
  await size.waitFor()
  assert.equal(await clearance.isDisabled(), true)
  await size.selectOption('4')
  await value('Hole diameter', 4.5)
  await clearance.selectOption('close')
  await value('Hole diameter', 4.3)
  await button('Counterbore').click()
  await value('Head diameter', 8)
  await value('Recess depth', 4.4)
  await clearance.selectOption('loose')
  await value('Hole diameter', 4.8)
  await clearance.selectOption('normal')
  await value('Hole diameter', 4.5)
  await button('Bolt circle').click()
  await edit('Pitch diameter', 40)
  await edit('Hole count', 4)
  await page.locator('[data-hole="3"]').first().waitFor()
  for (const [width, height] of [
    [1280, 840],
    [844, 390],
    [568, 320],
    [320, 568],
    [320, 620],
    [375, 667],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    await page.locator('.hole-panel .loft-scroll').evaluate((node) => {
      node.scrollTop = 0
    })
    await size.scrollIntoViewIfNeeded()
    const [a, b] = await Promise.all([size.boundingBox(), clearance.boundingBox()])
    assert.ok(a.x >= 0 && a.x + a.width < b.x && b.x + b.width <= width + 1, JSON.stringify({ width, a, b }))
    assert.ok(a.height >= 38 && b.height >= 38)
    const summary = await page.locator('.hole-presets p').boundingBox()
    const actions = await page.locator('.hole-panel .loft-apply').boundingBox()
    assert.ok(summary.y + summary.height <= actions.y + 1, 'clipped preview at ' + width + '×' + height)
    assert.ok(
      await page
        .locator('.hole-panel .loft-scroll')
        .evaluate((node) => node.scrollWidth <= node.clientWidth + 1),
      'overflow at ' + width,
    )
    await shot(width)
  }
  await edit('Recess depth', 4.6)
  await value('Metric screw size', '')
  assert.equal(await clearance.isDisabled(), true)
  await value('Recess depth', 4.6)
  await size.selectOption('4')
  await value('Recess depth', 4.4)
  await value('Pitch diameter', 40)
  await button('Preview').tap()
  await button('Place').waitFor()
  await button('Cut 4 holes').tap()
  await size.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 1280, height: 840 })
  await button('Edit bolt circle').waitFor()
  await page.reload()
  await button('Edit bolt circle').click()
  await value('Metric screw size', 4)
  await value('Screw clearance', 'normal')
  await value('Hole diameter', 4.5)
  await value('Hole count', 4)
  await value('Head diameter', 8)
  await value('Recess depth', 4.4)
  await size.selectOption('2.5')
  await value('Hole diameter', 2.9)
  await button('Countersink').click()
  await size.waitFor({ state: 'hidden' })
  await button('Simple').click()
  await edit('Hole diameter', 2.85)
  await value('Metric screw size', '')
  await value('Hole diameter', 2.85)
  await button('Cancel hole').click()
  await button('Edit bolt circle').click()
  await value('Metric screw size', 4)
  await value('Screw clearance', 'normal')
  assert.deepEqual(errors, [])
  console.log(engine, 'clearances, metric seats, phone pattern, manual overrides, reload and cancel passed')
} catch (error) {
  console.error(errors, (await page.locator('body').innerText()).slice(-450))
  await shot('error')
  throw error
} finally {
  await browser.close()
}
