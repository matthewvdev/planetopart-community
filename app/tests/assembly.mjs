import { chromium, webkit, firefox } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
const { base } = await import(pathToFileURL('src/model.ts').href)
const { exportSTEP, importSTEP } = await import(pathToFileURL('src/step.ts').href)
const block = { ...base, w: 50, d: 30, h: 8, radius: 2, size: 0, x: 12, y: 5, z: 3 }
const pin = { ...block, id: 'pin', body: 'pin', shape: 'circle', radius: 0, x: 48, w: 8, d: 8, h: 13, z: 11 }
const bracket = { ...block, id: 'tab', body: 'tab', x: -30, y: -10, w: 6, d: 4, h: 30, radius: 0 }
const one = async (name, fs) => ({
  name,
  mimeType: 'application/step',
  buffer: Buffer.from(await (await exportSTEP(fs)).arrayBuffer()),
})
const pair = await one('Mount.step', [block, pin])
const separate = await one('Arm.stp', [bracket])
const dxf = {
  name: 'Bolt set.dxf',
  mimeType: 'application/dxf',
  buffer: Buffer.from(
    [
      0,
      'SECTION',
      2,
      'BLOCKS',
      0,
      'BLOCK',
      2,
      'hole',
      0,
      'CIRCLE',
      40,
      3,
      0,
      'ENDBLK',
      0,
      'ENDSEC',
      0,
      'SECTION',
      2,
      'ENTITIES',
      0,
      'INSERT',
      2,
      'HOLE',
      8,
      'Bore',
      70,
      4,
      44,
      12,
      0,
      'INSERT',
      2,
      'missing',
      0,
      'MTEXT',
      1,
      'A',
      0,
      'ENDSEC',
      0,
      'EOF',
    ].join('\n'),
  ),
}
const engine = process.argv[2] || 'chrome'
const browser =
  engine === 'chrome'
    ? await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
    : await (engine === 'webkit' ? webkit : firefox).launch({ headless: true })
const page = await browser.newPage({
  viewport: { width: 1260, height: 850 },
  acceptDownloads: true,
  hasTouch: true,
})
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click()
const modal = page.getByRole('dialog')
const wait = (n = 400) => page.waitForTimeout(n)
const project = () => page.getByLabel('Project menu', { exact: true }).click()
const snap = (name) => page.screenshot({ path: '../' + engine + '-assembly-' + name + '.png' })
page.setDefaultTimeout(35000)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const load = async (files, { settings = false, review = false, insert = false } = {}) => {
  if (!settings) await project()
  const pending = page.waitForEvent('filechooser')
  await click(insert ? 'Insert into design' : 'Open file')
  const picker = await pending
  assert.equal(picker.isMultiple(), true)
  await picker.setFiles(files)
  await wait()
  if (review) await page.getByRole('dialog', { name: 'Review DXF import' }).waitFor()
  else await modal.waitFor({ state: 'hidden' })
  await wait()
}
const download = async (format = 'PlaneToPart project', scope) => {
  await page.locator('header .export').click()
  if (scope) await page.getByLabel('Solids to export').selectOption({ index: scope })
  const file = page.waitForEvent('download')
  await page.locator('.dialog.export .format').filter({ hasText: format }).first().click()
  const entry = await file
  const bytes = readFileSync(await entry.path())
  await modal.waitFor({ state: 'hidden' })
  return bytes
}
const backup = async () => JSON.parse((await download()).toString())
try {
  await page.goto(pathToFileURL('standalone/index.html').href + '#editor')
  await page.locator('.arrow').waitFor()
  await load([pair, separate])
  const three = await backup()
  assert.equal(three.features.length, 3)
  assert.deepEqual(
    three.features.map((f) => Math.round(f.x)),
    [12, 48, -30],
  )
  assert.deepEqual(three.features[1].sourceSTEP, { reuse: 0 })
  assert.equal(three.features[1].sourcePart, 1)
  assert.equal(three.features[1].w, 8)
  await snap('solids')
  const single = await importSTEP(new Blob([await download('STEP', 2)]))
  assert.equal(single.parts, undefined)
  assert.deepEqual(
    single.bounds[0].map((x) => Math.round(x)),
    [44, 1, 11, 52, 9, 24],
  )
  await load(dxf, { review: true })
  assert.match(await modal.innerText(), /4 closed profiles/)
  assert.match(await modal.innerText(), /Missing block/)
  assert.match(await modal.innerText(), /MTEXT/)
  await snap('review')
  await click('Cancel')
  assert.equal((await backup()).id, three.id)
  await load(dxf, { review: true, insert: true })
  await click('Import geometry')
  await modal.waitFor({ state: 'hidden' })
  assert.equal((await backup()).features.length, 7)
  await click('Undo')
  await wait()
  assert.equal((await backup()).features.length, 3)
  await page.setViewportSize({ width: 360, height: 730 })
  await project()
  await click('3D import settings')
  await click('Center on grid')
  await click('Group as one')
  await wait()
  await snap('phone')
  await load([pair, separate], { settings: true })
  const two = await backup()
  assert.equal(two.features.length, 2)
  assert.equal(two.features[0].sourcePart, undefined)
  assert.equal(Math.round(two.features[0].z), 0)
  assert.ok(Math.abs(two.features[1].x + 39.5) < 0.0001)
  await page.reload()
  await page.getByLabel('Project menu', { exact: true }).waitFor()
  await wait(750)
  await project()
  await click('3D import settings')
  assert.equal(await button('Group as one').getAttribute('aria-pressed'), 'true')
  assert.equal(await button('Center on grid').getAttribute('aria-pressed'), 'true')
  await click('File coordinates')
  await click('Individual bodies')
  await click('Save settings')
  assert.deepEqual(errors, [])
  console.log(
    engine,
    'multiple files, original coordinates, individual STEP export, DXF partial import, cancel/undo and mobile placement preferences passed.',
  )
} catch (e) {
  await snap('failed')
  console.log((await page.locator('body').innerText()).slice(-450), errors)
  throw e
} finally {
  await browser.close()
}
