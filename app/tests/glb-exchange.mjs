import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { unzipSync } from 'fflate'
import { holeLayout } from '../src/holeSpacing.ts'
import { readScene } from '../src/exchange/glbImport.ts'
import { readDrawing } from '../src/model.ts'
const base = process.argv[2] || 'http://127.0.0.1:5281/'
const offline = process.argv.includes('--offline')
const out = process.env.PTP_GUIDE_DIR
const plateFile = Buffer.from(
  unzipSync(await readFile('dist/guides/PlaneToPart-workshops.zip'), {
    filter: (f) => f.name === 'Scenes/mounting-plate.glb',
  })['Scenes/mounting-plate.glb'],
)
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] })
try {
  for (const [width, height] of [
    [1380, 872],
    [390, 844],
    [320, 568],
  ]) {
    const mobile = width < 500
    const ctx = await browser.newContext({
      viewport: { width, height },
      hasTouch: mobile,
      acceptDownloads: true,
    })
    const page = await ctx.newPage()
    page.setDefaultTimeout(18000)
    const issues = [],
      sent = []
    page.on('pageerror', (err) => issues.push(err.message))
    page.on('request', (r) => {
      if (r.method() !== 'GET' && !r.url().startsWith('blob:')) sent.push(r.url())
    })
    const get = (s) => page.locator(s)
    const click = (loc) => (mobile ? loc.tap() : loc.click())
    const button = (name) => page.getByRole('button', { name, exact: true })
    const act = (name) => click(button(name))
    const project = () =>
      page.evaluate(
        () =>
          JSON.parse(
            localStorage.getItem(Object.keys(localStorage).find((k) => k.endsWith('.designs.v1'))) || '[]',
          )[0],
      )
    const shot = async (key) => {
      if (out) await page.screenshot({ path: out + '/scene-' + width + '-' + key + '.png' })
    }
    const fit = async (key) => {
      await shot(key)
      assert.deepEqual(
        await page
          .locator(
            '.sceneImport,.scene-content,.scene-scroll,.scene-grid,.scene-list,.scene-label,.scene-bottom,.scene-actions, .layer-export,.layer-actions',
          )
          .evaluateAll((items) =>
            items
              .filter((n) => n.scrollWidth > n.clientWidth + 2)
              .map((n) => [n.className, n.scrollWidth, n.clientWidth]),
          ),
        [],
      )
      assert.deepEqual(issues, [])
    }
    const save = async (loc, ext) => {
      const [dl] = await Promise.all([page.waitForEvent('download'), click(loc)])
      assert.ok(dl.suggestedFilename().endsWith('.' + ext))
      return readFile(await dl.path())
    }
    const exportAs = async (type, solo = false) => {
      await click(get('header .export').first())
      const picker = page.getByLabel('Solids to export')
      if (type === 'glb' && (await picker.count())) await picker.selectOption({ index: solo ? 2 : 0 })
      const format = get('.dialog.export .format').filter({
        hasText: type === 'glb' ? 'GLB scene' : 'PlaneToPart project',
      })
      await format.scrollIntoViewIfNeeded()
      if (type === 'glb' && !solo) await shot('export')
      const bytes = await save(format, type)
      await get('.dialog.export').waitFor({ state: 'hidden' })
      return bytes
    }
    const load = async (buffer, insert = false) => {
      await act('Project menu')
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        act(insert ? 'Insert into design' : 'Open file'),
      ])
      assert.match(await chooser.element().getAttribute('accept'), /\.glb/)
      await chooser.setFiles({ name: 'Assembly ✦.glb', mimeType: 'model/gltf-binary', buffer })
      await get('.dialog.sceneImport .scene-list').waitFor()
      await get('.scene-stage .review-view canvas').waitFor()
    }
    const details = (buffer) => readScene(Uint8Array.from(buffer).buffer, 'scene.glb')
    const waitForImport = async () => {
      await get('.dialog.sceneImport').waitFor({ state: 'hidden' })
      await get('header .doc[title="Assembly ✦"]').waitFor()
    }
    try {
      await page.goto(base + '?starter=dial', { timeout: 60000 })
      await button('Open editable copy').waitFor({ timeout: 60000 })
      if (offline && base.startsWith('http')) {
        await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 90000 })
        await ctx.setOffline(true)
      }
      await act('Open editable copy')
      await get('.handoff').waitFor()
      const original = await project()
      const glb = await exportAs('glb')
      assert.deepEqual(
        details(glb).parts.map((p) => p.name),
        ['Mounting plate', 'Bearing ring', 'Dial shaft', 'Inlaid indicator'],
      )
      const single = await exportAs('glb', true)
      assert.deepEqual(
        details(single).parts.map((p) => p.name),
        ['Bearing ring'],
      )
      await load(glb, true)
      await fit('assembly')
      await act('Explode')
      await fit('apart')
      await act('Assemble')
      await act('None')
      assert.ok(await button('Insert 0 bodies').isDisabled())
      await act('All')
      await act('Only Bearing ring · 2')
      assert.equal(await get('.scene-list input:checked').count(), 1)
      const size = page.getByLabel('Longest side (mm)')
      await size.fill('0')
      assert.ok(await button('Insert 1 body').isDisabled())
      await size.fill('42,5')
      await click(page.getByLabel('Center on grid'))
      assert.match(await get('.scene-dims').innerText(), /42\.5/)
      await fit('scale')
      await act('Insert 1 body')
      await get('.dialog.sceneImport').waitFor({ state: 'hidden' })
      const source = JSON.parse((await exportAs('planetopart')).toString())
      assert.equal(source.id, original.id)
      const copy = readDrawing(source)
      assert.equal(copy.features.length, original.features.length + 1)
      const ring = copy.features.at(-1)
      assert.equal(ring.name, 'Bearing ring')
      assert.equal(ring.mesh.format, 'glb')
      assert.ok(Math.abs(ring.w - 42.5) < 0.001)
      assert.ok(Math.abs(ring.z) < 0.001)
      await click(get('[title="Undo"]').first())
      assert.equal(
        readDrawing(JSON.parse((await exportAs('planetopart')).toString())).features.length,
        original.features.length,
      )
      await load(glb)
      await act('Cancel')
      assert.equal((await project()).id, original.id)
      await load(plateFile)
      await act('Open editable copy')
      await waitForImport()
      const meshId = (await project()).id
      if (mobile) await click(get('[title="Items and properties"]'))
      await act('Edit GLB plate')
      await page.getByRole('img', { name: 'Editable plate preview' }).waitFor()
      await fit('plate')
      await act('Create editable copy')
      const spacing = page.getByLabel('Center spacing', { exact: true })
      await spacing.waitFor()
      assert.ok(Math.abs(Number(await spacing.inputValue()) - 50) < 0.01)
      await spacing.fill('55')
      await page.getByLabel('Both diameters', { exact: true }).fill('1/4 in')
      await act('Apply spacing')
      await spacing.waitFor({ state: 'hidden' })
      const plate = readDrawing(JSON.parse((await exportAs('planetopart')).toString()))
      assert.notEqual(plate.id, meshId)
      assert.ok(plate.paths[0].sketch)
      assert.ok(plate.features.every((f) => !f.mesh))
      const holes = holeLayout(plate).holes
      assert.equal(holes.length, 2)
      for (const h of holes) {
        assert.ok(Math.abs(Math.abs(h.at[0]) - 27.5) < 0.01)
        assert.ok(Math.abs(h.diameter - 6.35) < 0.001)
      }
      await page.goto(base + '?starter=pebble', { timeout: 60000 })
      await act('Open editable copy')
      await click(get('.handoff button').filter({ hasText: 'Sculpt' }))
      await click(get('.sculpt-layers summary'))
      await act('Hide Smooth · X mirror')
      await button('Save sculpt GLB').scrollIntoViewIfNeeded()
      await fit('layers')
      const layered = await save(button('Save sculpt GLB'), 'glb')
      const shell = details(layered).parts[0]
      assert.deepEqual(
        shell.layers.items.map((l) => [l.name, l.visible]),
        [
          ['Carve · X mirror', true],
          ['Smooth · X mirror', false],
        ],
      )
      await act('Show Smooth · X mirror')
      await act('Apply sculpt')
      await get('.sculpt-dialog').waitFor({ state: 'hidden' })
      await load(layered)
      const checkbox = page.getByLabel('Keep 2 editable sculpt layers')
      assert.ok(await checkbox.isChecked())
      await click(checkbox)
      await fit('baked')
      await click(checkbox)
      await act('Open editable copy')
      await waitForImport()
      const imported = readDrawing(JSON.parse((await exportAs('planetopart')).toString()))
      const f = imported.features[0]
      assert.equal(imported.features.length, 1)
      assert.equal(f.mesh.layers.items.length, 2)
      assert.equal(f.mesh.layers.items[1].visible, false)
      assert.ok(f.sculpted)
      await click(get('.toolbar [data-help-tool="Sculpt"]'))
      await click(get('.sculpt-layers summary'))
      await act('Show Smooth · X mirror')
      await act('Select layer 1 Carve · X mirror')
      await act('Hide Carve · X mirror')
      await act('Undo stroke')
      assert.ok(await button('Hide Carve · X mirror').isVisible())
      await fit('roundtrip')
      assert.deepEqual(issues, [])
      assert.deepEqual(sent, [])
      console.log(
        width,
        'GLB all/solo, scale, insert, undo, CAD hole recovery, hidden sculpt layers and re-edit passed',
        offline ? 'offline' : '',
      )
    } catch (e) {
      await shot('issue').catch(() => {})
      console.error(issues, sent, (await get('body').innerText()).slice(-620))
      throw e
    } finally {
      await ctx.close()
    }
  }
} finally {
  await browser.close()
}
