// A complete size comparison, including offline previews, copy export, apply and undo.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { readDrawing } from '../src/model.ts'
const base = process.argv[2] || 'http://127.0.0.1:5281/'
const offline = process.argv.includes('--offline')
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const where = process.env.PTP_GUIDE_DIR
try {
  for (const [width, height] of [
    [1366, 850],
    [390, 844],
    [320, 568],
  ]) {
    const mobile = width < 700
    const ctx = await browser.newContext({
      viewport: { width, height },
      hasTouch: mobile,
      acceptDownloads: true,
    })
    const page = await ctx.newPage()
    const errors = []
    page.setDefaultTimeout(12000)
    page.on('pageerror', (e) => errors.push(e.message))
    const button = (name) => page.getByRole('button', { name, exact: true })
    const click = (loc) => (mobile ? loc.tap() : loc.click())
    const current = () =>
      page.evaluate(
        () => JSON.parse(localStorage[Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))])[0],
      )
    const shot = async (name) => {
      if (where) await page.screenshot({ path: where + '/compare-' + width + '-' + name + '.png' })
    }
    const file = async (name) => {
      const [f] = await Promise.all([page.waitForEvent('download'), click(button(name))])
      return [f.suggestedFilename(), await readFile(await f.path(), 'utf8')]
    }
    const overflow = async () =>
      assert.deepEqual(
        await page
          .locator('.dialog.variables,.study,.study-body,.study-chart,.study-view,.study-footer')
          .evaluateAll((items) =>
            items.filter((i) => i.scrollWidth > i.clientWidth + 2).map((n) => n.className),
          ),
        [],
      )
    try {
      await page.goto(base + '?starter=dial', { timeout: 45000 })
      await click(button('Open editable copy'))
      await page.locator('.handoff').waitFor()
      const draft = await current()
      if (offline) {
        await page.waitForFunction(() => !!navigator.serviceWorker?.controller)
        await ctx.setOffline(true)
      }
      await click(page.locator('.handoff .demo-try'))
      const formula = page.getByLabel('Expression 1', { exact: true })
      const entry = button('Compare values')
      await formula.fill('37 mm')
      assert.ok(await entry.isDisabled())
      await formula.fill('30 mm')
      await click(entry)
      const values = page.getByLabel('Values to try')
      await values.waitFor()
      await shot('before')
      await click(button('Variables').and(page.locator('.study-nav button')))
      assert.equal(await formula.inputValue(), '30 mm')
      await click(entry)
      assert.equal(await values.inputValue(), '24\n36\n42')
      await values.fill('24 mm\n36 mm\n0 mm\n42')
      await click(button('Compare options'))
      await button('Apply option 1').waitFor()
      const options = page.locator('.study-bars button')
      assert.equal(await options.count(), 4)
      assert.match(await page.locator('.study-bars .trial-failed').innerText(), /positive size/)
      await click(options.nth(2))
      await page.locator('.study-output h3').filter({ hasText: 'Option 2 · 3 bodies changed' }).waitFor()
      assert.match(await page.locator('.study-output').innerText(), /36\.5/)
      await overflow()
      await shot('chart')
      await click(button('Explode'))
      await shot('model')
      await click(button('Original'))
      assert.ok(await button('Apply option 2').isDisabled())
      await click(button('Option 2'))
      assert.ok(await button('Apply option 2').isEnabled())
      await click(page.locator('.study-output summary').first())
      await overflow()
      await shot('detail')
      assert.equal((await current()).features.find((f) => f.id === 'socket').w, 30.5)
      const [csv, report] = await file('Save CSV')
      assert.ok(csv.endsWith('.csv') && report.includes('Option 2,36,36.5,') && !report.includes('Option 3'))
      const [name, contents] = await file('Save project copy')
      assert.ok(name.endsWith('.planetopart'))
      const copy = readDrawing(JSON.parse(contents))
      assert.notEqual(copy.id, draft.id)
      for (const id of ['socket', 'fit']) assert.equal(copy.features.find((f) => f.id === id).w, 36.5)
      assert.equal((await current()).id, draft.id)
      await click(button('Apply option 2'))
      await page.locator('.study').waitFor({ state: 'hidden' })
      await page.waitForFunction(
        () =>
          JSON.parse(
            localStorage[Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))],
          )[0].features.find((f) => f.id === 'fit')?.w === 36.5,
      )
      assert.equal((await current()).id, draft.id)
      await click(page.locator('button[title="Undo"]'))
      await page.waitForFunction(
        () =>
          JSON.parse(
            localStorage[Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))],
          )[0].features.find((f) => f.id === 'fit')?.w === 30.5,
      )
      assert.deepEqual(errors, [])
      console.log(
        width,
        'variable study passed · alternative geometry, independent errors, CSV, project copy and undo',
      )
    } catch (e) {
      await shot('failed')
      console.log(
        errors,
        (await page.locator('.study-notice,.study-output').allInnerTexts()).join().slice(0, 300),
      )
      throw e
    } finally {
      await ctx.close()
    }
  }
} finally {
  await browser.close()
}
