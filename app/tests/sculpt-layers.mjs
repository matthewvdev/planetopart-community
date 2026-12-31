import { starters } from '../src/agent/templates.ts'
import { compileRecipe } from '../src/agent/recipe.ts'
import { draftHash } from '../src/agent/transfer.ts'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { readDrawing } from '../src/model.ts'
const base = process.argv[2] || 'http://127.0.0.1:5281/'
const offline = process.argv.includes('--offline')
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  for (const [width, height] of [
    [1400, 900],
    [320, 598],
    [750, 366],
  ]) {
    const mobile = width < 900
    const ctx = await browser.newContext({
      viewport: { width, height },
      hasTouch: mobile,
      acceptDownloads: true,
    })
    const page = await ctx.newPage()
    const pen = await ctx.newCDPSession(page)
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const canvas = page.locator('.sculpt-scene canvas')
    const click = (n) => (mobile ? n.tap() : n.click())
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const tap = (name) => click(btn(name))
    const input = (name) => page.getByLabel(name, { exact: true })
    const rows = page.locator('.layer-row')
    const strength = input('Layer strength')
    const expanded = async () => {
      await click(page.locator('.sculpt-layers summary'))
      await rows.first().waitFor()
      await page.waitForTimeout(250)
    }
    const drag = async (node, x1, y1, x2, y2) => {
      await node.scrollIntoViewIfNeeded()
      const r = await node.boundingBox()
      const at = (t) => ({ x: r.x + r.width * (x1 + (x2 - x1) * t), y: r.y + r.height * (y1 + (y2 - y1) * t) })
      if (mobile) {
        const touch = (type, t) =>
          pen.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: t === undefined ? [] : [{ ...at(t), id: 2 }],
          })
        await touch('touchStart', 0)
        for (let n = 1; n <= 7; n++) await touch('touchMove', n / 7)
        await touch('touchEnd')
      } else {
        await page.mouse.move(at(0).x, at(0).y)
        await page.mouse.down()
        await page.mouse.move(at(1).x, at(1).y, { steps: 8 })
        await page.mouse.up()
      }
      await page.waitForTimeout(170)
    }
    const verify = async (name) => {
      if (process.env.PTP_GUIDE_DIR)
        await page.screenshot({ path: process.env.PTP_GUIDE_DIR + '/layers-' + width + '-' + name + '.png' })
      const wide = await page
        .locator(
          '.sculpt-tools,.sculpt-dialog,.sculpt-layers,.layer-controls,.layer-row,.sculpt-bottom,.check-details,.check-head,.check-switch,.check-content',
        )
        .evaluateAll((nodes) => nodes.filter((n) => n.scrollWidth > n.clientWidth + 1).map((n) => n.className))
      assert.deepEqual(wide, [])
      assert.deepEqual(errors, [])
      assert.equal(await page.locator('.sculpt-error').count(), 0)
    }
    try {
      await page.goto(base + '?starter=pebble')
      await btn('Open editable copy').waitFor({ timeout: 48000 })
      await tap('Open editable copy')
      await click(page.locator('.handoff button').filter({ hasText: 'Sculpt' }))
      await canvas.waitFor()
      if (offline) {
        await page.waitForFunction(() => !!navigator.serviceWorker.controller)
        await ctx.setOffline(true)
      }
      await expanded()
      assert.equal(await rows.count(), 2)
      await tap('Select layer 1 Carve · X mirror')
      await drag(strength, 0.97, 0.5, 0.62, 0.5)
      const value = Number(await strength.inputValue())
      assert.ok(value > 45 && value < 80, 'Slider should move, found ' + value)
      await tap('Undo stroke')
      assert.equal(await strength.inputValue(), '100')
      await tap('Redo stroke')
      assert.equal(Number(await strength.inputValue()), value)
      await tap('Hide Carve · X mirror')
      await page.getByText('Layer off · Orbit only', { exact: true }).waitFor()
      assert.ok(await strength.isDisabled())
      await tap('Show Carve · X mirror')
      await tap('Add layer')
      const rename = input('Layer name')
      await rename.fill('Hand grip')
      await rename.press('Enter')
      await tap('Mirror X')
      await drag(canvas, 0.52, 0.48, 0.58, 0.44)
      await tap('Hide Hand grip')
      await tap('Show Hand grip')
      await verify('manual')
      await tap('Remove layer')
      assert.equal(await rows.count(), 2)
      await tap('Undo stroke')
      assert.equal(await rows.count(), 3)
      await tap('Bake visible')
      await tap('Bake shape')
      assert.equal(await rows.count(), 0)
      await tap('Undo stroke')
      assert.equal(await rows.count(), 3)
      await tap('Check fit')
      const check = page.locator('.sculpt-check')
      await check.locator('.check-details').waitFor()
      const count = await check.locator('.fit-part').count()
      assert.equal(count, 4)
      await tap('Before sculpt')
      await tap('With edits')
      await click(check.locator('.fit-part').filter({ hasText: 'Grille pocket' }))
      await page.waitForTimeout(300)
      await verify('cuts')
      await click(check.locator('.fit-part').filter({ hasText: 'Speaker grille' }))
      if (!mobile) await page.keyboard.press('Escape')
      else await tap('Back to sculpt')
      await check.waitFor({ state: 'hidden' })
      assert.equal(await rows.count(), 3)
      await tap('Apply sculpt')
      await canvas.waitFor({ state: 'hidden' })
      await page.waitForTimeout(600)
      if (!mobile) {
        await click(page.locator('header button').filter({ hasText: 'Export' }))
        const entry = page.locator('.dialog.export .format').filter({ hasText: 'PlaneToPart project' })
        const [download] = await Promise.all([page.waitForEvent('download'), click(entry)])
        const doc = readDrawing(JSON.parse(await readFile(await download.path(), 'utf8')))
        const layers = doc.features[0].mesh.layers.items
        assert.equal(layers[2].name, 'Hand grip')
        assert.ok(layers[2].offsets.length > 0)
        assert.equal(layers[0].amount, value)
        assert.equal(doc.features.filter((f) => f.op === 'new').length, 3)
      }
      await page.reload()
      await btn('Project menu').waitFor()
      await click(page.locator('.toolbar [data-help-tool="Sculpt"]'))
      await expanded()
      assert.equal(await rows.count(), 3)
      assert.equal(await rename.inputValue(), 'Hand grip')
      await tap('Select layer 1 Carve · X mirror')
      assert.equal(Number(await strength.inputValue()), value)
      await tap('Hide Smooth · X mirror')
      await tap('Undo stroke')
      await rename.scrollIntoViewIfNeeded()
      await verify('restored')
      if (!mobile) {
        const model = structuredClone(starters.find((s) => s.id === 'pebble').model)
        Object.assign(model.features.at(-1), { x: 0, y: 0, z: 14 })
        model.features[0].strokes.forEach((s) => (s.layer = 'Thumb rest'))
        await page.goto(base + '?review=1' + (await draftHash(compileRecipe(model))))
        await tap('Open editable copy')
        await click(page.locator('.handoff button').filter({ hasText: 'Sculpt' }))
        await expanded()
        await btn('Hide Thumb rest').waitFor()
        await tap('Check fit')
        const issue = check.locator('.fit-part[data-kind=overlap]')
        await issue.first().waitFor()
        assert.match(await issue.first().innerText(), /Volume knob/)
        await click(issue.first())
        await check.getByText('The red region', { exact: false }).waitFor()
        await page.waitForTimeout(490)
        await verify('overlap')
        await tap('Back to sculpt')
      }
      console.log(
        width,
        'Three editable layers survived strength changes, single undo, hide, remove, bake, apply and reload.',
        offline ? 'Offline.' : '',
      )
    } catch (e) {
      await verify('issue')
      console.error(
        (await page.locator('.sculpt-layers,.sculpt-error,.handoff').allTextContents()).join().slice(-480),
      )
      throw e
    } finally {
      await ctx.close()
    }
  }
} finally {
  await browser.close()
}
