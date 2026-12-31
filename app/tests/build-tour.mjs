import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const base = process.argv[2] || 'http://127.0.0.1:5281/'
const offline = process.argv.includes('--offline')
const destination = process.env.PTP_GUIDE_DIR
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  for (const [width, height] of [
    [1366, 840],
    [320, 568],
  ]) {
    const mobile = width < 400
    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: mobile,
      isMobile: mobile,
    })
    const page = await context.newPage()
    page.setDefaultTimeout(14000)
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const click = async (node) => (mobile ? node.tap() : node.click())
    const tap = async (name) => click(btn(name))
    const shot = async (name) => {
      if (destination) await page.screenshot({ path: `${destination}/tour-${width}-${name}.png` })
    }
    const library = () =>
      page.evaluate(() =>
        JSON.parse(
          localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))) || '[]',
        ),
      )
    const select = page.getByLabel('Build step', { exact: true })
    const ready = async (number, title) => {
      await page.locator('.tour-scene[aria-busy=false] canvas[tabindex]').waitFor()
      assert.equal(await select.inputValue(), String(number - 1))
      assert.equal(await page.locator('.tour-info h3').innerText(), title)
      assert.equal(
        await page
          .locator('.tour-scene canvas[tabindex]')
          .evaluate((el) => el.getContext('webgl2').isContextLost()),
        false,
      )
      const overflow = await page
        .locator('.dialog.agent,.agent-inset,.tour-nav,.tour-info,.review-left,.tour-commit')
        .evaluateAll((nodes) =>
          nodes.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className),
        )
      assert.deepEqual(overflow, [])
      await page.waitForTimeout(160)
    }
    const open = async (q) => {
      await page.goto(base + q, { timeout: 60000 })
      await btn('How it’s built').waitFor({ timeout: 50000 })
      await tap('How it’s built')
    }
    try {
      await page.goto(base + '?example=bearing')
      await btn('Project menu').waitFor()
      await page.waitForFunction(() =>
        Object.keys(localStorage).some((k) => k.endsWith('.designs.v1') && JSON.parse(localStorage[k])?.length),
      )
      const initial = (await library())[0]
      await open('?starter=dial')
      if (offline) {
        await page.waitForFunction(() => !!navigator.serviceWorker.controller)
        await context.setOffline(true)
      }
      await ready(1, 'Mounting plate')
      assert.ok(await btn('Before').isDisabled())
      await tap('Next feature')
      await ready(2, 'Four mounting holes')
      assert.match(await page.locator('.tour-info').innerText(), /counterbore/)
      assert.match(await page.locator('.tour-effect').innerText(), /Removed/)
      await shot('holes')
      await tap('Before')
      const scene = page.locator('.tour-scene')
      assert.equal(await scene.getAttribute('data-pose'), 'before')
      await shot('before')
      await tap('After')
      assert.equal(await scene.getAttribute('data-pose'), 'after')
      await tap('Next feature')
      await ready(3, 'Shaft opening')
      const info = await page.locator('.tour-links').innerText()
      assert.match(info, /30.5 mm/)
      assert.match(info, /Bore = Shaft \+ 2 \* Gap/)
      if (mobile) {
        await tap('Step details ↓')
        await page.locator('.tour-links').waitFor()
      }
      await shot('formula')
      await tap('5 · Bearing bore')
      await ready(5, 'Bearing bore')
      await tap('Previous feature')
      await ready(4, 'Bearing ring')
      await select.selectOption('8')
      await ready(9, 'Inlaid indicator')
      assert.ok(await btn('Next feature').isDisabled())
      await tap('Draft')
      await click(page.locator('.review-parts button').first())
      await tap('Show build step for Shaft opening')
      await ready(3, 'Shaft opening')
      assert.equal((await library())[0].id, initial.id)
      await tap('Edit in full copy')
      await page.locator('.properties').waitFor()
      const [project, previous] = await library()
      assert.equal(previous.id, initial.id)
      assert.equal(project.features.length, 9)
      assert.equal(project.selected, 'socket')
      assert.equal(project.parameters.links.length, 8)
      await shot('editing')
      await open('?workshop=pebble')
      await ready(1, 'Hand-shaped shell')
      assert.match(await page.locator('.tour-info').innerText(), /9 brush marks/)
      await tap('Next feature')
      await ready(2, 'Grille pocket')
      await shot('pocket')
      await tap('Draft')
      await btn('Start workshop').waitFor()
      await open('?starter=lamp')
      await select.selectOption('2')
      await ready(3, 'Lofted shade')
      assert.match(await page.locator('.tour-info').innerText(), /sections/)
      await shot('loft')
      assert.equal((await library())[0].id, project.id)
      assert.deepEqual(errors, [])
      console.log(
        width,
        'Build tour, before and after, linked bores, full copy, sculpted shell and loft passed.',
        offline ? 'Offline.' : '',
      )
    } catch (error) {
      await shot('issue')
      console.error(errors, (await page.locator('.dialog.agent').allTextContents()).join().slice(-650))
      throw error
    } finally {
      await context.close()
    }
  }
} finally {
  await browser.close()
}
