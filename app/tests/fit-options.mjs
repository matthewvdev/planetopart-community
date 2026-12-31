import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
const base = process.argv[2] || 'http://127.0.0.1:5281/'
const offline = process.argv.includes('--offline')
const out = process.env.PTP_GUIDE_DIR
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  for (const [width, height] of [
    [1366, 880],
    [390, 844],
    [320, 568],
  ]) {
    const mobile = width < 500
    const ctx = await browser.newContext({
      viewport: { width, height },
      hasTouch: mobile,
      acceptDownloads: true,
    })
    const page = await ctx.newPage()
    page.setDefaultTimeout(30000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const get = (s) => page.locator(s)
    const button = (name) => page.getByRole('button', { name, exact: true })
    const field = (name) =>
      page.getByRole(name === 'Minimum gap (mm)' || name === 'Values to try' ? 'textbox' : 'combobox', {
        name,
        exact: true,
      })
    const tap = (loc) => (mobile ? loc.tap() : loc.click())
    const click = (name) => tap(button(name))
    const shot = async (id) => {
      if (out) await page.screenshot({ path: out + '/fit-choice-' + width + '-' + id + '.png' })
    }
    const layout = async () =>
      assert.deepEqual(
        await get(
          '.dialog.variables,.study,.study-view,.study-inputs,.study-chart,.fit-options,.fit-caption,.study-bars button,.fit-chip',
        ).evaluateAll((nodes) =>
          nodes.filter((n) => n.scrollWidth > n.clientWidth + 2).map((n) => n.className),
        ),
        [],
      )
    const current = () =>
      page.evaluate(
        () =>
          JSON.parse(
            localStorage[Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))],
          )[0].features.find((f) => f.id === 'socket').w,
      )
    try {
      await page.goto(base + '?starter=dial', { timeout: 60000 })
      await click('Open editable copy')
      await get('.handoff').waitFor()
      if (offline && base.startsWith('http')) {
        await page.waitForFunction(() => !!navigator.serviceWorker?.controller, null, { timeout: 90000 })
        await ctx.setOffline(true)
      }
      await tap(get('.handoff .demo-try'))
      await click('Compare values')
      await field('Variable to compare').selectOption({ label: 'Bore' })
      await field('Values to try').fill('29.8\n30\n30.2\n30.5\n31\n0')
      await click('Compare options')
      await get('.study-output h3').waitFor()
      await tap(get('.fit-options summary'))
      const a = field('First body'),
        b = field('Second body'),
        gap = field('Minimum gap (mm)')
      assert.match(await get('.study-link-note').innerText(), /Bore would become fixed.*Shaft or Gap/)
      assert.equal(await a.inputValue(), 'base')
      assert.equal(await b.inputValue(), 'stem')
      await a.selectOption('stem')
      assert.equal(await b.inputValue(), 'base')
      await a.selectOption('base')
      await gap.fill('-1')
      assert.ok(await button('Measure every option').isDisabled())
      await gap.fill('0,25 mm')
      await layout()
      await shot('controls')
      await click('Measure every option')
      assert.ok(await button('Save CSV').isDisabled())
      await click('Cancel fit check')
      await click('Measure every option')
      await button('Clear fit results').waitFor({ timeout: 78000 })
      const chips = get('.study-bars .fit-chip')
      assert.deepEqual(await chips.evaluateAll((nodes) => nodes.map((n) => n.dataset.kind)), [
        'clear',
        'overlap',
        'contact',
        'gap',
        'clear',
        'clear',
      ])
      assert.equal(await chips.nth(3).innerText(), 'Tight gap · 0.1 mm')
      await layout()
      const chart = get('.study-bars')
      await chart.evaluate((n) => n.scrollIntoView({ block: 'center' }))
      await shot('chart')
      const caption = get('.fit-caption')
      assert.match(await caption.innerText(), /red volume/)
      await caption.evaluate((n) => n.scrollIntoView({ block: 'center' }))
      await shot('overlap')
      await click('Show assembly')
      await button('Explode').waitFor()
      await click('Show pair only')
      await click('Original')
      assert.match(await caption.innerText(), /Clear · 0.25 mm/)
      await tap(get('.study-bars button').nth(3))
      await get('.study-output h3').filter({ hasText: 'Option 3' }).waitFor()
      assert.match(await caption.innerText(), /Tight gap · 0.1 mm/)
      await layout()
      await shot('gap')
      const [dl] = await Promise.all([page.waitForEvent('download'), click('Save CSV')])
      const csv = await readFile(await dl.path(), 'utf8')
      assert.match(csv, /"Mounting plate","Dial shaft",0.25,"Tight gap"/)
      assert.ok(!csv.includes('Option 6'))
      assert.equal(await current(), 30.5)
      await b.selectOption('ring')
      assert.equal(await chips.count(), 0)
      await click('Measure every option')
      await click('Cancel fit check')
      await field('Values to try').fill('31')
      await get('.fit-options').waitFor({ state: 'hidden' })
      assert.equal(await current(), 30.5)
      assert.deepEqual(errors, [])
      console.log(
        width,
        'passed cancellation, six bore options, contact, gap, interference, 3D isolation and CSV',
        offline ? 'offline' : '',
      )
    } catch (e) {
      await shot('error').catch(() => {})
      console.error(errors, await get('.study-notice,.fit-options').allInnerTexts())
      throw e
    } finally {
      await ctx.close()
    }
  }
} finally {
  await browser.close()
}
