import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { preview } from 'vite'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
const desktop = process.argv.includes('--standalone')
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
  if (!desktop) {
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.context().setOffline(true)
    await page.reload()
    await page.locator('.arrow').waitFor()
    console.log('offline cold start passed')
  }
  const step = await exchange('STEP')
  const stl = await exchange('STL')
  const dxf = await exchange('DXF')
  const project = await exchange('PlaneToPart project')
  await load('Reimport.step', step)
  await page.getByText(/STEP body/).waitFor()
  const again = await exchange('STEP')
  assert.match(again.toString(), /CYLINDRICAL_SURFACE/)
  await page.reload()
  await page.getByText(/STEP body/).waitFor()
  await load('mesh.stl', stl, true)
  await page.getByText(/STL mesh/).waitFor()
  await click('Combine')
  await click('Intersect')
  await wait()
  await click('Apply')
  await wait()
  await exchange('STL')
  console.log('STEP save, reopen, analytic export and mixed STL boolean passed')
  await load('outlines.dxf', dxf)
  assert.equal(await page.locator('.entry').count(), 11)
  await load('example.planetopart', project)
  await field('Height').fill('27')
  await field('Height').press('Enter')
  await wait()
  await field('Project menu').click()
  await click('Recover previous version')
  await wait()
  assert.equal(await field('Height').inputValue(), '18')
  console.log('DXF, project and recovery passed')
  await click('Base plate')
  await page.locator('button[title="Pattern or mirror"]').click()
  await page.locator('form input[name=count]').fill('2')
  await click('Create copies')
  await wait()
  assert.equal(await page.locator('.entry').count(), 10)
  await click('Measure')
  await page.locator('button.volume').click()
  await page.getByText(/Volume.*mm³/).waitFor()
  await page.locator('.dialog .icon').click()
  assert.deepEqual(errors, [])
  console.log('pattern, properties and measurements passed')
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(-550))
  await page.screenshot({ path: '../exchange-error.png' })
  throw e
} finally {
  await browser.close()
  await server?.close()
}
