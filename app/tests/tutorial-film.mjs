// The editor and its media use the same origin. This host deliberately ignores
// Range requests to exercise chapter seeking on static hosts and cached files.
import { createServer } from 'node:http'
import { join, extname } from 'node:path'
import { readFile, readdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const files = new Set(['/', '/index.html', '/sw.js', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'])
for (const file of await readdir('dist/assets')) files.add('/assets/' + file)
files.add('/guides/')
files.add('/guides/PlaneToPart-workshops.zip')
files.add('/connect/planetopart.mjs')
for (const file of await readdir('dist/guides', { withFileTypes: true })) {
  if (file.isDirectory()) files.add('/guides/' + file.name + '/')
}
const mime = {
  '.js': 'text/javascript',
  '.wasm': 'application/wasm',
  '.css': 'text/css',
  '.html': 'text/html',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
}
let available = false,
  movies = 0
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname
  if (!files.has(path)) return res.writeHead(404).end()
  const file = path.endsWith('/') ? path + 'index.html' : path
  if (file.endsWith('.mp4')) {
    movies++
    if (!available) return res.writeHead(503).end()
  }
  res.writeHead(200, {
    'Content-Type': mime[extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  })
  res.end(await readFile(join('dist', file)))
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const home = 'http://127.0.0.1:' + server.address().port + '/'
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  const page = await browser.newPage({ viewport: { width: 360, height: 690 }, hasTouch: true, isMobile: true })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  const toggle = page.locator('.film-toggle')
  const jump = async (index, at) => {
    await page.locator('.course-film li button').nth(index).tap()
    await page.waitForFunction(
      (at) => {
        const movie = document.querySelector('.course-film video')
        return (
          movie &&
          !movie.paused &&
          movie.currentTime >= at + 0.1 &&
          movie.currentTime < at + 4 &&
          movie.videoWidth === 1600
        )
      },
      at,
      { timeout: 6500 },
    )
    await page.locator('video').evaluate((v) => v.pause())
    assert.ok(
      await page.locator('.dialog.learn .section-h .icon').evaluate((el) => {
        const b = el.getBoundingClientRect()
        return el.contains(document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2))
      }),
      'Close should remain visible above the film',
    )
  }
  const design = () =>
    page.evaluate(() => localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))))
  await page.goto(home + '?tutorial=learn')
  await page.locator('.controller-chapters summary').tap()
  await toggle.waitFor()
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  const before = await design()
  assert.equal(movies, 0, 'movie is optional at install')
  await toggle.tap()
  await page.locator('.film-error').waitFor()
  assert.equal(await page.locator('.course-film li').count(), 7)
  assert.equal(movies, 1)
  await toggle.tap()
  available = true
  await toggle.tap()
  await jump(3, 21.62)
  await jump(6, 51.75)
  assert.equal(movies, 2)
  assert.equal(await design(), before)
  await page.keyboard.press('Escape')
  await page.locator('.dialog.learn').waitFor({ state: 'hidden' })
  await page.context().setOffline(true)
  await page.goto(home + '?tutorial=learn', { waitUntil: 'domcontentloaded' })
  await page.locator('.controller-chapters summary').tap()
  await toggle.tap()
  await jump(4, 28.34)
  assert.equal(movies, 2)
  assert.equal(await design(), before)
  assert.deepEqual(errors, [])
  console.log('Passed on-demand video, offline steps, retry, chapter seeking, sticky Close and offline replay.')
} finally {
  await browser.close()
  server.close()
}
