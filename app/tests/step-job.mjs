import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const { exportSTEP } = await import(pathToFileURL('src/step.ts'))
const { base } = await import(pathToFileURL('src/model.ts'))
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 840 }, acceptDownloads: true })
const errors = [],
  downloads = [],
  workers = []
page.on('worker', (w) => workers.push(w))
page.on('pageerror', (e) => errors.push(e.message))
page.on('download', (d) => downloads.push(d))
const button = (name) => page.getByRole('button', { name, exact: true })
const begin = async () => {
  await page.locator('.export').first().click()
  await page.locator('.format').filter({ hasText: 'STEP' }).first().click()
}
page.setDefaultTimeout(28000)
const wait = (n = 450) => page.waitForTimeout(n)
try {
  // Creating a worker is insufficient. Some browsers reject module workers
  // from local files before the first instruction runs.
  await page.addInitScript(() => {
    window.solidJobs = { messages: 0, completed: 0, imported: 0, failures: 0 }
    window.Worker = class extends window.Worker {
      constructor(...args) {
        super(...args)
        this.addEventListener('message', (e) => {
          if (e.data?.notice) window.solidJobs.messages++
          if (e.data?.file?.size) window.solidJobs.completed++
          if (e.data?.positions?.length && e.data?.bounds?.length) window.solidJobs.imported++
        })
        this.addEventListener('error', () => {
          window.solidJobs.failures++
        })
      }
    }
  })
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await begin()
  await button('Cancel export').click()
  await wait()
  assert.equal(downloads.length, 0)
  assert.equal(await button('Cancel export').count(), 0)
  await button('Close').click()
  const waiting = page.waitForEvent('download', { timeout: engine === 'firefox' ? 65000 : 35000 })
  waiting.catch(() => {}) // The diagnostic on a failed click should be preserved.
  await begin()
  const file = readFileSync(await (await waiting).path())
  assert.equal(downloads.length, 1)
  assert.match(file.toString(), /CYLINDRICAL_SURFACE/)
  const stats = await page.evaluate(() => window.solidJobs)
  assert.equal(stats.failures, 0)
  assert.ok(
    stats.messages > 0 && stats.completed === 1,
    'Local worker failed to process the export. ' + JSON.stringify(stats),
  )
  // Use a cold editing session for import. A cached kernel can finish a
  // small file during the two frames Playwright checks click stability.
  await page.reload()
  await page.locator('.arrow').waitFor()
  await wait()
  const name = await page.title()
  const panel = { ...base, w: 130, d: 130, h: 5, radius: 1, size: 0 }
  const holes = Array.from({ length: 144 }, (_, i) => ({
    ...panel,
    id: 'h' + i,
    op: 'cut',
    shape: 'circle',
    x: (i % 12) * 10 - 55,
    y: Math.floor(i / 12) * 10 - 55,
    w: 5,
    d: 5,
    h: 9,
    z: -1,
    radius: 0,
  }))
  const large = Buffer.from(await (await exportSTEP([panel, ...holes])).arrayBuffer())
  await page.getByLabel('Project menu').click()
  const chooser = page.waitForEvent('filechooser')
  await button('Open file').click()
  // Dispatch as soon as the control is available. A small STEP model can
  // load faster than Playwright's post-stability scroll on a warm worker.
  const cancel = button('Cancel import').dispatchEvent('click')
  await (await chooser).setFiles({ name: 'New model.step', mimeType: 'application/step', buffer: large })
  await cancel
  await wait(900)
  assert.equal(await page.title(), name)
  assert.equal(await page.getByRole('dialog').count(), 0)
  await button('Base plate').click()
  assert.ok((await page.getByLabel('Width', { exact: true }).inputValue()) !== '0')
  // Require a real reply after importing a STEP. Under file:// a worker may
  // start successfully but fail when reading the first Blob.
  await page.getByLabel('Project menu').click()
  const retry = page.waitForEvent('filechooser')
  await button('Open file').click()
  await (await retry).setFiles({ name: 'Retry.step', mimeType: 'application/step', buffer: file })
  await page.waitForFunction(() => window.solidJobs.imported === 1, null, { timeout: 55000 })
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  if (engine === 'chrome') assert(workers.length > 0)
  assert.deepEqual(errors, [])
  console.log(engine, 'STEP cancellation keeps active model and downloads intact. Retry wrote a solid.')
} catch (e) {
  if (!page.isClosed()) {
    await page.screenshot({ path: '../' + engine + '-job-error.png' }).catch(() => {})
    console.log(
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-390),
      errors,
    )
  }
  throw e
} finally {
  await browser.close()
}
