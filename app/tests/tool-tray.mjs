import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const page = await browser.newPage({
  viewport: { width: 1280, height: 840 },
  hasTouch: true,
  reducedMotion: 'reduce',
})
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(24000)
const wait = (n = 300) => page.waitForTimeout(n)
const snap = (tag) => page.screenshot({ path: '../' + engine + '-tray-' + tag + '.png' })
const nav = page.locator('nav.toolbar')
const visible = () =>
  nav.locator('.tool').evaluateAll((items) =>
    items
      .filter((el) => {
        const b = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(b.x + b.width * 0.5, b.y + b.height * 0.5))
      })
      .map((el) => el.innerText),
  )
try {
  const url =
    process.argv.find((value) => /^https?:/.test(value)) || pathToFileURL('standalone/index.html').href
  await page.goto(url + '#editor')
  await page.locator('.arrow').waitFor()
  for (const [width, height] of [
    [1280, 840],
    [1360, 768],
    [1280, 720],
    [1440, 900],
    [1024, 630],
    [390, 844],
    [386, 830],
    [360, 753],
    [344, 650],
    [320, 568],
    [844, 390],
    [1180, 820],
  ]) {
    await page.setViewportSize({ width, height })
    await wait(420)
    await snap(width)
    if (width <= 490) {
      const info = await page.evaluate(() => {
        const header = document.querySelector('header')
        const label = header.querySelector('.doc strong')
        return {
          total: header.scrollWidth,
          width: label.clientWidth,
          top: label.scrollHeight,
          clip: label.clientHeight,
          buttons: [...header.querySelectorAll('button')]
            .map((b) => b.getBoundingClientRect().width)
            .filter((w) => w > 0),
        }
      })
      assert.ok(
        info.width >= 43 &&
          info.top <= info.clip + 1 &&
          info.total <= width &&
          info.buttons.every((w) => w >= 44),
        width + ': ' + JSON.stringify(info),
      )
      await page.getByRole('button', { name: 'Project menu', exact: true }).tap()
      assert.equal(await page.locator('.project-title').innerText(), 'Bearing mount')
      await page.keyboard.press('Escape')
    }
    const all = await nav.locator('.tool').allInnerTexts()
    const seen = new Set(await visible())
    assert.ok(seen.has('Select'), String(width))
    if (width > 900 && height >= 720) {
      assert.equal(seen.size, all.length, 'all desktop tools should fit at ' + width)
      assert.equal(await nav.locator('.tool-page').count(), 0)
    }
    for (let i = 0; i < 10 && (await nav.locator('.tool-page:not(.start)').count()); i++) {
      const btn = nav.locator('.tool-page')
      if (width < 901) await btn.tap()
      else await btn.click()
      await wait()
      for (const item of await visible()) seen.add(item)
    }
    assert.equal(
      seen.size,
      all.length,
      'can page to all tools at ' + width + ' ' + all.filter((item) => !seen.has(item)),
    )
    if (await nav.locator('.tool-page').count()) {
      assert.ok((await visible()).includes('Plane'))
      await nav.locator('.tool-page.start').click()
      await wait()
      assert.ok((await visible()).includes('Select'))
    }
    console.log(width, height, seen.size + ' tools reachable')
  }
  assert.deepEqual(errors, [])
} catch (e) {
  console.log(errors, await visible())
  await snap('error')
  throw e
} finally {
  await browser.close()
}
