import { PathUI } from '../src/pathUI.ts'
import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { expand, readDrawing, type Drawing } from '../src/model.ts'
import { circle } from '../src/sketchTools.ts'
import type { WireSketch } from '../src/pathTypes.ts'
import { selectProfile, previewProfile } from '../src/profilePull.ts'
import { closedAreas } from '../src/sketchAreas.ts'
import {
  steps,
  makeCheckpoint,
  keyPath,
  triangleHistory,
  findKey,
  guidedTargets,
  firstTriangle,
} from '../src/tutorialPart.ts'
import { packedDrawing } from '../src/projectIO.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { exportSTEP } from '../src/step.ts'
import { importSTEP, measureVolume } from 'replicad'
const data = readFileSync(new URL('../examples/files/08-Controller.planetopart', import.meta.url), 'utf8')
const mesh = (doc: Drawing) => buildSolids(expand(doc.features), doc.combines)
const reload = (doc: Drawing) => readDrawing(JSON.parse(JSON.stringify(packedDrawing(doc))))
const area = (doc: Drawing) => mesh(doc).reduce((sum, f) => sum + f.volume, 0)
before(async () => {
  await initKernel()
})
test('All practice steps open as separate editable projects and their feature graph survives a round trip', () => {
  const all = new Set()
  for (const key of [...steps, 'finished'] as const) {
    const doc = makeCheckpoint(data, key)
    assert.ok(!all.has(doc.id))
    all.add(doc.id)
    const restored = reload(doc)
    assert.notEqual(restored.id, doc.id)
    assert.equal(doc.features.length, restored.features.length)
    assert.equal(restored.paths?.length, doc.paths?.length)
    for (const feature of restored.features) {
      if (feature.pathLink) assert.ok(doc.paths?.some((p) => p.id === feature.pathLink!.path))
      if (feature.support) assert.ok(doc.features.some((p) => p.id === feature.support))
    }
    if (doc.features[0]?.h) {
      const solids = mesh(restored)
      assert.ok(solids.length > 0, key)
      assert.equal(
        solids.length,
        restored.features.filter((f) => f.op === 'new' && f.h && !f.hidden).length,
        key,
      )
      assert.ok(
        solids.every((m) => m.volume > 0 && Number.isFinite(m.volume)),
        key,
      )
    }
  }
  const base = makeCheckpoint(data, 'triangle')
  assert.deepEqual(
    [base.features[0].w, base.features[0].d, base.features[0].h, base.features[0].size],
    [110, 70, 28, 2],
  )
  assert.deepEqual(guidedTargets('close', base, 'path', 0, false), firstTriangle)
  base.features[0].h = 70
  assert.equal(makeCheckpoint(data, 'triangle').features[0].h, 28)
})
test('A three-line profile on a 28 mm face becomes a true union, pocket, or independent body', () => {
  const doc = makeCheckpoint(data, 'raise'),
    p = keyPath(doc)!
  const orig = JSON.stringify(doc)
  assert.equal(closedAreas(p).length, 1)
  assert.equal(selectProfile(doc, p, [0, 0]), undefined)
  const draft = selectProfile(doc, p, [-25, 5])!
  assert.equal(draft.picked.size, 1)
  assert.equal(draft.op, 'join')
  const original = area(doc)
  for (const [op, distance] of [
    ['join', 6],
    ['cut', -3],
    ['new', 6],
  ] as const) {
    if (op === 'new') draft.op = 'new'
    previewProfile(doc, draft, distance, false)
    const preview = draft.pull?.preview
    assert.ok(preview)
    assert.ok(preview.paths?.[0].hidden)
    const result = reload({ ...doc, ...preview })
    const added = findKey(result)!
    assert.equal(added.op, op)
    assert.equal(added.z, op === 'cut' ? 25 : 28)
    assert.equal(added.h, Math.abs(distance))
    assert.equal(added.pathLink!.path, p.id)
    assert.equal(added.body, op === 'new' ? added.id : doc.features[0].id)
    assert.equal(mesh(result).length, op === 'new' ? 2 : 1)
    // Triangle area = 30 * 25 / 2. Check material, not just the label or preview.
    assert.ok(Math.abs(area(result) - original - distance * 375) < 0.01, op)
  }
  assert.equal(orig, JSON.stringify(doc))
})
test('No action on open lines, guides, points outside a region or zero distance', () => {
  const doc = makeCheckpoint(data, 'raise'),
    p = keyPath(doc)!
  assert.equal(closedAreas({ ...p, curves: p.curves.slice(0, 2) }).length, 0)
  assert.equal(closedAreas({ ...p, guides: [p.curves[0].id!] }).length, 0)
  const draft = selectProfile(doc, p)!
  previewProfile(doc, draft, 6, true)
  assert.ok(draft.pull!.preview)
  for (const n of [0, Infinity, -0.02, NaN]) {
    previewProfile(doc, draft, n, true)
    assert.equal(draft.pull!.preview, undefined)
    assert.equal(draft.pull!.distance, 0)
  }
  previewProfile(doc, draft, -59, true)
  assert.ok(draft.pull?.preview?.features.at(-1)?.through)
  previewProfile(doc, draft, -59, false)
  assert.ok(!draft.pull?.preview?.features.at(-1)?.through)
})
test('Profiles with a hole preserve the island and keep the inner loop open', () => {
  const doc = makeCheckpoint(data, 'triangle')
  const s: WireSketch = {
    id: 'ring',
    name: 'Ring',
    plane: 'xy',
    level: 28,
    support: 'case',
    on: { of: 'case', key: 'top' },
    hidden: false,
    curves: [circle([0, 0], 15, 'large'), circle([0, 0], 5, 'small')],
    guides: [],
  }
  doc.paths = [s]
  assert.equal(closedAreas(s).length, 2)
  assert.equal(selectProfile(doc, s), undefined)
  const outer = selectProfile(doc, s, [10, 0])!
  assert.equal(outer.pull?.hasOpenings, true)
  assert.equal(outer.op, 'join')
  for (const n of [4, -4]) {
    previewProfile(doc, outer, n, false)
    const placed = reload({ ...doc, ...outer.pull!.preview })
    const feature = placed.features.at(-1)!
    assert.equal(feature.op, n > 0 ? 'join' : 'cut')
    assert.ok(feature.outlines?.some((o) => o.kind === 'hole'))
    assert.equal(mesh(placed).length, 1)
    assert.ok(Math.abs((area(placed) - area(doc)) / (Math.PI * 200 * n) - 1) < 0.003)
  }
  outer.op = 'new'
  previewProfile(doc, outer, 4, false)
  const placed = reload({ ...doc, ...outer.pull!.preview })
  assert.ok(placed.features.at(-1)?.through)
  assert.ok(Math.abs((area(placed) - area(doc)) / (Math.PI * 200 * 4) - 1) < 0.003)
  previewProfile(doc, outer, -4, false)
  assert.ok(outer.pull?.problem)
  assert.equal(outer.pull?.preview, undefined)
  const central = selectProfile(doc, s, [0, 0])!
  assert.equal(central.op, 'join')
  previewProfile(doc, central, -4, false)
  assert.equal(central.pull!.preview!.features.at(-1)!.op, 'cut')
})
test('Undo from the raised or cut checkpoint restores exactly the same closed path', () => {
  for (const task of ['button', 'recess'] as const) {
    const result = makeCheckpoint(data, task)
    const doc = triangleHistory(result)!
    assert.equal(doc.id, result.id)
    assert.equal(result.features.length, 2)
    assert.equal(doc.features.length, 1)
    assert.equal(doc.paths?.[0].hidden, false)
    assert.equal(closedAreas(doc.paths![0]).length, 1)
    assert.equal(result.paths![0].hidden, true)
  }
})
test('The finished controller contains eight solids and a STEP round trip retains its volume', async () => {
  const doc = makeCheckpoint(data, 'finished')
  const saved = reload(doc)
  assert.equal(mesh(saved).length, 8)
  const screws = saved.features.filter((f) => f.through && f.drill?.style === 'bore')
  assert.equal(screws.length, 4)
  assert.equal(new Set(screws.map((f) => [f.x, f.y].join(','))).size, 4)
  const grips = saved.features.find((f) => f.pattern?.count === 10)!
  assert.ok(grips && grips.drill && !grips.through)
  assert.equal(grips.h, 1.5)
  assert.equal(saved.features.find((f) => f.sweep)?.sweep?.width, 5)
  const file = await exportSTEP(saved.features)
  const raw = await file.text()
  assert.equal(raw.match(/MANIFOLD_SOLID_BREP/g)?.length, 8)
  const actual = await importSTEP(file)
  try {
    assert.ok(Math.abs(measureVolume(actual) / area(saved) - 1) < 0.002)
  } finally {
    actual.delete()
  }
})

test('A small closed profile keeps touch targets for its fill, edge, corner and circular center', () => {
  const t = keyPath(makeCheckpoint(data, 'raise'))!
  let count = 0
  const events = {
    save() {},
    refresh() {},
    warn(s: string) {
      assert.fail(s)
    },
    pickArea() {
      count++
      return true
    },
  }
  const ui = new PathUI(t, events)
  ui.choose('select')
  for (const reach of [2, 8, 12, 20]) {
    ui.hit([-26.66, 5], reach)
    ui.startDrag([-26.66, 5], reach)
    assert.ok(!ui.drag)
  }
  assert.equal(count, 4)
  ui.hit([-34.6, 5], 10)
  assert.equal(ui.picked.length, 1)
  assert.ok(ui.selection >= 0)
  ui.hit([-35, -10], 10)
  assert.ok(ui.data.points[ui.picked[0]])
  ui.startDrag([-35, 5], 10)
  assert.equal(ui.drag?.hit.kind, 'curve')
  ui.endDrag(false)
  const disk = new PathUI({ ...t, curves: [circle([0, 0], 6)], sketch: undefined }, events)
  disk.choose('select')
  disk.hit([0, 0], 10)
  assert.equal(count, 5)
  disk.startDrag([0, 0], 10)
  assert.equal(disk.drag?.hit.kind, 'point')
  assert.equal(count, 5)
})
