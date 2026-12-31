import assert from 'node:assert/strict'
import { test } from 'node:test'
import { importArtwork, previewArtwork } from '../src/artwork.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { sample, readDrawing, expand, type Drawing } from '../src/model.ts'
import { areas, curves, dragPoint } from '../src/sketch.ts'
import { rebuildPaths } from '../src/pathLinks.ts'
import { openFile, exportProject, appendDrawing } from '../src/files.ts'
import { exportSTEP } from '../src/step.ts'
import { importSTEP, measureVolume, type Shape3D } from 'replicad'
import { maxFile } from '../src/exportLimits.ts'
await initKernel()
const fixture =
  '<svg width="120mm" height="60mm" viewBox="0 0 120 60" xmlns="http://www.w3.org/2000/svg"><rect width="80" height="60" rx="5" fill="#2363dd"/><circle cx="40" cy="30" r="8" fill="white"/><ellipse cx="106" cy="30" rx="14" ry="12" fill="#c9530a"/></svg>'
const name = 'Nameplate.SVG'
const art = new File([fixture], name)
const color = '#2363dd'
const origin = 80 * 60 - (4 - Math.PI) * 25
const hole = 8 * 8 * Math.PI
const disc = 14 * 12 * Math.PI
test('A new, inert preview preserves centerlines and ordered colors without markup', async () => {
  const preview = previewArtwork(fixture, name)
  assert.equal(preview.width, 120)
  assert.equal(preview.height, 60)
  assert.equal(preview.sure, true)
  assert.deepEqual(
    preview.layers.map((c) => c.fill),
    [color, '#c9530a', '#ffffff'],
  )
  for (const d of [...preview.layers.map((c) => c.d), preview.outlines]) {
    assert.match(d, /^[MLA0-9+eZ. \-]+$/)
    assert.doesNotMatch(d, /NaN|Infinity/)
  }
  const doc = await openFile(art)
  assert.equal(doc.features.length, 0)
  assert.equal(doc.paths?.length, 1)
  assert.equal(doc.paths![0].hidden, false)
  assert.ok(doc.paths![0].sketch)
  assert.equal(doc.name, 'Nameplate')
})
test('A color knockout cuts a linked opening, and STEP agrees with the scaled analytic volume', async () => {
  const lift = 9.525
  const doc = await openFile(art, undefined, { svg: { width: 60, lift, colors: [color, '#c9530a'] } })
  const { features, paths } = doc
  assert.equal(paths?.[0].hidden, true)
  assert.deepEqual(
    features.map((f) => f.op),
    ['new', 'cut', 'new'],
  )
  assert.deepEqual(
    features.map((f) => f.color),
    [color, color, '#c9530a'],
  )
  assert.equal(features[0].pathLink?.path, paths![0].id)
  assert.equal(features[0].pathLink?.holes[0], features[1].id)
  assert.equal(features[1].through, true)
  const want = (origin - hole + disc) * 0.25 * lift
  const display = buildSolids(expand(features))
  assert.equal(display.length, 2)
  assert.ok(Math.abs(display.reduce((n, m) => n + m.volume, 0) - want) < want * 0.002)
  const step = await exportSTEP(features)
  const shape = (await importSTEP(step)) as Shape3D
  try {
    const measured = measureVolume(shape)
    assert.ok(Math.abs(measured - want) < 0.05, 'STEP volume ' + measured + ' vs ' + want)
  } finally {
    shape.delete()
  }
  const restored = await openFile(new File([exportProject(doc)], 'saved.planetopart'))
  assert.deepEqual(
    restored.features.map((f) => f.pathLink),
    features.map((f) => f.pathLink),
  )
})
test('Insert regenerates all identifiers including path links and opening IDs', () => {
  const source = importArtwork(fixture, name, { height: 45, lift: 3, colors: [color] })
  const target = sample()
  const doc = readDrawing({ ...target, ...appendDrawing(target, source) })
  assert.equal(doc.features.at(-2)!.w, 60)
  const link = doc.features.at(-2)!.pathLink!
  assert.notEqual(link.path, source.paths![0].id)
  assert.deepEqual(link.holes, [doc.features.at(-1)!.id])
  assert.equal(link.path, doc.paths![0].id)
  assert.equal(doc.features.at(-1)!.body, doc.features.at(-2)!.id)
})
test('Even-odd masks, disconnected islands, and ignoring unfilled paths never introduce extra material', () => {
  const data =
    '<svg width="100mm" height="20mm" viewBox="0 0 100 20"><path fill-rule="evenodd" d="M0 0H40V20H0Z M10 5H20V15H10Z M60 0H100V20H60Z"/><path d="M0 2h70" stroke="red" fill="none"/></svg>'
  const doc = importArtwork(data, name, { lift: 4 })
  const models = buildSolids(doc.features)
  assert.equal(models.length, 2)
  assert.ok(Math.abs(models.reduce((n, m) => n + m.volume, 0) - 6000) < 0.02)
})
test('A color can come in as one item with its islands and holes, and stays one after a backup and an edit', async () => {
  const data =
    '<svg width="100mm" height="20mm" viewBox="0 0 100 20"><path fill="#1144aa" fill-rule="evenodd" d="M0 0H40V20H0Z M10 5H20V15H10Z M60 0H100V20H60Z"/><circle cx="50" cy="10" r="4" fill="#cc3300"/></svg>'
  const doc = await openFile(new File([data], name), undefined, { svg: { lift: 4, one: true } })
  assert.deepEqual(
    doc.features.map((f) => [f.op, f.color, f.outlines?.map((o) => o.kind).sort()]),
    [
      ['new', '#1144aa', ['hole', 'island']],
      ['new', '#cc3300', undefined],
    ],
  )
  const volume = (d: Drawing) => buildSolids(expand(d.features)).reduce((n, m) => n + m.volume, 0)
  assert.ok(Math.abs(volume(doc) - 4 * (1500 + 16 * Math.PI)) < 0.6)
  const saved = await openFile(new File([exportProject(doc)], 'saved.planetopart'))
  const plain = (v: unknown) => JSON.parse(JSON.stringify(v))
  assert.deepEqual(plain(saved.features), plain(doc.features))
  // The sketch still drives it: the hole moves, and all of it is the same item.
  const item = saved.paths![0],
    [corner] = Object.entries(item.sketch!.points).find(([, p]) => p[0] === -40 && p[1] === 5)!
  const sketch = dragPoint(item.sketch!, corner, [-46, 5]),
    next = { ...item, sketch, curves: curves(sketch) },
    after = rebuildPaths(saved, next, areas(sketch))
  assert.equal(after[0].pathLink!.stale, false)
  assert.equal(after[0].id, doc.features[0].id)
  assert.deepEqual(after[0].outlines!.map((o) => o.kind).sort(), ['hole', 'island'])
  assert.ok(Math.abs(volume({ ...saved, features: after }) - volume(doc)) > 50)
})
test('Missing sizes, invalid scales and unfilled files leave useful choices', async () => {
  const line = '<svg viewBox="0 0 40 20"><line x1="0" x2="40" y1="5" y2="5" stroke="blue"/></svg>'
  const info = previewArtwork(line, name)
  assert.equal(info.height, 0)
  assert.equal(info.sure, false)
  assert.equal(info.layers.length, 0)
  assert.equal(importArtwork(line, name, { width: 60 }).paths![0].curves.length, 1)
  assert.throws(() => importArtwork(line, name, { lift: 2 }), /filled color/)
  assert.throws(() => importArtwork(fixture, name, { lift: 2, colors: [] }), /filled color/)
  assert.throws(() => importArtwork(fixture, name, { lift: 2, colors: ['#333333'] }), /filled color/)
  assert.throws(() => importArtwork(fixture, name, { width: 30, height: 12 }), /proportions/)
  for (const width of [NaN, Infinity, -1, 0, 0.09, 10001])
    assert.throws(() => importArtwork(fixture, name, { width }), /Width must/)
  for (const lift of [NaN, Infinity, -1, 0, 0.09, 10001])
    assert.throws(() => importArtwork(fixture, name, { lift }), /Thickness must/)
  await assert.rejects(openFile(new File([new Uint8Array(maxFile + 1)], name)), /16 MB/)
})
