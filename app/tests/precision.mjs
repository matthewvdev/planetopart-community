import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { signedVolume } from '../src/measurements.ts'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const page = await browser.newPage({
  viewport: { width: 1250, height: 860 },
  hasTouch: true,
  acceptDownloads: true,
})
page.setDefaultTimeout(27000)
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const field = (name) => page.getByLabel(name, { exact: true })
const wait = (n = 380) => page.waitForTimeout(n)
const snap = (name) => page.screenshot({ path: '../' + engine + '-precision-' + name + '.png' })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const open = async () => {
  await page.locator('header .export').click()
  await page.locator('.dialog.export').waitFor()
}
const format = (ext) => page.locator('.dialog.export .format').filter({ hasText: ext }).first()
const download = async (ext) => {
  const entry = page.waitForEvent('download', { timeout: 60000 })
  await format(ext).click()
  const f = await entry
  const data = readFileSync(await f.path())
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  return data
}
const stl = (data) => {
  const count = data.readUint32LE(80)
  assert.equal(count * 50 + 84, data.length)
  const positions = new Float32Array(count * 9)
  for (let i = 0; i < count; i++)
    for (let k = 0; k < 9; k++) positions[i * 9 + k] = data.readFloatLE(96 + 50 * i + 4 * k)
  return positions
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await open()
  assert.equal(await field('Mesh quality').inputValue(), 'quick')
  const quick = stl(await download('STL'))
  await open()
  await field('Mesh quality').selectOption('0.01')
  await snap('quality')
  const fine = stl(await download('STL'))
  assert.ok(Math.abs(signedVolume(fine) / signedVolume(quick) - 1) < 0.01)
  assert.notEqual(fine.length, quick.length)
  await page.setViewportSize({ width: 360, height: 740 })
  await open()
  assert.equal(await field('Mesh quality').inputValue(), '0.01')
  await field('Mesh quality').selectOption('custom')
  await field('Print tolerance').fill('0.005')
  await field('Print tolerance').press('Enter')
  await wait()
  await snap('custom')
  const both = await download('3MF')
  const xml = strFromU8(unzipSync(both)['3D/3dmodel.model'])
  const n = (xml.match(/<triangle /g) || []).length
  await open()
  assert.equal(await field('Mesh quality').inputValue(), 'custom')
  assert.equal(Number(await field('Print tolerance').inputValue()), 0.005)
  const exact = stl(await download('STL'))
  assert.equal(n, exact.length / 9)
  assert.ok(n > fine.length / 9)
  await field('Project menu').click()
  const pending = page.waitForEvent('filechooser')
  await click('Open file')
  const raw = Buffer.alloc(84 + (quick.length / 9) * 50)
  raw.writeUInt32LE(quick.length / 9, 80)
  for (let i = 0; i < quick.length; i++) raw.writeFloatLE(quick[i], 96 + Math.floor(i / 9) * 50 + 4 * (i % 9))
  await (await pending).setFiles({ name: 'Reopen.stl', buffer: raw, mimeType: 'model/stl' })
  await wait()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await open()
  assert.equal(await field('Mesh quality').count(), 0)
  assert.match(await page.locator('.print-note').innerText(), /displayed triangles/)
  await click('Close')
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'STL and 3MF from source surfaces, custom tolerance on phone, quick-only fallback for meshes. Triangles',
    quick.length / 9,
    fine.length / 9,
    n,
  )
} catch (e) {
  await snap('failed')
  console.log((await page.locator('body').innerText()).slice(-500), errors)
  throw e
} finally {
  await browser.close()
}
