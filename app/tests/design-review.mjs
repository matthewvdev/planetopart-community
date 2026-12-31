// Verify real drafts, ordinary manual edits and the local review pack in a disposable profile.
import { chromium } from 'playwright-core'
import { unzipSync, strFromU8 } from 'fflate'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { readDrawing } from '../src/model.ts'
const base = process.argv[2] || 'http://127.0.0.1:5280/'
const directory = process.env.PTP_GUIDE_DIR
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  for (const [width, height] of [
    [1366, 850],
    [320, 630],
  ]) {
    const small = width < 720
    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: small,
      acceptDownloads: true,
    })
    const page = await context.newPage()
    page.setDefaultTimeout(14000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const btn = (name) => page.getByRole('button', { name, exact: true })
    const click = (loc) => (small ? loc.tap() : loc.click())
    const save = async (loc) => {
      const [download] = await Promise.all([page.waitForEvent('download'), click(loc)])
      return readFile(await download.path())
    }
    const library = () =>
      page.evaluate(() =>
        localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))),
      )
    const shot = async (name) => {
      if (directory) await page.screenshot({ path: directory + '/review-' + width + '-' + name + '.png' })
    }
    const panel = page.locator('.dialog.designReview')
    const layout = async (name) => {
      await shot(name)
      assert.deepEqual(
        await page
          .locator(
            '.designReview,.design-review-main,.design-review-top,.design-review-end,.diff,.diff-choose,.difference-list,.listed-item',
          )
          .evaluateAll((els) =>
            els.filter((el) => el.scrollWidth > el.clientWidth + 1).map((el) => el.className),
          ),
        [],
      )
    }
    try {
      await page.goto(base + '?starter=dial', { timeout: 60000 })
      const original = await save(btn('Save project'))
      await click(btn('Open editable copy'))
      await click(page.locator('.handoff').getByText('Variables', { exact: true }))
      await page.getByLabel('Expression 1', { exact: true }).fill('36 mm')
      await click(btn('Apply changes'))
      await page.locator('.dialog.variables').waitFor({ state: 'hidden' })
      await click(btn('Dismiss editing tip'))
      const current = await library()
      await click(btn('Project menu'))
      await click(btn('Design review'))
      await panel.locator('.listed-item').first().waitFor()
      assert.equal(await panel.locator('.listed-item').count(), 4)
      assert.ok((await panel.locator('.diff-count').innerText()).includes('2 variable changes'))
      await layout('overview')
      const csv = (await save(btn('Parts CSV'))).toString()
      assert.ok(csv.includes('Dial shaft') && !csv.includes('Shaft + 2'))
      const zip = unzipSync(await save(btn('Save review ZIP')))
      assert.deepEqual(Object.keys(zip).sort(), ['parts.csv', 'review.html'])
      assert.equal(Buffer.from(zip['parts.csv']).toString(), csv)
      assert.ok(!strFromU8(zip['review.html']).includes('Shaft + 2'))
      assert.ok(strFromU8(zip['review.html']).includes('data:image/png;base64,'))
      await click(btn('Clear comparison'))
      await click(btn('Before last edit'))
      await panel.locator('.diff-count').waitFor()
      assert.equal(await panel.locator('.diff-count').innerText(), '3 body changes · 2 variable changes')
      await page
        .getByLabel('Compare a project file')
        .setInputFiles({ name: 'Before.planetopart', mimeType: 'application/octet-stream', buffer: original })
      await panel.getByText('From Indexing dial', { exact: true }).waitFor()
      await panel.locator('.diff-count').scrollIntoViewIfNeeded()
      await layout('changes')
      assert.equal(await panel.locator('.diff-count').innerText(), '3 body changes · 2 variable changes')
      await page.getByLabel('Design intent').fill('Preserve the 0.25 mm radial clearance')
      await page.getByLabel('Questions for review').fill('Verify the new shaft & bore sizes. <draft>')
      await click(page.getByLabel('Include named variables', { exact: false }))
      await click(page.getByLabel('Include the full editable project'))
      await panel.locator('.project-alert').scrollIntoViewIfNeeded()
      await layout('notes')
      const data = await save(btn('Save review ZIP'))
      const all = unzipSync(data)
      assert.deepEqual(Object.keys(all).sort(), ['design.planetopart', 'parts.csv', 'review.html'])
      const doc = readDrawing(JSON.parse(strFromU8(all['design.planetopart'])))
      assert.equal(doc.features.find((f) => f.id === 'fit').w, 36.5)
      const report = strFromU8(all['review.html'])
      assert.ok(report.includes('Shaft + 2 * Gap'))
      assert.ok(
        report.includes('0.25 mm radial clearance') && report.includes('&amp; bore sizes. &lt;draft&gt;'),
      )
      assert.ok(report.includes('Bearing bore / Diameter 30.5 → 36.5 mm'))
      assert.equal(await library(), current)
      if (directory && !small) {
        const file = resolve(directory, 'review.html')
        await writeFile(file, report)
        await writeFile(resolve(directory, 'Indexing-dial-review.zip'), data)
        const local = await context.newPage()
        const http = []
        local.on('request', (r) => {
          if (/^https?:/.test(r.url())) http.push(r.url())
        })
        await local.goto(pathToFileURL(file).href)
        assert.equal(await local.locator('script').count(), 0)
        assert.ok(await local.locator('img').evaluate((i) => i.naturalWidth === 620))
        assert.deepEqual(http, [])
        await local.screenshot({ path: resolve(directory, 'report.png'), fullPage: true })
        await local.pdf({
          path: resolve(directory, 'review-proof.pdf'),
          format: 'Letter',
          printBackground: true,
        })
        await local.close()
      }
      await click(panel.locator('.section-h button'))
      await panel.waitFor({ state: 'hidden' })
      if (!small) {
        await click(page.locator('header button').filter({ hasText: 'Export' }))
        await click(page.locator('.dialog.export .format').filter({ hasText: 'Design review' }))
        await panel.waitFor()
        await layout('export')
        assert.equal(
          await page.getByLabel('Design intent').inputValue(),
          'Preserve the 0.25 mm radial clearance',
        )
        assert.equal(await page.getByLabel('Include the full editable project').isChecked(), false)
      }
      assert.deepEqual(errors, [])
      console.log(width, 'change detection, local reference, safe report, opt-in project, CSV and ZIP passed')
    } catch (e) {
      await shot('failed')
      console.error(width, errors, await panel.locator('.error,.diff-count').allTextContents())
      throw e
    } finally {
      await context.close()
    }
  }
} finally {
  await browser.close()
}
