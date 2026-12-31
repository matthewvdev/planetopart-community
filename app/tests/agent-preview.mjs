import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { starters } from '../src/agent/templates.ts'
const base = process.argv[2] || 'http://127.0.0.1:5280/'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const directory = process.env.PTP_GUIDE_DIR
try {
  for (const width of [1366, 320]) {
    const errors = []
    const mobile = width < 760
    const page = await browser.newPage({ viewport: { width, height: mobile ? 620 : 840 }, hasTouch: mobile })
    page.setDefaultTimeout(14000)
    const click = (locator) => (mobile ? locator.tap() : locator.click())
    const shot = async (name) => {
      if (directory) await page.screenshot({ path: directory + '/agent-' + width + '-' + name + '.png' })
    }
    const btn = (name) => page.getByRole('button', { name, exact: true })
    page.on('console', (m) => {
      if (['error', 'warning'].includes(m.type())) console.log(width, m.type(), m.text().slice(0, 260))
    })
    page.on('pageerror', (e) => errors.push(e.message.slice(0, 360)))
    page.on('requestfailed', (r) => {
      if (!r.url().startsWith('blob:')) console.log('Failed', r.url().slice(0, 100), r.failure())
    })
    const overflow = async () => {
      const overflow = await page
        .locator('.dialog.agent,.agent-inset,.review-right,.agent-config,.agent-prompt,.review-variable')
        .evaluateAll((elements) =>
          elements.filter((el) => el.scrollWidth > el.clientWidth + 2).map((el) => el.className),
        )
      assert.deepEqual(overflow, [])
    }
    try {
      await page.goto(base + '?home=1', { timeout: 50000 })
      await click(btn('Connect agent'))
      await click(btn('Test server'))
      await page.getByText('Server ready', { exact: false }).waitFor()
      await shot('connect')
      await overflow()
      await click(btn('Review test dial'))
      await btn('Open editable copy').waitFor({ timeout: 50000 })
      assert.equal(await page.getByLabel('Shaft formula').inputValue(), '36')
      await page.locator('.review-variable output').filter({ hasText: '36.5' }).waitFor()
      assert.equal(await page.locator('.review-parts button').count(), 4)
      assert.equal(await page.locator('.review-lesson').filter({ hasText: 'MCP server' }).count(), 1)
      await shot('probe')
      await overflow()
      await page.getByLabel('Shaft formula').fill('40')
      await click(btn('Rebuild preview'))
      await page.locator('.review-variable output').filter({ hasText: '40.5' }).waitFor()
      console.log(width, 'Server dial rebuilt with linked 40.5 mm holes')
      await click(btn('Setup'))
      for (const { id, title } of starters) {
        await page.getByLabel('Choose an agent example').selectOption(id)
        await click(btn('Try without an agent'))
        await page.locator('.review-view,.agent-alert').first().waitFor({ timeout: 50000 })
        const problem = await page.locator('.agent-alert').allTextContents()
        assert.deepEqual(problem, [], title + ' · ' + problem.join())
        await page.waitForTimeout(400)
        await shot(id)
        assert.equal(await page.locator('.review-view canvas[tabindex]').count(), 1)
        await overflow()
        await click(btn('Explode'))
        await page.waitForTimeout(200)
        if (id === 'dial') await shot(id + '-apart')
        await click(btn('Assemble'))
        console.log(width, id, await page.locator('.review-checks').innerText())
        await click(btn('Setup'))
      }
      assert.deepEqual(errors, [])
    } catch (e) {
      await shot('failure')
      console.error(
        'page errors',
        errors,
        (await page.locator('.dialog.agent').allTextContents()).join().slice(-440),
      )
      throw e
    }
    await page.close()
  }
} finally {
  await browser.close()
}
