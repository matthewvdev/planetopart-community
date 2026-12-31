import assert from 'node:assert/strict'
import test from 'node:test'
import { type Brush, StrokeHistory, type Stamp } from '../src/sculpt/brush.ts'
import { startForm, startBody, sculptResult } from '../src/sculpt/draft.ts'
import { editLayer, layerStrength, maxLayers, scaleLayers, selectLayer } from '../src/sculpt/layers.ts'
import { subdivide, triangleSoup } from '../src/sculpt/surface.ts'
import { reviewRecipe } from '../src/agent/review.ts'
import { starters } from '../src/agent/templates.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { expand, readDrawing, type Drawing, type Feature } from '../src/model.ts'
import { packedDrawing, projectBlob } from '../src/projectIO.ts'
await initKernel()

function close(a: ArrayLike<number>, b: ArrayLike<number>, tolerance = 0.000015) {
  assert.equal(a.length, b.length)
  let diff = 0
  for (let j = 0; j < a.length; j++) diff = Math.max(diff, Math.abs(a[j] - b[j]))
  assert.ok(diff <= tolerance, 'Largest vertex change ' + diff)
}
const brush: Brush = { mode: 'raise', radius: 11, strength: 0.67, mirror: 'off' }
const hit: Stamp = { point: [0, 0, 20], normal: [0, 0, 1], pressure: 1 }
const other: Stamp = { point: [20, 0, 0], normal: [1, 0, 0], pressure: 0.7 }
const tap = (h: StrokeHistory, target = hit) => {
  assert.ok(h.apply(brush, target))
  assert.ok(h.commit())
}
const create = () => {
  const draft = startForm('sphere', 16, [40, 40, 40])
  const h = new StrokeHistory(draft.surface)
  const raw = h.surface.positions.slice()
  tap(h)
  return { h, draft, raw }
}
const asDrawing = (f: Feature): Drawing => ({
  name: 'Study',
  features: [f],
  id: 'study',
  selected: f.id,
  modified: 1,
})

test('Independent layers and a live blend undo as one gesture without changing other strokes', () => {
  const { h, raw } = create()
  const first = h.surface.positions.slice()
  assert.equal(h.surface.layers!.items[0].name, 'Layer 1')
  h.layer({ kind: 'add' })
  tap(h, other)
  const both = h.surface.positions.slice()
  for (let amount = 99; amount >= 30; amount--) h.layer({ kind: 'amount', index: 0, amount }, true)
  assert.ok(h.commit())
  close(
    h.surface.positions,
    both.map((x, i) => x - (first[i] - raw[i]) * 0.7),
  )
  assert.ok(h.undo())
  close(h.surface.positions, both, 0)
  assert.equal(h.surface.layers!.items[0].amount, 100)
  assert.ok(h.undo(true))
  assert.equal(h.surface.layers!.items[0].amount, 30)
  h.layer({ kind: 'visibility', index: 0 })
  close(
    h.surface.positions,
    both.map((n, i) => n - first[i] + raw[i]),
  )
  h.layer({ kind: 'visibility', index: 1 })
  close(h.surface.positions, raw)
  assert.equal(layerStrength(h.surface), 0)
  assert.equal(h.apply(brush, hit), false)
  assert.equal(h.commit(), false)
  h.layer({ kind: 'visibility', index: 0 })
  assert.ok(selectLayer(h.surface, 0))
  assert.equal(layerStrength(h.surface), 0.3)
  const mixed = h.surface.positions.slice()
  tap(h)
  h.layer({ kind: 'amount', index: 0, amount: 0 })
  close(h.surface.positions, raw)
  h.undo()
  h.undo()
  close(h.surface.positions, mixed, 0)
})

test('Baking keeps only visible geometry and is undoable. Masks are independent of layers.', () => {
  const { h, raw } = create()
  h.layer({ kind: 'rename', index: 0, name: 'Comfort ridge' })
  h.layer({ kind: 'add' })
  tap(h, other)
  h.layer({ kind: 'visibility', index: 0 })
  assert.ok(h.protect('base'))
  const mask = h.brush.mask.slice()
  const last = h.surface.positions.slice()
  h.layer({ kind: 'bake' })
  assert.equal(h.surface.layers, undefined)
  close(h.surface.positions, last, 0)
  h.undo()
  assert.equal(h.surface.layers!.items[0].name, 'Comfort ridge')
  h.layer({ kind: 'remove', index: 1 })
  close(h.surface.positions, raw)
  h.layer({ kind: 'remove', index: 0 })
  assert.equal(h.surface.layers, undefined)
  close(h.brush.mask, mask, 0)
  h.undo()
  assert.equal(h.surface.layers!.items[0].visible, false)
  assert.throws(() => h.layer({ kind: 'rename', index: 0, name: '  ' }), /name/)
  close(h.brush.mask, mask, 0)
})

test('Refinement, resizing and saved vertex order keep a removable, correctly located stroke', async () => {
  const { h, draft, raw } = create()
  const surface = (draft.surface = subdivide(h.surface))
  const reference = subdivide({ ...h.surface, positions: raw, layers: undefined })
  const scale: [number, number, number] = [1.2, 0.75, 2]
  for (const p of [surface.positions, reference.positions])
    for (let i = 0; i < p.length; i++) p[i] *= scale[i % 3]
  scaleLayers(surface, scale)
  editLayer(surface, { kind: 'amount', index: 0, amount: 50 })
  const saved = sculptResult(draft, 'Relief', '#986351')
  const doc = readDrawing(JSON.parse(await projectBlob(asDrawing(saved)).text()))
  const reopened = startBody(doc, saved.id)
  const center = saved.mesh!.center
  const recover = () => triangleSoup(reopened.surface).map((n, i) => n + center[i % 3])
  close(recover(), triangleSoup(surface))
  assert.equal(reopened.surface.layers!.items[0].amount, 50)
  editLayer(reopened.surface, { kind: 'visibility', index: 0 })
  close(recover(), triangleSoup(reference))
  editLayer(reopened.surface, { kind: 'visibility', index: 0 })
  close(recover(), triangleSoup(surface))
})

test('A sculptable agent draft keeps brush groups, hand edits and CAD pockets independent after save', async () => {
  const model = structuredClone(starters.find((s) => s.id === 'pebble')!.model)
  const { doc, meshes } = await reviewRecipe(model)
  const f = doc.features[0]
  const shell = startBody(doc, f.id)
  const h = new StrokeHistory(shell.surface)
  assert.deepEqual(
    shell.surface.layers!.items.map((l) => l.name),
    ['Carve · X mirror', 'Smooth · X mirror'],
  )
  assert.equal(shell.surface.layers!.active, -1)
  h.layer({ kind: 'visibility', index: 1 })
  h.layer({ kind: 'visibility', index: 0 })
  const raw = sculptResult(shell, shell.name, shell.color)
  delete model.features[0].strokes
  const base = await reviewRecipe(model)
  const [back] = buildSolids([raw])
  const [plain] = buildSolids([base.doc.features[0]])
  assert.ok(Math.abs(back.volume - plain.volume) < 0.1)
  h.undo()
  h.undo()
  const spot = Array.from(shell.surface.positions.slice(0, 3)) as Stamp['point']
  const direction = Array.from(h.brush.normals.slice(0, 3)) as Stamp['normal']
  tap(h, { point: spot, normal: direction, pressure: 1 })
  assert.equal(shell.surface.layers!.items.length, 3)
  h.layer({ kind: 'rename', index: 2, name: 'My edit' })
  h.layer({ kind: 'amount', index: 0, amount: 65 })
  const edited = sculptResult(shell, shell.name, shell.color)
  const after = readDrawing(
    JSON.parse(await projectBlob({ ...doc, features: [edited, ...doc.features.slice(1)] }).text()),
  )
  const again = startBody(after, f.id).surface
  assert.deepEqual(
    again.layers!.items.map((l) => l.amount),
    [65, 100, 100],
  )
  assert.equal(again.layers!.items[2].name, 'My edit')
  const rebuilt = buildSolids(expand(after.features))
  assert.deepEqual(
    rebuilt.map((m) => m.id),
    ['shell', 'grille', 'control'],
  )
  for (const id of ['speakerSeat', 'knobSeat']) assert.ok(rebuilt[0].owners.includes(id))
  close(rebuilt[1].positions, meshes[1].positions, 0)
  close(rebuilt[2].positions, meshes[2].positions, 0)
  assert.notEqual(rebuilt[0].volume, meshes[0].volume)
})
test('Long brush recipes always reserve a layer for the next hand edit', async () => {
  const model = structuredClone(starters.find((s) => s.id === 'pebble')!.model)
  const mark = model.features[0].strokes![0]
  model.features[0].strokes = Array.from({ length: 12 }, () => ({ ...mark, repeat: 1, strength: 0.1 }))
  const { doc } = await reviewRecipe(model)
  const { surface } = startBody(doc, 'shell')
  assert.equal(surface.layers!.items.length, maxLayers - 1)
  assert.equal(surface.layers!.items.at(-1)!.name, 'Finishing marks')
  assert.equal(surface.layers!.active, -1)
  editLayer(surface, { kind: 'add' })
  assert.equal(surface.layers!.items.length, maxLayers)
  assert.throws(() => editLayer(surface, { kind: 'add' }), /eight/)
})

test('A copied mesh cannot steal another layer stack. Invalid sparse records are rejected.', () => {
  const { draft } = create()
  const f = sculptResult(draft, draft.name, draft.color)
  const other = structuredClone(f)
  other.mesh!.layers!.items[0].name = 'Other detail'
  other.id = other.body = 'other'
  const doc = asDrawing(f)
  doc.features.push(other)
  const packed = packedDrawing(doc)
  const loaded = readDrawing(packed)
  assert.equal(loaded.features[1].mesh!.layers!.items[0].name, 'Other detail')
  for (const change of [
    (f: Feature) => delete f.sculpted,
    (f: Feature) => (f.mesh!.layers!.active = 99),
    (f: Feature) => f.mesh!.layers!.vertices--,
    (f: Feature) => f.mesh!.layers!.items[0].offsets.push(1),
    (f: Feature) => (f.mesh!.layers!.items[0].offsets[0] = NaN),
    (f: Feature) => (f.mesh!.layers!.items[0].offsets[0] = -1),
    (f: Feature) => (f.mesh!.layers!.items[0].offsets[0] = 1e9),
    (f: Feature) => (f.mesh!.layers!.items[0].offsets[1] = Infinity),
    (f: Feature) => (f.mesh!.layers!.items[0].name = ''),
    (f: Feature) => (f.mesh!.layers!.items[0].amount = 101),
  ]) {
    const broken = structuredClone(f)
    change(broken)
    assert.throws(() => readDrawing(asDrawing(broken)), /valid PlaneToPart/)
  }
})

test('Named grip layers group adjacent strokes while preserving every vertex', async () => {
  const model = structuredClone(starters.find((s) => s.id === 'pebble')!.model)
  const { doc: original } = await reviewRecipe(model)
  for (const s of model.features[0].strokes!) s.layer = 'Palm rest'
  const { doc } = await reviewRecipe(model)
  const shell = doc.features[0]
  assert.deepEqual(
    shell.mesh!.layers!.items.map((row) => row.name),
    ['Palm rest'],
  )
  close(shell.mesh!.positions, original.features[0].mesh!.positions, 0)
  const draft = startBody(doc, shell.id)
  editLayer(draft.surface, { kind: 'visibility', index: 0 })
  assert.ok(draft.surface.layers!.items[0].offsets.some((value) => !!value))
})
