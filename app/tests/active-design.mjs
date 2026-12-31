// A large local library can outgrow the small localStorage fallback even
// while the authoritative IndexedDB archive still has plenty of room.
import { workBuildStep } from './build-tools.mjs'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const base = process.argv[2] || 'http://127.0.0.1:5281/'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  for (const mode of ['list', 'all']) {
    const page = await browser.newPage({ viewport: { width: 1050, height: 790 } })
    const issues = []
    page.on('pageerror', (e) => issues.push(e.message))
    const wait = async () => {
      await page.getByRole('button', { name: 'Project menu' }).waitFor()
      await page.locator('main[aria-busy="false"]').waitFor()
      await page.waitForFunction(() => !new URL(location.href).search)
    }
    await page.goto(base + '?example=bearing')
    await wait()
    const original = await page.title()
    await page.addInitScript((mode) => {
      const set = Storage.prototype.setItem
      Storage.prototype.setItem = function (k, v) {
        if (this === localStorage && (mode === 'all' || k.endsWith('.designs.v1')))
          throw new DOMException('Full cache', 'QuotaExceededError')
        return set.call(this, k, v)
      }
    }, mode)
    await page.goto(base + '?demo=watch')
    await page.locator('.example-demo.running').waitFor()
    await page.getByLabel('Dismiss quick demo').click()
    const current = await page.title()
    assert.notEqual(current, original)
    await page.reload()
    await wait()
    assert.equal(await page.title(), current, mode + ' quota brought back a different design')
    await page.goto(base + '?tutorial=tag')
    await page.locator('.coach').waitFor()
    await workBuildStep(page, 'tag-start', false)
    await page.locator('.coach-go:enabled').click()
    await page.locator('.coach[data-task="tag-corners"]').waitFor()
    const first = await page.locator('.coach').getAttribute('data-task')
    await page.reload()
    await wait()
    await page.locator('.coach').waitFor({ timeout: 3500 })
    assert.equal(await page.locator('.coach').getAttribute('data-task'), first)
    assert.ok(
      await page.evaluate(() => {
        return [localStorage, sessionStorage].some((source) =>
          Object.keys(source).some(
            (k) => k.endsWith('.learn.completed.v1:tag-start') && source.getItem(k) === '1',
          ),
        )
      }),
    )
    assert.deepEqual(issues, [])
    console.log(mode, 'quota, archived watch and active lesson survived reload')
    await page.close()
  }
} finally {
  await browser.close()
}
