// Exercise the single-file build and a user-relinked build on an opaque origin.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { readFile } from 'node:fs/promises'
import { readDrawing } from '../src/model.ts'
import { unpackDrawing } from '../src/projectIO.ts'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  for (const file of process.argv.slice(2)) {
    const page = await browser.newPage({ viewport: { width: 1236, height: 860 }, acceptDownloads: true })
    const issues = []
    page.setDefaultTimeout(27000)
    page.on('pageerror', (e) => issues.push(e.message.slice(0, 200)))
    page.on('request', (r) => {
      if (/^https?:/.test(r.url())) issues.push(r.url().slice(0, 70))
    })
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const url = pathToFileURL(resolve(file)).href
    try {
      for (const id of ['lamp', 'pebble', 'dial']) {
        await page.goto(url + '?starter=' + id, { timeout: 60000 })
        await page.locator('.review-view,.agent-alert').first().waitFor()
        assert.deepEqual(await page.locator('.agent-alert').allTextContents(), [])
        const [download] = await Promise.all([page.waitForEvent('download'), btn('Save project').click()])
        const doc = readDrawing(unpackDrawing(JSON.parse(await readFile(await download.path(), 'utf8'))))
        if (id === 'lamp') assert.ok(doc.features.find((f) => f.loft)?.mesh)
        if (id === 'pebble') assert.ok(doc.features.find((f) => f.sculpted)?.mesh)
        if (id === 'dial') assert.equal(doc.parameters.links.length, 8)
        await btn('Open editable copy').click()
        await page.locator('.handoff').waitFor()
        if (id === 'pebble') {
          await page.locator('.handoff button').filter({ hasText: 'Sculpt' }).click()
          await btn('Apply sculpt').waitFor()
        }
        assert.deepEqual(issues, [])
        console.log(file, id, 'built and exported on file://')
      }
    } catch (e) {
      console.error(issues, await page.locator('.agent-alert,.sculpt-error').allTextContents())
      throw e
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}
