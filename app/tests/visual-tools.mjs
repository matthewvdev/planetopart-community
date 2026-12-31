// Offline regression for the optional tool examples and Part builder.
// Run after npm run standalone. An extracted workshop HTML can be passed as argv[3].
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, webkit, firefox } from 'playwright-core'
import { guides } from '../src/toolCards.ts'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const context = await browser.newContext({
  viewport: { width: 1320, height: 920 },
  hasTouch: true,
  acceptDownloads: true,
})
const errors = []
context.on('request', (r) => {
  if (/^https?:/.test(r.url())) errors.push('Unexpected network request ' + r.url())
})
await context.route(/^https?:/, (r) => r.abort())
const page = await context.newPage()
page.setDefaultTimeout(7500)
page.on('pageerror', (e) => errors.push(e.message))
const role = (kind, name, root = page) => root.getByRole(kind, { name, exact: true })
const button = (name, root = page) => role('button', name, root)
const guide = role('dialog', 'What does this do?')
const builder = role('dialog', 'Part builder')
const tap = (name, root) => button(name, root).tap()
const action = (name) => tap(name, builder)
const field = (name) => role('textbox', name, builder)
const title = () => button('Project menu').getAttribute('title')
const snap = async (name, area = page) => {
  if (process.env.PTP_VISUAL_DIR)
    await area.screenshot({
      path: join(process.env.PTP_VISUAL_DIR, engine + '-' + name + '.png'),
      animations: 'disabled',
    })
}
async function layout(width, height, selectors) {
  await page.setViewportSize({ width, height })
  const bad = await page.evaluate((selectors) => {
    const found = []
    for (const selector of selectors) {
      const el = document.querySelector(selector)
      if (!el) {
        found.push('missing ' + selector)
        continue
      }
      const r = el.getBoundingClientRect()
      if (r.right > innerWidth + 1 || r.left < -1 || el.scrollWidth > el.clientWidth + 2)
        found.push([selector, r.x, r.width, el.scrollWidth])
      if (el.matches('dialog,.dialog,.bin-bottom,.guide-end') && (r.top < -1 || r.bottom > innerHeight + 1))
        found.push([selector, r.y, r.height])
    }
    return found
  }, selectors)
  assert.deepEqual(bad, [], 'Layout ' + width + 'x' + height + ' ' + JSON.stringify(bad))
}
async function drag(selector, dx, dy) {
  const grip = builder.locator(selector).first()
  await grip.scrollIntoViewIfNeeded()
  const box = await grip.boundingBox()
  assert.ok(box)
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 9 })
  await page.mouse.up()
}
async function value(name, v) {
  const f = field(name)
  await f.fill(String(v))
  await f.press('Enter')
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
try {
  await page.goto(pathToFileURL(process.argv[3] || 'standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor({ timeout: 30000 })
  const original = await title()
  const tool = page.locator('.toolbar .tool.active')
  const previous = await tool.getAttribute('data-help-tool')
  const rectangle = button('Rectangle')
  await rectangle.hover()
  const hint = role('note', /./).or(page.locator('.what-tip'))
  await hint.first().waitFor()
  await snap('hint')
  await button('See before & after').click()
  await role('heading', 'Rectangle', guide).waitFor()
  await tap('Done', guide)
  await rectangle.click({ delay: 640 })
  await role('heading', 'Rectangle', guide).waitFor()
  await tap('Close tool guide', guide)
  assert.equal(await tool.getAttribute('data-help-tool'), previous)
  await rectangle.press('F1')
  await role('heading', 'Rectangle', guide).waitFor()
  await page.keyboard.press('Escape')
  await guide.waitFor({ state: 'hidden' })
  assert.equal(await title(), original)
  await tap('What does this do?')
  const selectExample = async (name) => button(name, role('navigation', 'Tool examples')).click()
  await selectExample('Chamfer')
  await snap('chamfer', guide)
  const size = role('slider', 'Example edge size')
  await size.press('Home')
  assert.equal(await size.getAttribute('aria-valuetext'), '0.5 mm')
  await size.press('End')
  await selectExample('Fillet')
  assert.equal(await size.getAttribute('aria-valuetext'), '10 mm')
  await size.press('Home')
  for (let j = 0; j < 9; j++) await size.press('ArrowRight')
  await snap('fillet', guide)
  const search = role('searchbox', 'Search tool examples')
  await search.fill('nothing-by-this-name')
  await guide.getByText(/No matches/).waitFor()
  await search.fill('tube')
  await search.fill('')
  for (const [, name, , , kind] of guides) {
    await selectExample(name)
    assert.equal(await guide.locator('h2').innerText(), name)
    const frames = guide.locator('figure [role=img]')
    assert.equal(await frames.count(), 2, name)
    const valid = await frames.evaluateAll((els) =>
      els.every((el) => {
        if (el.tagName.toLowerCase() === 'svg') return el.childElementCount > 0
        const data = el.getContext('2d').getImageData(0, 0, el.width, el.height).data
        return data.some((v, i) => i % 4 === 3 && v > 0)
      }),
    )
    assert.ok(valid, 'Missing illustration for ' + kind)
    if (['Subtract', 'Path', 'Hole', 'Shell', 'Part builder'].includes(name))
      await snap('guide-' + kind, guide)
  }
  await selectExample('Chamfer')
  for (const [width, height] of sizes) {
    await layout(width, height, [
      '.visual-guide',
      '.guide-content',
      '.guide-detail',
      '.guide-end',
      '.guide-adjust',
    ])
    if (width === 390) await snap('phone-help')
  }
  await tap('Done', guide)
  assert.equal(await title(), original)
  await tap('New design')
  await page.locator('.arrow').waitFor({ state: 'hidden' })
  const emptyName = await title()
  await tap('Find tools')
  const queries = role('combobox', 'Search tools and items')
  await queries.fill('subtract')
  const disabled = role('option', 'Subtract')
  assert.equal(await disabled.getAttribute('aria-disabled'), 'true')
  await queries.press('F1')
  await role('heading', 'Subtract', guide).waitFor()
  assert.match(await guide.innerText(), /two overlapping solid bodies first/)
  await page.keyboard.press('Escape')
  assert.equal(await queries.inputValue(), 'subtract')
  await tap('What does Subtract do?')
  await tap('Done', guide)
  await queries.press('Escape')
  assert.equal(await title(), emptyName)
  console.log(
    'PASS',
    engine,
    guides.length,
    'paired illustrations, long hold, hover, F1, disabled search and state restoration',
  )
  await tap('Part builder')
  await builder.waitFor()
  await snap('builder', builder)
  for (const [width, height] of sizes) {
    await layout(width, height, [
      '.dialog.builder',
      '.bin-workbench',
      '.bin-controls',
      '.bin-preview',
      '.bin-bottom',
    ])
    if (width === 390) await snap('phone-builder')
  }
  await value('Width', 'wrong')
  await builder.getByRole('alert').waitFor()
  assert.ok(await button('Create design', builder).isDisabled())
  const presets = role('combobox', 'Start from preset', builder)
  await presets.selectOption('tray')
  assert.equal(await field('Width').inputValue(), '160')
  await value('Width', '6 in')
  assert.equal(await field('Width').inputValue(), '152.4')
  await value('Width', 160)
  await value('Floor', 35)
  assert.match(await builder.innerText(), /floor leaves no usable/)
  await value('Floor', 2.4)
  await action('Top')
  await drag('.bin-grip:not(.across)', 28, 0)
  assert.ok(Number(await field('Slot 1').inputValue()) > 55)
  await drag('.bin-grip.across', 0, -23)
  assert.ok(Number(await field('Row 1 depth').inputValue()) < 45)
  await value('Slot 1', 64)
  await value('Row 1 depth', 34)
  await value('Slot 3', 120)
  assert.ok(await button('Create design', builder).isDisabled())
  await value('Slot 3', '')
  await action('Round')
  await value('Diameter', 108)
  await drag('.bin-grip.angular', 0, 22)
  assert.ok(Number(await field('Angle 1').inputValue()) > 90)
  await value('Angle 1', 55)
  await value('Angle 2', 65)
  await value('Angle 3', 90)
  assert.ok(await button('Create design', builder).isDisabled())
  await action('Fit last angle')
  assert.equal(await field('Angle 4').getAttribute('placeholder'), '150')
  assert.equal(await builder.getByRole('alert').count(), 0)
  await snap('angles', builder)
  await action('3D')
  await role('img', '3D storage bin with 4 compartments', builder).waitFor()
  await snap('caddy', builder)
  await action('Rounded')
  assert.equal(await field('Slot 1').inputValue(), '64')
  assert.equal(await field('Row 1 depth').inputValue(), '34')
  assert.equal(await field('Corner radius').inputValue(), '7')
  assert.equal(await field('Width').inputValue(), '160')
  assert.equal(await field('Depth').inputValue(), '96')
  await action('Round')
  assert.equal(await field('Diameter').inputValue(), '108')
  assert.equal(await field('Angle 3').inputValue(), '90')
  await action('Rounded')
  await action('Top')
  await snap('plan', builder)
  await action('3D')
  await role('img', '3D storage bin with 5 compartments', builder).waitFor()
  await snap('custom', builder)
  await action('Create design')
  await builder.waitFor({ state: 'hidden' })
  assert.equal(await title(), 'Storage bin · 5 slots')
  await page.locator('.arrow').waitFor()
  await snap('editor')
  await tap('Part builder')
  await action('Add slot')
  await value('Height', 38)
  await action('Update bin')
  assert.equal(await title(), 'Storage bin · 6 slots')
  await page.locator('header [title="Undo"]').click()
  assert.equal(await title(), 'Storage bin · 5 slots')
  await page.locator('header [title="Redo"]').click()
  assert.equal(await title(), 'Storage bin · 6 slots')
  await tap('Part builder')
  assert.equal(await field('Height').inputValue(), '38')
  await action('Create copy')
  assert.equal(await title(), 'Storage bin · 6 slots (2)')
  await tap('Part builder')
  await action('Cancel')
  assert.equal(await title(), 'Storage bin · 6 slots (2)')
  await page.setViewportSize({ width: 390, height: 844 })
  await tap('Find tools')
  await queries.fill('storage container')
  await role('option', 'Part builder').click()
  await builder.waitFor()
  await action('Top')
  await drag('.bin-grip:not(.across)', -18, 0)
  assert.ok(Number(await field('Slot 1').inputValue()) < 64)
  await action('Cancel')
  assert.deepEqual(errors, [])
  console.log(
    'PASS',
    engine,
    '7 layouts, mixed slot sizes, linear and round handles, validation, edit, undo, redo, copy and cancel',
  )
} finally {
  if (errors.length) console.error(errors.slice(0, 4))
  await browser.close()
}
