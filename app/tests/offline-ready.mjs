// Use a fresh, disposable browser profile. The restoration exercise only
// removes the editor shell, local server and a guide from this profile's cache.
import { unzipSync } from 'fflate'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const base = process.argv[2] || 'http://127.0.0.1:5281/'
if (!['127.0.0.1', 'localhost'].includes(new URL(base).hostname))
  throw Error('Run this test on the local release preview.')
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const context = await browser.newContext({ viewport: { width: 1366, height: 768 } })
  const page = await context.newPage()
  page.setDefaultTimeout(16000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const healthy = page.locator('.studio-home .offline-state[data-state=ready]')
  const shot = async (name) => {
    if (process.env.PTP_GUIDE_DIR)
      await page.screenshot({ path: process.env.PTP_GUIDE_DIR + '/offline-' + name + '.png' })
  }
  await page.goto(base + '?home=1')
  await healthy.waitFor({ timeout: 65000 })
  for (const [width, height] of [
    [1366, 768],
    [1440, 900],
    [1280, 720],
    [1024, 768],
    [390, 844],
    [320, 568],
  ]) {
    await page.setViewportSize({ width, height })
    await page.evaluate(async () => {
      await document.fonts.ready
      await Promise.all(Array.from(document.images, (i) => i.decode().catch(() => {})))
    })
    await shot(width)
    const size = await page.locator('.sample-actions').first().boundingBox()
    if (width >= 1280)
      assert.ok(size.y + size.height <= height + 1, width + 'px view, bottom at ' + (size.y + size.height))
    assert.ok(
      await page
        .locator('.studio-home,.studio-extra button,.studio-progress,.sample-actions button,.offline-state')
        .evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1)),
    )
  }
  await page.setViewportSize({ width: 1366, height: 768 })
  const removed = await page.evaluate(async () => {
    const name = (await caches.keys()).find((k) => k.includes('-editor-'))
    const cache = await caches.open(name)
    const keys = await cache.keys()
    const targets = keys.filter(
      (k) =>
        k.url === location.origin + '/' ||
        k.url.endsWith('/guides/watch/') ||
        k.url.endsWith('/connect/planetopart.mjs'),
    )
    return Promise.all(targets.map((k) => cache.delete(k)))
  })
  assert.deepEqual(removed, [true, true, true])
  await page.reload()
  await button('Restore files').waitFor()
  await shot('lost')
  await button('Restore files').click()
  await healthy.waitFor()
  await button('Connect agent').click()
  await page.locator('.offline-state.detailed[data-state=ready]').waitFor()
  await shot('repaired')
  await context.setOffline(true)
  await page.goto(base + 'index.html?home=1')
  await healthy.waitFor()
  await page.goto(base + 'guides/watch/index.html')
  await page.locator('h1').waitFor()
  await page.goto(base + 'guides/watch/')
  await page.locator('h1').waitFor()
  assert.ok(await page.evaluate(async () => (await fetch('/connect/planetopart.mjs')).ok))
  await page.goto(base + 'guides/workshops/')
  const [kit] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: /Download project files/ }).click(),
  ])
  const files = unzipSync(await readFile(await kit.path()))
  assert.equal(Object.keys(files).length, 32)
  assert.ok(files['Scenes/Exercises.html'])
  assert.ok(files['Scenes/mounting-plate.glb'])
  assert.ok(files['Scenes/pebble-layers.glb'])
  assert.ok(files['Scenes/dial.glb'])
  assert.ok(files['Models/dial.planetopart'])
  await page.goto(base + '?starter=lamp')
  await button('Open editable copy').click()
  await page.locator('.handoff').waitFor()
  await page.reload()
  await button('Project menu').click()
  await page.locator('.dialog.project .offline-state[data-state=ready]').waitFor()
  await page.goto(base + '?sculpt=1')
  await button('Raise').waitFor()
  await page.goto(base + '?demo=watch')
  await page.locator('.example-demo.running').waitFor()
  await page.goto(base + '?tutorial=tag')
  await page.locator('.coach[data-task="tag-start"]').waitFor()
  assert.deepEqual(errors, [])
  console.log(
    'Verified cache presence, loss and repair, then opened a lesson, the local server, a loft, saved project, sculpt, demo and workbook offline.',
  )
} finally {
  await browser.close()
}
