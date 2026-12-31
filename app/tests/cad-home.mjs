// Run against a web distribution in a new browser profile. No reports or uploads.
import { workV8Step } from './v8-workflow.mjs'
import { workWatchStep } from './watch-workflow.mjs'
import { watchSteps } from '../src/watchSteps.ts'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { join } from 'node:path'
const base = new URL(process.argv[2] || 'http://127.0.0.1:5469/')
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const errors = []
async function inspect(width, height, course, slug, first, count) {
  const mobile = width < 600
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile })
  page.setDefaultTimeout(16000)
  const shot = async (id) => {
    if (process.argv[3]) await page.screenshot({ path: join(process.argv[3], id + width + '.png') })
  }
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const click = (loc) => (mobile ? loc.tap() : loc.click())
  const home = page.locator('.studio-home')
  const coach = page.locator('.coach')
  const read = () =>
    page.evaluate(() => {
      const key = Object.keys(localStorage).find((x) => x.endsWith('.designs.v1'))
      return JSON.parse(localStorage.getItem(key))[0]
    })
  const launch = (label) => click(btn(course + ' tutorial · ' + label))
  await page.goto(base.href)
  await home.waitFor()
  await btn('Guided builds').waitFor()
  await launch('Start')
  await page.locator('[data-task="' + first + '"]').waitFor()
  const original = await read()
  if (slug === 'watch') await workWatchStep(page, first, mobile, process.argv[3])
  else await workV8Step(page, first, mobile)
  await click(coach.locator('.coach-go:enabled'))
  const saved = await read()
  assert.equal(saved.id, original.id)
  assert.ok(saved.features.length > 0)
  await shot('step')
  if (mobile) {
    for (const w of [320, 360, 390, 485, 510, width]) {
      await page.setViewportSize({ width: w, height })
      const bad = await page
        .locator('header button:visible, .view-actions button:visible')
        .evaluateAll((items) =>
          items
            .filter((el) => {
              const r = el.getBoundingClientRect()
              return r.width < 44 || r.height < 44 || r.x < 0 || r.right > innerWidth + 0.5
            })
            .map((el) => [el.title, el.offsetWidth, el.offsetHeight]),
        )
      assert.deepEqual(bad, [], 'Mobile controls ' + w + ' ' + JSON.stringify(bad))
    }
  }
  await click(page.locator('header .brand img'))
  await home.waitFor()
  await shot('returned')
  await launch('Resume 2/' + count)
  await coach.waitFor()
  assert.deepEqual(await read(), saved)
  await click(btn('Home view'))
  await coach.waitFor()
  await click(btn('CAD home'))
  await home.waitFor()
  await page.reload()
  await home.waitFor()
  await launch('Resume 2/' + count)
  await coach.waitFor()
  assert.deepEqual(await read(), saved)
  if (slug === 'watch') {
    await workWatchStep(page, 'watch-raise', mobile, process.argv[3])
    await click(coach.locator('.coach-go:enabled'))
    await workWatchStep(page, 'watch-chamfer', mobile, process.argv[3])
    await shot('case')
  }
  const task = await coach.getAttribute('data-task')
  await click(btn('Step hint'))
  const ref = page.getByRole('link', { name: 'Printable guide' })
  const popup = page.waitForEvent('popup')
  await click(ref)
  const guide = await popup
  await guide.locator('#' + task).waitFor()
  assert.equal(guide.url(), new URL('guides/' + slug + '/#' + task, base).href)
  assert.equal(await guide.locator('section[id]').count(), count)
  await guide.locator('.start').click()
  await guide.locator('[data-task="' + first + '"]').waitFor()
  await guide.close()
  await click(btn('Close tutorial details'))
  await click(btn('Project menu'))
  await page.locator('.dialog.project').waitFor()
  await page.keyboard.press('Escape')
  await click(btn('CAD home'))
  await home.waitFor()
  await click(btn(course))
  await home.waitFor({ state: 'hidden' })
  assert.equal(await coach.count(), 0)
  assert.equal((await read()).features.length, slug === 'watch' ? 231 : 264)
  console.log(width, slug, 'logo, view reset, house, saved progress, print guide and editable example passed.')
  await page.close()
}
try {
  await inspect(390, 844, 'Mechanical wristwatch', 'watch', 'watch-outline', watchSteps.length)
  await inspect(1366, 850, 'V8 engine', 'v8', 'v8-pin', 18)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
