// Optional additional engines. Run with installed Playwright WebKit and Firefox.
import { webkit, firefox } from 'playwright-core'
import { preview } from 'vite'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const server = await preview({ preview: { host: '127.0.0.1', port: 5392 } })
const local = pathToFileURL('standalone/index.html').href
const hosted = server.resolvedUrls.local[0]
let failed = false
for (const engine of [webkit, firefox]) {
  let browser
  const name = engine.name()
  if(process.argv[2] && name!==process.argv[2])continue
  try {
    browser = await engine.launch({
      executablePath: process.env[name.toUpperCase() + '_BIN'],
      headless: true,
      timeout: 14000,
    })
    for (const url of [hosted, local]) {
      const phone = engine === webkit && url === hosted
      const page = await browser.newPage({
        viewport: phone ? { width: 390, height: 844 } : { width: 1230, height: 800 },
        hasTouch: phone,
        ...(phone ? { isMobile: true } : {}),
      })
      page.setDefaultTimeout(12000)
      page.on('pageerror', (e) => console.log(name, e.message.slice(0, 220)))
      page.on('console', (m) => {
        if (m.type() === 'error') console.warn(name, m.text().slice(0, 230))
      })
      await page.goto(url + '#editor')
      await page.locator('.arrow').waitFor().catch(async e=>{
        console.warn((await page.locator('body').innerText()).slice(0,540))
        console.warn('WebGL 2 support',await page.evaluate(()=>Boolean(document.createElement('canvas').getContext('webgl2'))))
        throw e
      })
      await page.waitForTimeout(800)
      await page.screenshot({ path: '../' + name + (phone ? '-mobile' : '') + '.png' })
      if (phone) await page.locator('header .add').tap()
      else await page.locator('header .new').click()
      await page.waitForTimeout(400)
      await page.getByRole('button', { name: 'Square', exact: true }).click()
      if (phone) {
        await page.touchscreen.tap(115, 355)
        await page.touchscreen.tap(225, 482)
      } else {
        await page.mouse.click(355, 375)
        await page.mouse.click(533, 516)
      }
      await page.waitForTimeout(450)
      const field = page.getByLabel('Tool amount')
      await field.fill('20')
      await field.press('Enter')
      await page.getByRole('button', { name: 'Chamfer', exact: true }).click()
      await page.waitForTimeout(550)
      assert.equal(await field.inputValue(), '2')
      console.log(name, url === hosted ? 'web' : 'local', 'square, extrusion and chamfer passed')
      await page.close()
    }
  } catch (e) {
    failed = true
    console.warn(name, String(e).slice(0, 450))
  } finally {
    await browser?.close()
  }
}
await server.close()
if (failed) process.exitCode = 1
