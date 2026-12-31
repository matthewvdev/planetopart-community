import assert from 'node:assert/strict'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, webkit, firefox } from 'playwright-core'

const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({
        executablePath: engine === 'webkit' ? process.env.WEBKIT_BIN : process.env.FIREFOX_BIN,
      })
const context = await browser.newContext({
  viewport: { width: 1320, height: 920 },
  hasTouch: true,
  acceptDownloads: true,
})
const page = await context.newPage()
page.setDefaultTimeout(8000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
await context.route(/^https?:/, (r) => {
  errors.push('Unexpected network access: ' + r.request().url())
  return r.abort()
})
const role = (kind, name, root = page) => root.getByRole(kind, { name, exact: true })
const builder = role('dialog', 'Part builder')
const button = (name, root = builder) => role('button', name, root)
const tap = (name, root = builder) => button(name, root).tap()
const field = (name) => role('textbox', name, builder)
const select = (name) => role('combobox', name, builder)
const title = () => button('Project menu', page).getAttribute('title')
const snap = async (name, area = page) => {
  if (process.env.PTP_VISUAL_DIR)
    await area.screenshot({
      path: join(process.env.PTP_VISUAL_DIR, engine + '-' + name + '.png'),
      animations: 'disabled',
    })
}
const sizes = [
  [320, 568],
  [390, 844],
  [568, 320],
  [844, 390],
  [768, 1024],
  [1024, 768],
  [1320, 920],
]
async function value(name, text) {
  const item = field(name)
  await item.fill(String(text))
  await item.press('Enter')
}
async function layout(name) {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    const problems = await builder.evaluate((d) => {
      const bad = []
      for (const e of [
        d,
        ...d.querySelectorAll(
          '.builder-tabs,.mechanical,.bin-controls,.bin-preview,.bin-bottom,.bin-field,.bin-head,.part-measures,.gear-player,.gear-motion',
        ),
      ]) {
        const r = e.getBoundingClientRect()
        if (!r.width) continue
        if (
          r.left < -1 ||
          r.right > innerWidth + 1 ||
          e.scrollWidth > e.clientWidth + 2 ||
          (e.matches('.bin-bottom') && r.bottom > innerHeight + 1)
        )
          bad.push([e.className, e.scrollWidth, e.clientWidth, r.bottom])
      }
      return bad
    })
    if ([390, 568, 1320].includes(width)) await snap(name + width, builder)
    assert.deepEqual(problems, [], name + ' ' + width + ' ' + JSON.stringify(problems))
  }
}
const choose = async (text, name) => {
  await tap('Find tools', page)
  await role('combobox', 'Search tools and items').fill(text)
  await role('option', name).click()
  await builder.waitFor()
}
async function closeBy(name) {
  await tap(name)
  await builder.waitFor({ state: 'hidden' })
}
try {
  await page.goto(pathToFileURL(process.argv[3] || 'standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor({ timeout: 30000 })
  const initial = await title()
  await tap('Part builder', page)
  await tap('Gears')
  await role('img', /Part preview · Gear pair/).waitFor()
  await layout('gear-')
  assert.match(await builder.innerText(), /Centers\s*45 mm/)
  await tap('Motion')
  await layout('motion-')
  const wheel = builder.locator('[data-wheel=driven]')
  const slider = role('slider', 'Driver angle')
  await slider.press('End')
  assert.equal(await slider.inputValue(), '360')
  assert.equal(await wheel.getAttribute('transform'), 'rotate(-180)')
  await slider.press('Home')
  await slider.press('ArrowRight')
  assert.equal(await wheel.getAttribute('transform'), 'rotate(-0.25)')
  await tap('Play motion')
  await page.waitForFunction(
    () => document.querySelector('[data-wheel=driven]').getAttribute('transform') !== 'rotate(-0.25)',
  )
  await tap('Pause motion')
  await tap('Reset motion')
  await value('Driver teeth', '2')
  await builder.getByRole('alert').waitFor()
  assert.ok(await button('Create design').isDisabled())
  await value('Driver teeth', '24')
  await tap('Set ratio 2 to 1')
  await value('Driver bore', '1/4 in')
  assert.equal(await field('Driver bore').inputValue(), '6.35')
  await tap('Bins')
  await tap('Gears')
  assert.equal(await field('Driver teeth').inputValue(), '24')
  await closeBy('Create design')
  assert.match(await title(), /24T.*48T/)
  await snap('created')
  await tap('Part builder', page)
  assert.equal(await field('Driver bore').inputValue(), '6.35')
  await value('Driven teeth', '36')
  await closeBy('Update gears')
  assert.match(await title(), /24T.*36T/)
  await page.locator('header [title="Undo"]').click()
  await tap('Part builder', page)
  assert.equal(await field('Driven teeth').inputValue(), '48')
  await closeBy('Cancel')
  await page.locator('header [title="Redo"]').click()
  await page.reload()
  await button('Part builder', page).waitFor({ timeout: 30000 })
  await tap('Part builder', page)
  assert.equal(await field('Driven teeth').inputValue(), '36')
  await tap('Single gear')
  await value('Driver bore', '0')
  await closeBy('Update gears')
  console.log(engine, 'part builder, ratios, motion, edit, undo, redo, reload and single gear passed')
  await page.goto(pathToFileURL(process.argv[3] || 'standalone/index.html').href + '?example=none#editor')
  await button('Project menu', page).waitFor({ timeout: 30000 })
  if ((await title()) !== initial) {
    await tap('Project menu', page)
    await tap('My designs', page)
    await page.getByText(initial, { exact: true }).first().click()
  }
  await page.locator('.arrow').waitFor({ timeout: 30000 })
  await choose('fastener', 'Metric hardware')
  assert.equal(await select('Hardware size').inputValue(), '8')
  assert.equal(await select('Locations').locator('option:checked').textContent(), 'All 4 holes')
  await layout('hardware-')
  await select('Locations').selectOption('0')
  await select('Hardware size').selectOption('10')
  await builder.getByText(/shank is wider/).waitFor()
  await select('Hardware size').selectOption('8')
  await select('Locations').selectOption('-1')
  await value('Shank length', '20')
  await closeBy('Insert hardware')
  await snap('bolted')
  await tap('Part builder', page)
  assert.equal(await field('Shank length').inputValue(), '20')
  await value('Shank length', '22')
  await closeBy('Update hardware')
  await page.locator('header [title="Undo"]').click()
  await tap('Part builder', page)
  assert.equal(await field('Shank length').inputValue(), '20')
  await tap('New design')
  await tap('Hex nut')
  await select('Hardware size').selectOption('5')
  await closeBy('Create design')
  assert.match(await title(), /M5 Hex nut/)
  await page.setViewportSize({ width: 390, height: 844 })
  await choose('involute', 'Spur gears')
  await tap('Motion')
  await tap('Play motion')
  await tap('Pause motion')
  await closeBy('Cancel')
  assert.match(await title(), /M5 Hex nut/)
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'hardware sizing, bolt circle, four locations, update, undo, nut, touch and tool search passed',
  )
} catch (e) {
  console.error('Page errors', errors, e)
  console.error(
    (
      await page
        .locator('body')
        .innerText({ timeout: 1500 })
        .catch(() => '')
    ).slice(-690),
  )
  await snap('failed').catch(() => {})
  throw e
} finally {
  await browser.close()
}
