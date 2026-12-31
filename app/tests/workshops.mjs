import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { workshops } from '../src/workshops.ts'
const base = process.argv[2] || 'http://127.0.0.1:5280/'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const directory = process.env.PTP_GUIDE_DIR
try {
  for (const width of [1366, 320]) {
    const errors = []
    const mobile = width < 760
    const page = await browser.newPage({ viewport: { width, height: mobile ? 640 : 840 }, hasTouch: mobile })
    page.setDefaultTimeout(12500)
    const input = (label) => page.getByLabel(label, { exact: true })
    const click = (locator) => (mobile ? locator.tap() : locator.click())
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const shot = async (name) => {
      if (directory) await page.screenshot({ path: directory + '/workshop-' + width + '-' + name + '.png' })
    }
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 360)))
    const check = async (name) => {
      await shot(name)
      const overflow = await page
        .locator(
          '.workshops,.workshop-actions,.course-tabs,.course-tabs button,.demo-choices button,.workshops article,.workshop-guide,.workshop-tip,.demo-variable-tip,.review-lesson,.sculpt-practice,.sculpt-work,.design-review-main',
        )
        .evaluateAll((elements) =>
          elements.filter((el) => el.scrollWidth > el.clientWidth + 2).map((el) => el.className),
        )
      assert.deepEqual(overflow, [])
    }
    const stroke = async () => {
      const b = await page.locator('.sculpt-scene canvas').boundingBox()
      const x = b.x + b.width * 0.62,
        y = b.y + b.height * 0.49
      if (mobile) {
        const pen = await page.context().newCDPSession(page)
        await pen.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 3 }] })
        for (let i = 1; i <= 4; i++)
          await pen.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: x + i * 2, y: y + i * 2, id: 3 }],
          })
        await pen.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await pen.detach()
      } else {
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(x + 14, y + 16, { steps: 10 })
        await page.mouse.up()
      }
    }
    try {
      for (const brief of workshops) {
        if (process.argv.includes('--fromLamp') && !['lamp', 'pebble'].includes(brief.id)) continue
        await page.goto(base + '?tutorial=workshops', { timeout: 60000 })
        await page.locator('.workshops').waitFor()
        assert.equal(await page.locator('.demo-choices button').count(), 3)
        if (brief.id === 'dial') await check('learn')
        await click(btn('Start workshop · ' + brief.title))
        await btn('Start workshop').waitFor()
        assert.equal(await page.locator('.review-lesson b').textContent(), brief.title)
        await check(brief.id + '-preview')
        await click(btn('Start workshop'))
        const bar = page.locator('.workshop-guide.running')
        const done = page.locator('.workshop-guide.complete')
        await bar.waitFor()
        await check(brief.id + '-task')
        const start = async () => click(bar.getByRole('button', { name: brief.tool, exact: true }))
        await start()
        if (brief.id === 'pebble') {
          await btn('Mirror X').waitFor()
          const other = btn('Show other bodies')
          assert.equal(await other.getAttribute('aria-pressed'), 'true')
          await click(other)
          assert.equal(await other.getAttribute('aria-pressed'), 'false')
          await stroke()
          await page.locator('[data-grip="0"]').waitFor()
          await click(btn('Undo stroke'))
          await click(other)
          await click(btn('Mirror X'))
          await check('sculpt')
          await stroke()
          await page.locator('[aria-label="Undo stroke"]:enabled').waitFor()
          await page.locator('[data-grip="1"]').waitFor()
          await click(btn('Smooth'))
          await stroke()
          await page.locator('[data-grip="2"]').waitFor()
          await click(btn('Undo stroke'))
          await page.locator('[data-grip="1"]').waitFor()
          await click(btn('Redo stroke'))
          await page.locator('[data-grip="2"]').waitFor()
          await click(btn('Apply sculpt'))
        } else if (brief.id === 'lamp') {
          await input('Loft section').selectOption('3')
          await input('Section diameter').fill('90')
          await input('Section diameter').press('Enter')
          await page.locator('.loft-apply button:enabled').waitFor()
          await check('loft')
          await click(btn('Update loft'))
        } else {
          const values = { dial: ['36 mm'], flange: ['8', '84 mm'], tray: ['57 mm', '3 mm'] }[brief.id]
          if (brief.id === 'dial') {
            await input('Expression 1').fill('32 mm')
            await click(btn('Apply changes'))
            await bar.waitFor()
            await start()
          }
          for (const [i, v] of values.entries()) await input('Expression ' + (i + 1)).fill(v)
          await check(brief.id + '-variables')
          await click(btn('Apply changes'))
        }
        await done.waitFor()
        assert.equal(await done.locator('span').textContent(), brief.result)
        await check(brief.id + '-done')
        await click(page.locator('button[title="Undo"]'))
        await bar.waitFor()
        await click(page.locator('button[title="Redo"]'))
        await done.waitFor()
        await click(done.getByRole('button', { name: 'Review' }))
        await page.locator('.design-review-main .workshop-tip').waitFor()
        await check(brief.id + '-submission')
        assert.ok(
          (await page.locator('.design-review-main .workshop-tip').innerText()).includes(brief.challenge),
        )
        console.log(width, brief.id, 'real controls, check, undo, redo and follow-up passed')
      }
      await page.goto(base + '?workshop=tray', { timeout: 60000 })
      await btn('Start workshop').waitFor()
      await click(page.locator('.dialog.agent').getByRole('button', { name: 'Workshops', exact: true }))
      await page.locator('.workshops').waitFor()
      await click(btn('Guided builds'))
      await page.locator('.lesson-search').waitFor()
      assert.deepEqual(errors, [])
    } catch (e) {
      await shot('failed')
      console.error(
        width,
        errors,
        await page.locator('.workshop-guide,.agent-alert,.error,.sculpt-error,.loft-apply').allTextContents(),
      )
      throw e
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
