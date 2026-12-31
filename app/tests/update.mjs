import { libraryId } from '../scripts/library.mjs'
// Compare this distribution with a previous static export over one loopback origin.
// Pass the earlier dist directory to test a real release-to-release migration.
// Optionally pass the intermediate release directory after it to keep the
// same tab alive through two successful updates without reloading.
import { createServer } from 'node:http'
import { join, extname } from 'node:path'
import { readFile, readdir } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const prior = process.argv[2] || 'dist'
const intermediate = process.argv[3]
const types = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html',
  '.png': 'image/png',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
}
const cacheName = libraryId + '-editor-'
const key = libraryId + '.designs.v1'
let revision = 0
const files = new Set([
  '/',
  '/index.html',
  '/sw.js',
  '/connect/planetopart.mjs',
  '/manifest.webmanifest',
  '/guides/watch/',
  '/guides/PlaneToPart-workshops.zip',
  '/guides/v8/',
  '/icon-192.png',
  '/icon-512.png',
  '/assets/last-tool-xyz.js',
])
for (const dir of [prior, 'dist', intermediate].filter(Boolean)) {
  files.add('/guides/')
  for (const entry of await readdir(join(dir, 'guides'), { withFileTypes: true }).catch(() => []))
    if (entry.isDirectory()) files.add('/guides/' + entry.name + '/')
  for (const name of await readdir(join(dir, 'assets'))) files.add('/assets/' + name)
}
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname
  if (!files.has(path)) return res.writeHead(404).end()
  const root = revision === 0 ? prior : revision === 2 && intermediate ? intermediate : 'dist'
  const name = path.endsWith('/') ? path + 'index.html' : path
  let data
  try {
    if (path === '/assets/last-tool-xyz.js' && revision === 0) data = 'export default 141'
    else if (revision === 1 && path === '/icon-192.png') return res.writeHead(503).end()
    else if (revision === 7 && path.endsWith('.js') && path !== '/sw.js') {
      return res
        .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        .end(await readFile(join(root, 'index.html')))
    } else if (revision === 8 && path === '/') data = '<html><script src="assets/stale.js"></script></html>'
    else data = await readFile(join(root, name))
  } catch {
    return res.writeHead(404).end()
  }
  if (path === '/sw.js') {
    const version = cacheName + '190000000000' + revision
    data = data.toString().replace(new RegExp(cacheName + '[0-9]{13}'), version)
    if (revision === 0) data = data.replace('"icon-192.png"', '"icon-192.png","assets/last-tool-xyz.js"')
  }
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', types[extname(name)] || 'application/octet-stream')
  res.end(data)
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const home = 'http://127.0.0.1:' + server.address().port + '/'
let b
try {
  b = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
  const context = await b.newContext({ acceptDownloads: true })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(45000)
  const ready = async () => {
    await page.locator('.arrow').waitFor()
    await page.waitForFunction(() => navigator.serviceWorker.controller)
  }
  const doc = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k))[0], key)
  await page.goto(home + '?example=bearing&height=23')
  await ready()
  const setPlate = async (n) => {
    await page.getByRole('button', { name: 'Base plate', exact: true }).click()
    const input = page.getByLabel('Height', { exact: true })
    await input.fill(String(n))
    await input.press('Enter')
    await page.waitForFunction(([k, h]) => JSON.parse(localStorage.getItem(k))[0].features[0].h === h, [key, n])
    await page.waitForTimeout(450)
  }
  await setPlate(62)
  await page.screenshot({ path: '../plate-before.png' })
  const original = await doc()
  assert.equal(original.features.find((f) => f.id === 'boss').h, 23)
  const cached = () =>
    page.evaluate(async (prefix) => (await caches.keys()).filter((s) => s.startsWith(prefix)), cacheName)
  await page.evaluate(async () => {
    await caches.open('unrelated')
  })
  const update = () =>
    page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready
      return new Promise(async (resolve, reject) => {
        reg.addEventListener(
          'updatefound',
          () => {
            const w = reg.installing
            w.addEventListener('statechange', () => {
              if (w.state === 'activated' || w.state === 'redundant') resolve(w.state)
            })
          },
          { once: true },
        )
        try {
          await reg.update()
        } catch (e) {
          reject(e)
        }
      })
    })
  revision = 1
  assert.equal(await update(), 'redundant')
  assert.deepEqual(await cached(), [cacheName + '1900000000000'])
  assert.deepEqual(await doc(), original)
  for (const bad of [7, 8]) {
    revision = bad
    assert.equal(await update(), 'redundant')
    assert.deepEqual(await cached(), [cacheName + '1900000000000'])
    assert.deepEqual(await doc(), original)
  }
  revision = 2
  assert.equal(await update(), 'activated')
  assert.deepEqual(await cached(), [cacheName + '1900000000000', cacheName + '1900000000002'])
  if (intermediate) {
    // Leave the first release open through two updates, just as a designer might
    // do during a long editing session while another tab opens a new version.
    revision = 3
    assert.equal(await update(), 'activated')
    assert.deepEqual(await doc(), original)
  }
  await context.setOffline(true)
  assert.equal(
    await page.evaluate(async () => (await fetch('assets/last-tool-xyz.js')).text()),
    'export default 141',
  )
  assert.ok(await page.evaluate(async () => caches.has('unrelated')))
  const download = async () => {
    await page.locator('header .export').click()
    const promise = page.waitForEvent('download', { timeout: 95000 })
    await page.locator('.dialog.export .format').filter({ hasText: 'STEP' }).first().click()
    const output = await readFile(await (await promise).path(), 'utf8')
    assert.match(output, /MANIFOLD_SOLID_BREP/)
    await page.locator('.dialog.export').waitFor({ state: 'detached' })
  }
  await download()
  await page.reload()
  await ready()
  const repaired = structuredClone(original)
  repaired.features[2].through = true
  repaired.features[3].through = true
  assert.deepEqual(await doc(), repaired)
  await page.waitForTimeout(650)
  await page.screenshot({ path: '../plate-after.png' })
  await setPlate(85)
  const tall = await doc()
  assert.equal(tall.features[2].through, true)
  assert.equal(tall.features[3].through, true)
  assert.equal(tall.features[4].z, 80)
  assert.equal(tall.features[4].h, 5)
  assert.ok(!tall.features[4].through)

  await page.getByRole('button', { name: 'Project menu', exact: true }).click()
  const incoming = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Open file', exact: true }).click()
  const choice = await incoming
  assert.match(await choice.element().getAttribute('accept'), /svg/)
  await choice.setFiles({
    name: 'Marker.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg viewBox="0 0 30 20"><rect width="30" height="20"/></svg>'),
  })
  await page.getByRole('img', { name: 'Drawing preview' }).waitFor()
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await download()
  // A second offline tab can load the type engine and every bundled font
  // on demand, even if no lettering was used before the connection dropped.
  const lettering = await context.newPage()
  lettering.on('pageerror', (e) => errors.push(e.message))
  lettering.setDefaultTimeout(24000)
  await lettering.goto(home + '?tutorial=text')
  const face = await lettering.locator('[data-target="1"]>circle').first().boundingBox()
  await lettering.mouse.click(face.x + face.width / 2, face.y + face.height / 2)
  await lettering.locator('[title="Path on face"]').click()
  await lettering.locator('.path-tools [data-help-tool="Text"]').click()
  await lettering.waitForTimeout(980)
  const dot = await lettering.locator('[data-target="1"]>circle').first().boundingBox()
  await lettering.mouse.click(dot.x + dot.width / 2, dot.y + dot.height / 2)
  await lettering.getByLabel('Text', { exact: true }).fill('P8')
  await lettering.locator('.font-now').click()
  await lettering.waitForFunction(
    () => document.querySelectorAll('.font-list [role=option] svg path').length >= 10,
  )
  await lettering.locator('.font-now').click()
  await lettering.getByRole('button', { name: 'Done', exact: true }).click()
  await lettering.waitForFunction(() => document.querySelectorAll('[data-area=text]').length === 2)
  await lettering.close()
  await context.setOffline(false)
  revision++
  assert.equal(await update(), 'activated')
  assert.deepEqual(
    await cached(),
    [revision - 1, revision].map((n) => cacheName + '190000000000' + n),
  )
  assert.equal(await page.evaluate(async () => (await fetch('assets/last-tool-xyz.js')).status), 404)
  assert.deepEqual(errors, [])
  console.log(
    'Incomplete downloads, fallback HTML and stale pages kept the active app. The next release preserved the local model, the repaired bearing, offline STEP before and after refresh, and unrelated caches. The open tab retained its tools across updates. Unused assets expired after reload.',
  )
} finally {
  await b?.close()
  server.closeAllConnections()
  server.close()
}
