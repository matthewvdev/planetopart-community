// Exercise the pointers themselves, including taps through their transparent centers.
import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const engine = process.argv[2] || 'chrome'
const url = process.argv.find((s) => s.startsWith('http')) || pathToFileURL('standalone/index.html').href
const output = process.env.PTP_GUIDE_DIR || '../test-guidance'
await mkdir(output, { recursive: true })
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const errors = []
const sizes = [
  [390, 844],
  [320, 568],
  [768, 1024],
  [844, 390],
  [1370, 865],
]
const just = process.argv
  .find((s) => s.startsWith('--only='))
  ?.slice(7)
  ?.split(',')
  .map(Number)
try {
  for (const [width, height] of sizes) {
    if (just && !just.includes(width)) continue
    const touch = width < 1000
    const page = await browser.newPage({
      viewport: { width, height },
      hasTouch: touch,
      reducedMotion: width === 320 ? 'reduce' : 'no-preference',
    })
    page.setDefaultTimeout(14000)
    const log = (...s) => console.log(engine, width, ...s)
    // Keep a local Vite reload from interrupting a half-finished sketch.
    if (url.startsWith('http')) await page.routeWebSocket('**/*', () => {})
    page.on('pageerror', (e) => errors.push(e.message))
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const field = (name) => page.getByLabel(name, { exact: true })
    const wait = (ms = 360) => page.waitForTimeout(ms)
    const shoot = async (k) => page.screenshot({ path: output + '/' + engine + '-' + width + '-' + k + '.png' })
    const cue = async (id, wanted, hit = false) => {
      await wait(430)
      const a = page.locator('.lesson-anchor:visible')
      await a.waitFor({ timeout: 5000 })
      const data = await a.evaluate((n) => {
        const rect = n.getBoundingClientRect(),
          x = rect.x + rect.width / 2,
          y = rect.y + rect.height / 2
        const top = document.elementFromPoint(x, y),
          b = n.querySelector('svg').getBoundingClientRect()
        const label = document.querySelector('.coach-copy span')
        const bar = document.querySelector('.coach-line')
        return {
          key: n.dataset.aim,
          labelClear: n.dataset.field !== 'yes' || n.querySelector('span').hidden,
          x,
          y,
          top: top?.getAttribute('aria-label') || top?.tagName,
          pass: !top?.closest('.lesson-pointer'),
          arrow: b.left >= -1 && b.top >= -1 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1,
          copy: label.scrollHeight <= label.clientHeight + 2 && bar.scrollWidth <= bar.clientWidth + 2,
          animations: n.getAnimations({ subtree: true }).length,
        }
      })
      log(id, JSON.stringify(data))
      await shoot(id)
      if (wanted) assert.match(data.key, wanted)
      assert.ok(data.pass && data.copy && data.arrow && data.labelClear, JSON.stringify(data))
      if (width === 320) assert.equal(data.animations, 0)
      if (hit) {
        if (touch) await page.touchscreen.tap(data.x, data.y)
        else await page.mouse.click(data.x, data.y)
        await wait(155)
      }
      return data.key
    }
    const enter = async (name, value) => {
      const el = field(name)
      await el.fill(String(value))
      await el.press('Enter')
      await wait()
    }
    try {
      await page.goto(url + '?tutorial=controller')
      await page.locator('.coach[data-task=outline]').waitFor({ timeout: 55000 })
      await wait(580)
      const dot1 = /data-target="1"/
      await cue('01-start', dot1, true)
      await cue('02-corner', /data-target="2"/, true)
      await cue('03-next', /coach-go/, true)
      await cue('04-height', /Handle dimension|Tool amount/, true)
      await enter('Handle dimension', 28)
      await cue('05-continue', /coach-go/, true)
      const props = await cue('06-properties', /Corner radius|Items and properties|Open sidebar/)
      if (!props.includes('Corner radius')) {
        await cue('06-open', /Items and properties|Open sidebar/, true)
        await cue('07-radius', /Corner radius/)
      }
      await enter('Corner radius', 7)
      const close = await cue('08-ready', /Chamfer|Close sidebar/, true)
      if (close.includes('Close sidebar')) await cue('09-chamfer', /Chamfer/, true)
      await wait(510)
      if (await page.locator('.coach[data-task=bevel][data-checked=false]').count()) {
        await cue('10-distance', /Handle dimension|Tool amount|Distance/)
        await enter('Handle dimension', 2)
      }
      await page.locator('.coach[data-task=bevel][data-checked=true]').waitFor()
      await cue('11-top', /coach-go/)
      const stroke = page.locator('.lesson-rim path')
      if (width >= 1024 || width === 390) await stroke.waitFor({ state: 'visible', timeout: 3000 })
      await btn('Step hint').click()
      await btn('Hide guide arrows').click()
      await wait(200)
      assert.equal(await page.locator('.lesson-pointer').count(), 0)
      if (!(await btn('Show guide arrows').isVisible())) await btn('Step hint').click()
      await btn('Show guide arrows').click()
      if (await page.locator('.coach-pop').isVisible()) await btn('Step hint').click()
      await cue('12-resume', /coach-go/, true)
      await cue('13-face', dot1, true)
      await cue('14-path', /Path on face/, true)
      await cue('15-next', /coach-go/, true)
      for (const [i, n] of [1, 2, 3, 1].entries())
        await cue('16-' + i, new RegExp('data-target="' + n + '"'), true)
      await cue('17-filled', /coach-go/, true)
      await cue('18-pick', /data-area/, true)
      await page.locator('[data-profile-pull=ready]').waitFor()
      await cue('19-pull', /Handle dimension|Tool amount|Region operation/)
      log('PASS guided actions')
    } catch (e) {
      await shoot('failed')
      log(
        'FAIL',
        String(e).slice(0, 270),
        (
          await page
            .locator('.coach')
            .innerText()
            .catch(() => '-')
        ).slice(0, 210),
      )
      errors.push(String(width) + ' ' + e.message.slice(0, 160))
    } finally {
      await page.close()
    }
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
