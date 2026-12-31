import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { readDrawing } from '../src/model.ts'
const root = process.argv[2] || 'http://127.0.0.1:5280/'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [320, 598],
    [740, 360],
  ]) {
    const mobile = width < 900
    const ctx = await browser.newContext({
      viewport: { width, height },
      hasTouch: mobile,
      acceptDownloads: true,
    })
    const page = await ctx.newPage()
    const pen = await ctx.newCDPSession(page)
    page.setDefaultTimeout(9000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (e) => {
      if (e.type() === 'error') console.error(e.text().slice(0, 230))
    })
    const button = (name) => page.getByRole('button', { name, exact: true })
    const click = (loc) => (mobile ? loc.tap() : loc.click())
    const canvas = page.locator('.sculpt-scene canvas')
    const scene = page.locator('.sculpt-dialog')
    const shot = async (name) => {
      if (process.env.PTP_GUIDE_DIR)
        await page.screenshot({ path: process.env.PTP_GUIDE_DIR + '/sculpt-' + width + '-' + name + '.png' })
    }
    const ready = async () => {
      await canvas.waitFor()
      await page.waitForTimeout(350)
      const overflow = await page
        .locator(
          '.sculpt-work,.sculpt-head,.sculpt-footer,.sculpt-tools,.sculpt-name,.sculpt-dialog,.sculpt-brushes',
        )
        .evaluateAll((ns) => ns.filter((n) => n.scrollWidth > n.clientWidth + 2).map((n) => n.className))
      assert.deepEqual(overflow, [])
      assert.equal(await page.locator('.sculpt-error').count(), 0)
    }
    const stroke = async (u = 0.61, v = 0.44, du = 0.09, dv = 0.12) => {
      const b = await canvas.boundingBox()
      const at = (t) => ({ x: b.x + (u + du * t) * b.width, y: b.y + (v + dv * t) * b.height })
      if (mobile) {
        const touch = (type, t) =>
          pen.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: t === undefined ? [] : [{ ...at(t), id: 4 }],
          })
        await touch('touchStart', 0)
        for (let k = 1; k <= 7; k++) await touch('touchMove', k / 7)
        await touch('touchEnd')
      } else {
        const a = at(0),
          end = at(1)
        await page.mouse.move(a.x, a.y)
        await page.mouse.down()
        await page.mouse.move(end.x, end.y, { steps: 9 })
        await page.mouse.up()
      }
    }
    try {
      await page.goto(root + '?home=1', { timeout: 45000 })
      await click(button('Sculpt by hand'))
      await ready()
      await shot('home')
      const masks = page.locator('.sculpt-mask')
      const badge = page.locator('.sculpt-bottom em')
      await click(masks.locator('summary'))
      await click(button('Protect base'))
      await badge.waitFor()
      await click(button('Paint mask'))
      await stroke(0.53, 0.5, 0.12, 0.07)
      await shot('mask')
      await click(button('Erase mask'))
      await stroke(0.53, 0.5, -0.08, -0.04)
      await click(button('Invert'))
      await click(button('Clear mask'))
      await badge.waitFor({ state: 'hidden' })
      await click(button('Undo stroke'))
      await badge.waitFor()
      await click(button('Redo stroke'))
      await badge.waitFor({ state: 'hidden' })
      await click(masks.locator('summary'))
      await page.getByLabel('Starting form', { exact: true }).selectOption('egg')
      await click(page.getByRole('button', { name: 'Start over', exact: true }))
      await page.getByLabel('Starting form', { exact: true }).selectOption('sphere')
      await click(button('Mirror X'))
      await click(button('Try three strokes'))
      await stroke()
      await scene.getByText('Stroke 2 of 3').waitFor()
      assert.ok(await button('Undo stroke').isEnabled())
      await click(button('Smooth'))
      await stroke()
      await scene.getByText('Stroke 3 of 3').waitFor()
      await click(button('Grab'))
      await stroke(0.58, 0.46, 0.08, -0.12)
      await scene.getByText('Practice complete').waitFor()
      await click(button('Show wireframe'))
      await shot('strokes')
      await click(button('Show wireframe'))
      await click(button('Undo stroke'))
      await click(button('Redo stroke'))
      await page.keyboard.press('Escape')
      await click(button('Keep editing'))
      await click(button('Teal'))
      await page.getByLabel('Sculpt body name').fill('Clay study')
      await click(button('Create design'))
      await scene.waitFor({ state: 'hidden' })
      await button('Project menu').waitFor()
      await page.waitForTimeout(480)
      await shot('body')
      await page.reload({ timeout: 45000 })
      await button('Project menu').waitFor()
      assert.equal(await button('Project menu').getAttribute('title'), 'Clay study')
      await click(page.locator('.toolbar [data-help-tool="Sculpt"]'))
      await ready()
      await button('Apply sculpt').waitFor()
      for (const tool of ['Carve', 'Pinch', 'Flatten']) {
        await click(button(tool))
        await stroke(0.52, 0.55, -0.05, 0.09)
      }
      await shot('reopen')
      await click(button('Apply sculpt'))
      await scene.waitFor({ state: 'hidden' })
      await click(page.locator('button[title="Undo"]'))
      await click(page.locator('button[title="Redo"]'))
      if (!mobile) {
        await click(page.locator('header button').filter({ hasText: 'Export' }))
        const entry = page.locator('.dialog.export .format').filter({ hasText: 'PlaneToPart project' })
        const [download] = await Promise.all([page.waitForEvent('download'), click(entry)])
        const file = readDrawing(JSON.parse(await readFile(await download.path(), 'utf8')))
        assert.ok(file.features[0].sculpted && file.features[0].mesh)
        assert.equal(file.features[0].color, '#347f91')
        await page.goto(root + '?example=bearing')
        await button('Project menu').waitFor()
        await click(page.locator('.toolbar [data-help-tool="Sculpt"]'))
        await ready()
        await shot('copy')
        await stroke(0.46, 0.46, 0.04, 0.06)
        await click(button('Add sculpted copy'))
        await scene.waitFor({ state: 'hidden' })
        await page.waitForTimeout(360)
        await shot('copied')
        await click(page.locator('button[title="Undo"]'))
        await click(page.locator('button[title="Redo"]'))
      }
      if (width > 1000 || width === 390) {
        await page.goto(root + '?starter=pebble')
        await click(button('Open editable copy'))
        await click(page.locator('.handoff button').filter({ hasText: 'Sculpt' }))
        await ready()
        await click(masks.locator('summary'))
        const list = page.getByLabel('Opening to protect')
        assert.equal(await list.locator('option').count(), 3)
        await list.selectOption('knobSeat')
        const margin = page.getByLabel('Opening margin')
        await margin.fill('2')
        assert.equal(await masks.locator('output').innerText(), '2 mm')
        await click(button('Protect openings'))
        await badge.waitFor()
        await click(button('Undo stroke'))
        await badge.waitFor({ state: 'hidden' })
        await click(button('Redo stroke'))
        await badge.waitFor()
        await list.selectOption('')
        await click(button('Protect openings'))
        await page.waitForTimeout(130)
        assert.equal(await page.locator('.sculpt-error').count(), 0)
        await shot('openings')
        await click(button('Clear mask'))
        await badge.waitFor({ state: 'hidden' })
        await click(masks.locator('summary'))
        await stroke(0.5, 0.48, 0.12, 0.06)
        await click(button('Apply sculpt'))
        await scene.waitFor({ state: 'hidden' })
        await page.waitForTimeout(320)
        await shot('speaker')
        await click(button('Project menu'))
        await click(button('Connect agent'))
        await click(button('Copy from this design'))
        await page.getByText('Use measurements for', { exact: false }).waitFor()
        assert.equal(JSON.parse(await page.getByLabel('Data to copy').inputValue()).bodies.length, 1)
      }
      assert.deepEqual(errors, [])
      console.log(width, 'sculpt strokes, save, reopen and undo passed')
    } catch (e) {
      await shot('failed')
      console.error(
        width,
        errors,
        (await page.locator('.sculpt-error,.sculpt-practice,.feedback').allTextContents()).join().slice(-330),
      )
      throw e
    } finally {
      await ctx.close()
    }
  }
} finally {
  await browser.close()
}
