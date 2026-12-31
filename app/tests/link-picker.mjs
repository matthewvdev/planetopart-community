import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch()
const page = await browser.newPage({ viewport: { width: 1310, height: 870 }, hasTouch: true })
page.setDefaultTimeout(26000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const btn = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => btn(name).first().click()
const field = (name) => page.getByLabel(name, { exact: true })
const store = () => page.evaluate(() => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0])
const rows = page.locator('.variable-link')
const choose = field('Find available dimensions')
const filter = field('Filter linked dimensions')
const twice = () =>
  page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now()))),
      ),
  )
const loadFile = async (file, n) => {
  await click('Project menu')
  const chooser = page.waitForEvent('filechooser')
  await click('Open file')
  await (await chooser).setFiles(file)
  await page.waitForFunction(
    (n) => JSON.parse(localStorage.getItem('planetopart.designs.v1'))[0]?.features?.length === n,
    n,
    { timeout: 65000 },
  )
  await twice()
}
const linked = async () => {
  const before = await twice()
  await page.keyboard.press('u')
  await filter.waitFor()
  const after = await twice()
  const options = await page.locator('.dialog.variables option').count()
  assert.ok(options < 50)
  assert.equal(await rows.count(), 12)
  console.log(
    engine,
    Math.round(after - before) +
      ' ms to two frames after opening 385 links, ' +
      options +
      ' dropdown options',
  )
}
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  if (process.argv[3]) {
    await loadFile(process.argv[3], 138)
    const original = await store()
    assert.equal(original.parameters.links.length, 385)
    await linked()
    console.log('First parameter', original.parameters.variables[0].name)
    const idx = original.parameters.variables.findIndex((x) => x.name.toLowerCase() === 'pitchx') + 1
    assert.ok(idx)
    await field('Expression ' + idx).fill('5.75')
    await click('Apply changes')
    await filter.waitFor({ state: 'hidden' })
    await twice()
    assert.equal((await store()).parameters.variables[idx - 1].formula, '5.75')
    console.log('Rebuilt Guard after pitch edit')
  } else {
    const sample = JSON.parse(readFileSync('examples/files/01-Overlap.planetopart', 'utf8'))
    const features = Array.from({ length: 100 }, (_, i) => ({
      ...sample.features[0],
      id: 'p' + i,
      body: 'p' + i,
      name: 'Rail ' + String(i).padStart(3, '0'),
      w: 10,
      d: 8,
      h: 4,
      x: (i % 10) * 15,
      y: Math.floor(i / 10) * 15,
      size: 0,
      radius: 0,
    }))
    const links = features.flatMap((f, i) =>
      (i < 85 ? ['w', 'd', 'h', 'radius'] : ['w', 'd', 'h']).map((k) => ({
        target: 'part:' + f.id + ':' + k,
        formula: k === 'w' ? 'span' : String(f[k]),
      })),
    )
    const doc = {
      id: 'rails',
      name: 'Rail fixture',
      features,
      selected: 'p0',
      parameters: { variables: [{ name: 'span', formula: '10' }], links },
    }
    await loadFile(
      {
        name: 'Fixture.planetopart',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from(JSON.stringify(doc)),
      },
      100,
    )
    assert.equal((await store()).parameters.links.length, 385)
    await linked()
    await click('Next links')
    await field('Formula 13').waitFor()
    await click('Previous links')
    await filter.fill('Rail 083 Width')
    assert.equal(await rows.count(), 1)
    await field('Formula 333').waitFor()
    await filter.fill('xxx')
    assert.equal(await rows.count(), 0)
    await click('Clear search')
    await click('Show all')
    assert.equal(await rows.count(), 385)
    await click('Show pages')
    await click('Dimension 1')
    await choose.waitFor()
    assert.ok(await choose.evaluate((el) => el === document.activeElement))
    assert.equal(await page.locator('.dimension-results').getByRole('option').count(), 12)
    await click('Next dimensions')
    await click('Previous dimensions')
    await choose.fill('Rail 099 width')
    assert.equal(await page.locator('.dimension-results').getByRole('option').count(), 0)
    await choose.press('Escape')
    await choose.waitFor({ state: 'hidden' })
    await filter.waitFor()
    await field('Expression 1').fill('11')
    await click('Apply changes')
    await filter.waitFor({ state: 'hidden' })
    await twice()
    assert.ok((await store()).features.every((f) => f.w === 11))
    await page.setViewportSize({ width: 320, height: 696 })
    await linked()
    await click('Link dimension')
    await choose.waitFor()
    await choose.fill('Corner radius 099')
    assert.equal(await page.locator('.dimension-results').getByRole('option').count(), 1)
    await page.screenshot({ path: '../' + engine + '-dimension-pick.png' })
    await choose.press('Enter')
    await field('Formula 386').fill('1.5')
    await click('Apply changes')
    await filter.waitFor({ state: 'hidden' })
    await twice()
    const changed = await store()
    assert.equal(changed.features[99].radius, 1.5)
    assert.equal(changed.parameters.links.at(-1).target, 'part:p99:radius')
    assert.equal(changed.parameters.links.length, 386)
    await page.keyboard.press('Control+z')
    await twice()
    assert.equal((await store()).parameters.links.length, 385)
  }
  assert.deepEqual(errors, [])
  console.log(engine, 'large linked dimensions passed')
} catch (e) {
  await page.screenshot({ path: '../' + engine + '-large-links-error.png' })
  console.error(errors)
  throw e
} finally {
  await browser.close()
}
