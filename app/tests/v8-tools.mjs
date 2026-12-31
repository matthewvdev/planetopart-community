import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { v8Steps } from '../src/v8Steps.ts'
import { workV8Step } from './v8-workflow.mjs'

const url = new URL(process.argv[2] || 'http://127.0.0.1:5582/')
url.searchParams.set('tutorial', 'v8')
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
async function check(width, height) {
  const mobile = width < 500
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile })
  page.setDefaultTimeout(9000)
  const errors = []
  page.on('pageerror', (e) => {
    console.error(e.message)
    errors.push(e.message)
  })
  const click = (loc) => (mobile ? loc.tap() : loc.click())
  const resume = async (task) => {
    await click(page.getByRole('button', { name: 'Pause tutorial' }))
    const catalog = new URL(url)
    catalog.searchParams.set('tutorial', 'builds')
    await page.goto(catalog.href)
    await click(page.locator('.build-row').filter({ hasText: 'V8 engine' }))
    await page.locator('.coach[data-task="' + task + '"]').waitFor()
  }
  const diameter = page.locator('.properties [aria-label="Diameter"]')
  await page.goto(url.href, { timeout: 30000 })
  try {
    for (const [i, { id: task }] of v8Steps.entries()) {
      const coach = page.locator('.coach[data-task="' + task + '"]')
      await coach.waitFor()
      const next = coach.locator('.coach-go')
      assert.ok(await next.isDisabled(), task)
      if (task === 'v8-rod') {
        // Wrong, unfinished work must survive Back, Next and pause/reload.
        if (mobile) await click(page.locator('[title="Items and properties"]'))
        await diameter.fill('8.4')
        await diameter.press('Enter')
        assert.ok(await next.isDisabled())
        if (mobile) await click(page.locator('[title="Close sidebar"]'))
        else {
          await click(coach.getByRole('button', { name: 'Previous instruction' }))
          await click(page.locator('.coach[data-task="v8-pin"] .coach-go'))
          await coach.waitFor()
          assert.equal(await diameter.inputValue(), '8.4')
        }
        await resume(task)
        if (mobile) await click(page.locator('[title="Items and properties"]'))
        assert.equal(await diameter.inputValue(), '8.4')
        assert.ok(await next.isDisabled())
        if (mobile) await click(page.locator('[title="Close sidebar"]'))
      }
      if (!mobile && task === 'v8-piston') {
        // A user who undoes the new stock has the same shape as a legacy
        // bookmark. Reload must not repopulate it. Recovery is explicit.
        await click(page.locator('[title="Undo"]'))
        await page.locator('.lesson-anchor[data-aim*=Redo]').waitFor()
        await resume(task)
        assert.match(await coach.innerText(), /Restart in a copy/)
        await click(coach.getByRole('button', { name: 'Step hint' }))
        await click(coach.getByRole('button', { name: 'Restart in a copy' }))
      }
      if (process.env.SHOT) {
        await page.waitForTimeout(300)
        await page.screenshot({ path: '/tmp/' + task + '-' + width + '.png' })
      }
      await workV8Step(page, task, mobile)
      assert.ok(await next.isEnabled(), task)
      if (!mobile && i === 0) {
        await page.keyboard.press('Control+z')
        await page.locator('.coach[data-checked=false]').waitFor()
        await page.keyboard.press('Control+Shift+z')
        await page.locator('.coach[data-checked=true]').waitFor()
      }
      console.log(width, task)
      await click(next)
    }
    await page.locator('.course-result strong').waitFor()
    assert.deepEqual(errors, [])
  } catch (e) {
    await page.screenshot({ path: '/tmp/v8-fail-' + width + '.png' })
    throw e
  } finally {
    await page.close()
  }
}
try {
  if (process.env.WIDTH !== '320') await check(1366, 900)
  if (process.env.WIDTH !== '1366') await check(320, 660)
} finally {
  await browser.close()
}
