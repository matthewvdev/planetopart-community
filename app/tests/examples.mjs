import { libraryId } from '../scripts/library.mjs'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
const desktop = !process.argv.includes('--web')
const server = desktop ? null : await preview({ preview: { host: '127.0.0.1', port: 5376 } })
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1240, height: 820 }, acceptDownloads: true })
page.setDefaultTimeout(12000)
const errors = []
page.on('requestfailed', (req) => console.log('request failed', req.url().slice(0, 120), req.failure()))
page.on('pageerror', (e) => {
  errors.push(e.message)
  console.error(e)
})
page.on('console', (m) => {
  if (m.type() === 'error') console.log(m.text().slice(0, 120))
})
const btn = (name) => page.getByRole('button', { name, exact: true })
const field = (name) => page.getByLabel(name, { exact: true })
const click = async (name) => btn(name).click()
const wait = async () => page.waitForTimeout(350)
async function exchange(type) {
  await page.locator('.export').first().click()
  const d = page.waitForEvent('download', { timeout: 25000 })
  await page.locator('.format').filter({ hasText: type }).first().click()
  const buffer = readFileSync(await (await d).path())
  assert(buffer.length > 200)
  return buffer
}
async function load(name, buffer, insert = false) {
  await field('Project menu').click()
  const p = page.waitForEvent('filechooser')
  await click(insert ? 'Insert into design' : 'Open file')
  await (await p).setFiles({ name, buffer, mimeType: 'application/octet-stream' })
  await wait()
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await wait()
}
try {
  await page.goto((desktop ? pathToFileURL('standalone/index.html').href : server.resolvedUrls.local[0]) + '#editor')
  await page.locator('.arrow').waitFor()

  const state = () => page.evaluate(key => JSON.parse(localStorage.getItem(key))[0], libraryId + '.designs.v1')
  for (const [file, count] of [
    ['01-Overlap', 3],
    ['02-Angle-bracket', 10],
    ['03-Enclosure', 20],
    ['04-Guide', 10],
    ['05-Assembled', 10],
  ]) {
    const project = readFileSync('examples/files/' + file + '.planetopart')
    await load(file + '.planetopart', project)
    const doc = await state()
    assert.equal(doc.features.length, count)
    await page.keyboard.press('f')
    await page.waitForTimeout(600)
    await page.screenshot({ path: '../' + file + '.png' })
    const reopened = JSON.parse(await exchange('PlaneToPart project'))
    assert.deepEqual(reopened.features, doc.features)
    const stl = await exchange('STL')
    assert.equal(stl.readUInt32LE(80) * 50 + 84, stl.length)
    if (count === 3) {
      await field('Operation 1').selectOption('join')
      await wait()
      assert.equal((await state()).combines[0].op, 'join')
      await click('Undo')
      assert.equal((await state()).combines[0].op, 'intersect')
    }
    if (file === '02-Angle-bracket') {
      await click('Edit operation 1')
      await click('Swap bodies')
      await click('Update')
      await wait()
      const swapped = await state()
      assert.equal(swapped.combines[0].a, 'back')
      assert.ok(swapped.features.filter((f) => f.drill).every((f) => f.body === 'back'))
      const step = await exchange('STEP')
      assert.match(step.toString(), /CONICAL_SURFACE/)
      const project = await exchange('PlaneToPart project')
      await load('Swapped.planetopart', project)
      assert.deepEqual((await state()).combines, swapped.combines)
    }
    if (count === 20) {
      await click('Open tray')
      await field('Wall thickness').fill('4')
      await field('Wall thickness').press('Enter')
      await wait()
      assert.equal((await state()).features.find((a) => a.id === 'post0').z, 4)
    }
    console.log(file, 'verified')
  }
  await page.setViewportSize({ width: 390, height: 844 })
  for (const [name, count] of [
    ['Angle bracket', 10],
    ['Overlap study', 3],
    ['Bearing mount', 5],
    ['Mechanical wristwatch', 231],
    ['V8 engine', 264],
    ['Angled guide', 10],
    ['Seated pin', 10],
    ['Flange and washer', 8],
    ['Indexed bearing', 6],
    ['Mounting plate', 3],
  ]) {
    const original = (await state()).id
    await field('Project menu').click()
    await click('Example projects')
    const cards = page.locator('.example-grid img')
    await wait()
    assert.equal(await cards.count(), 11)
    assert.ok(await cards.evaluateAll((images) => images.every((i) => i.complete && i.naturalWidth > 0)))
    if (name === 'Angle bracket') await page.screenshot({ path: '../gallery.png' })
    await page.getByRole('dialog').getByRole('button', { name, exact: true }).click()
    await wait()
    assert.notEqual((await state()).id, original)
    assert.equal((await state()).features.length, count)
  }
  console.log('Mobile example gallery, offline artwork and opening separate copies passed')
  assert.deepEqual(errors, [])
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-550))
  await page.screenshot({ path: '../examples-error.png' })
  throw e
} finally {
  await browser.close()
  await server?.close()
}
