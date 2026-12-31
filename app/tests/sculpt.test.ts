import assert from 'node:assert/strict'
import test from 'node:test'
import { SculptBrush, StrokeHistory, type Brush, type Mode, type Stamp } from '../src/sculpt/brush.ts'
import {
  seed,
  subdivide,
  triangleSoup,
  weldSurface,
  surfaceNormals,
  type Surface,
} from '../src/sculpt/surface.ts'
import { openingMask, openingTools } from '../src/sculpt/openings.ts'
import { startBody, startForm, sculptResult, presets } from '../src/sculpt/draft.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { boundingBox, type Vec3 } from '../src/measurements.ts'
import { expand, readDrawing, base, type Feature, type Drawing } from '../src/model.ts'
import { reviewRecipe } from '../src/agent/review.ts'
import { starters } from '../src/agent/templates.ts'
await initKernel()

const sphere = () => seed('sphere', [40, 40, 40])
const brush: Brush = { mode: 'raise', radius: 12, mirror: 'off', strength: 0.65 }
const top: Stamp = { point: [0, 0, 20], normal: [0, 0, 1], pressure: 1 }
function closed(surface: Surface) {
  const { positions: p, triangles: t } = surface
  assert.ok(p.every(Number.isFinite))
  const edges = new Set<number>()
  for (let i = 0; i < t.length; i += 3)
    for (let j = 0; j < 3; j++) {
      const a = t[i + j],
        b = t[i + ((j + 1) % 3)]
      assert.notEqual(a, b)
      assert.ok(a * 3 < p.length)
      assert.ok(!edges.has(a * p.length + b))
      edges.add(a * p.length + b)
    }
  for (const key of edges) assert.ok(edges.has((key % p.length) * p.length + Math.floor(key / p.length)))
  assert.equal(p.length / 3 - edges.size / 2 + t.length / 3, 2)
  const normals = surfaceNormals(surface)
  for (let i = 0; i < p.length; i += 3)
    assert.ok(Math.abs(Math.hypot(normals[i], normals[i + 1], normals[i + 2]) - 1) < 1e-5)
}
const docFor = (f: Feature): Drawing => ({
  id: 'sculpt',
  modified: 0,
  features: [f],
  name: 'Sculpt test',
  selected: f.id,
})
for (const id of Object.keys(presets) as (keyof typeof presets)[]) {
  test(id + ' is closed, fits the specified dimensions and refines without creating cracks', () => {
    const draft = startForm(id)
    closed(draft.surface)
    assert.deepEqual(boundingBox(draft.surface.positions).size, presets[id].size)
    assert.deepEqual(triangleSoup(weldSurface(triangleSoup(draft.surface))), triangleSoup(draft.surface))
    const next = subdivide(draft.surface)
    closed(next)
    assert.deepEqual(boundingBox(next.positions), boundingBox(draft.surface.positions))
    assert.throws(() => subdivide(next), /60,000/)
    const f = sculptResult(draft, draft.name, draft.color)
    const [original] = buildSolids([f])
    const [fine] = buildSolids([sculptResult({ ...draft, surface: next }, draft.name, draft.color)])
    assert.ok(Math.abs(fine.volume / original.volume - 1) < 1e-5)
    assert.ok(readDrawing(docFor(f)).features[0].sculpted)
  })
}
for (const mode of ['raise', 'carve', 'smooth', 'pinch', 'flatten', 'grab'] as Mode[]) {
  test(mode + ' changes only nearby front-facing vertices and leaves a valid solid', () => {
    const mesh = sphere()
    const tool = new SculptBrush(mesh)
    const before = mesh.positions.slice()
    assert.ok(tool.stamp({ ...brush, mode }, { ...top, delta: [1, 1, 2] }))
    let count = 0
    for (let i = 0; i < before.length; i++)
      if (before[i] !== mesh.positions[i]) {
        count++
        const j = i - (i % 3)
        assert.ok(Math.hypot(before[j], before[j + 1], before[j + 2] - 20) < brush.radius + 0.00001)
      }
    assert.ok(count > 20)
    if (mode === 'raise') assert.ok(boundingBox(mesh.positions).max[2] > 20)
    if (mode === 'carve') assert.ok(boundingBox(mesh.positions).max[2] < 20)
    closed(mesh)
    const f = sculptResult({ ...startForm(), surface: mesh }, mode, '#984153')
    assert.ok(buildSolids([f])[0].volume > 0)
  })
}
test('pressure is proportional, deleted marks stay deleted and undo is per stroke', () => {
  const history = new StrokeHistory(sphere())
  const before = history.surface.positions.slice()
  assert.ok(!history.apply(brush, { ...top, pressure: 0 }))
  assert.equal(history.commit(), false)
  history.apply(brush, { ...top, pressure: 0.5 })
  const half = boundingBox(history.surface.positions).max[2] - 20
  history.cancel()
  assert.deepEqual(history.surface.positions, before)
  history.apply(brush, top)
  assert.ok(Math.abs(boundingBox(history.surface.positions).max[2] - 20 - 2 * half) < 1e-5)
  history.apply(brush, top)
  const after = history.surface.positions.slice()
  assert.ok(history.commit())
  assert.ok(history.undo())
  assert.deepEqual(history.surface.positions, before)
  assert.ok(!history.canUndo)
  history.undo(true)
  assert.deepEqual(history.surface.positions, after)
  history.undo()
  history.apply({ ...brush, mode: 'pinch' }, top)
  history.commit()
  assert.ok(!history.canRedo)
})
test('each mirror plane reflects the brush force and avoids doubling a centered stamp', () => {
  for (const [axis, mirror] of (['x', 'y', 'z'] as const).entries()) {
    const tool = new SculptBrush(sphere())
    const normal: Vec3 = [0, 0, 0]
    normal[axis] = 1
    const point = normal.map((n) => 20 * n) as Vec3
    assert.ok(tool.stamp({ ...brush, mirror }, { point, normal, pressure: 1 }))
    const b = boundingBox(tool.surface.positions)
    assert.ok(b.max[axis] > 20 && Math.abs(b.min[axis] + b.max[axis]) < 1e-6)
  }
  const a = new SculptBrush(sphere()),
    b = new SculptBrush(sphere())
  a.stamp(brush, top)
  b.stamp({ ...brush, mirror: 'x' }, top)
  // The mirror explicitly pins the seam. Unconstrained normals can differ by a float rounding error.
  assert.ok(a.surface.positions.every((v, i) => Math.abs(v - b.surface.positions[i]) < 1e-6))
})
test('reopening an asymmetric sculpt at a rotated offset preserves the untouched surface', () => {
  const draft = startForm('sphere', 24, [40, 40, 40])
  const f = sculptResult(draft, 'Rotated', '#123456', [35, 2, 20])
  f.rotation = 32
  const d = startBody(docFor(f), f.id)
  const tool = new SculptBrush(d.surface)
  tool.stamp(brush, { ...top, normal: [1, 0, 0], point: [20, 0, 0] })
  const applied = sculptResult(d, f.name, f.color)
  const [before] = buildSolids([applied])
  const again = startBody(readDrawing(docFor(applied)), f.id)
  const result = sculptResult(again, f.name, f.color)
  const [after] = buildSolids([result])
  assert.equal(applied.id, result.id)
  assert.ok(Math.abs(before.volume / after.volume - 1) < 1e-6)
  const bounds = boundingBox(before.positions)
  assert.ok(boundingBox(after.positions).center.every((n, i) => Math.abs(n - bounds.center[i]) < 0.001))
})
test('a sculpted copy has a new identity and keeps the original measured part to its left', () => {
  const f: Feature = {
    ...base,
    shape: 'rect',
    body: 'plate',
    op: 'new',
    id: 'plate',
    w: 60,
    d: 40,
    h: 6,
    x: 80,
    y: 0,
    z: 0,
    size: 0,
    radius: 0,
  }
  const doc = docFor(f)
  const before = structuredClone(doc)
  const draft = startBody(doc, f.id)
  const copy = sculptResult(draft, draft.name, draft.color)
  assert.deepEqual(doc, before)
  assert.notEqual(f.id, copy.id)
  assert.ok(draft.surface.triangles.length > 36)
  const [left, right] = buildSolids([f, copy])
  assert.ok(boundingBox(left.positions).max[0] < boundingBox(right.positions).min[0])
  assert.ok(Math.abs(left.volume - right.volume) < 0.001)
})
test('agent brush instructions and a manual retouch keep the separate speaker components and live pockets', async () => {
  const model = structuredClone(starters.find((s) => s.id === 'pebble')!.model)
  const { doc, meshes } = await reviewRecipe(model)
  delete model.features[0].strokes
  const raw = await reviewRecipe(model)
  assert.ok(meshes[0].volume < raw.meshes[0].volume)
  const draft = startBody(doc, 'shell')
  const brushEngine = new SculptBrush(draft.surface)
  brushEngine.stamp(
    { ...brush, mode: 'smooth', radius: 20 },
    { point: [0, -41, 0], normal: [0, -1, 0], pressure: 0.8 },
  )
  const updated = sculptResult(draft, draft.name, draft.color)
  const result = buildSolids(expand([updated, ...doc.features.slice(1)]))
  assert.deepEqual(
    result.map((m) => m.id),
    ['shell', 'grille', 'control'],
  )
  assert.notEqual(result[0].volume, meshes[0].volume)
  for (const i of [1, 2]) assert.equal(result[i].volume, meshes[i].volume)
  assert.ok(result[0].owners.includes('speakerSeat') && result[0].owners.includes('knobSeat'))
})
test('invalid or oversized surfaces do not become project features', () => {
  assert.throws(() => seed('sphere', [10, -1, 5]))
  assert.throws(() => seed('sphere', [10, 20, 30], 82))
  assert.throws(() => weldSurface([1, 2, 3]))
  assert.throws(() => sculptResult(startForm(), '  ', '#222223'))
  assert.throws(() => sculptResult(startForm(), 'Wrong paint', 'red'))
  const f = { ...base, sculpted: true }
  assert.throws(() => readDrawing(docFor(f as Feature)))
})
test('a mask holds fully protected vertices through all six brushes, including mirrored strokes', () => {
  const h = new StrokeHistory(sphere())
  h.apply({ ...brush, mask: 'paint', mirror: 'z' }, top)
  assert.ok(h.commit())
  const before = h.surface.positions.slice()
  const protectedIndices = Array.from(h.brush.mask.entries())
    .filter(([, n]) => n === 1)
    .map(([i]) => i)
  assert.ok(protectedIndices.length > 12)
  assert.ok(protectedIndices.some((i) => before[3 * i + 2] < 0))
  assert.ok(protectedIndices.some((i) => before[3 * i + 2] > 0))
  for (const mode of ['raise', 'carve', 'smooth', 'pinch', 'flatten', 'grab'] as Mode[]) {
    assert.ok(h.apply({ ...brush, radius: 18, mode, mirror: 'z' }, { ...top, delta: [0.2, 0.5, 0.3] }))
    assert.ok(h.commit())
    for (const i of protectedIndices)
      for (const j of [0, 1, 2]) assert.equal(h.surface.positions[3 * i + j], before[3 * i + j])
  }
  h.apply({ ...brush, mask: 'erase', mirror: 'z' }, top)
  assert.ok(h.commit())
  assert.ok(h.brush.mask.every((n) => n < 1e-5))
  assert.ok(h.undo())
  assert.ok(protectedIndices.every((i) => h.brush.mask[i] === 1))
})
test('base protection, cancel, inversion, clearing and refinement preserve undo and project boundaries', () => {
  const h = new StrokeHistory(sphere())
  assert.ok(!h.protect('clear'))
  assert.ok(h.protect('base'))
  const bottom = h.brush.mask.slice()
  assert.ok(bottom.some((n) => n === 1) && bottom.some((n) => !n))
  h.surface.positions.forEach((n, i) => {
    if (i % 3 === 2 && n <= -16.8) assert.equal(bottom[(i - 2) / 3], 1)
    if (i % 3 === 2 && n > -13) assert.equal(bottom[(i - 2) / 3], 0)
  })
  h.apply({ ...brush, mode: 'grab', mask: 'paint' }, top)
  assert.ok(h.brush.mask.some((v, i) => v !== bottom[i]))
  h.cancel()
  assert.deepEqual(h.brush.mask, bottom)
  assert.ok(h.protect('invert'))
  assert.ok(h.brush.mask.every((v, i) => Math.abs(v + bottom[i] - 1) < 0.00001))
  assert.ok(h.protect('clear'))
  assert.ok(h.brush.mask.every((n) => n === 0))
  assert.ok(h.undo() && h.undo())
  assert.deepEqual(h.brush.mask, bottom)
  const finer = subdivide(h.surface)
  assert.deepEqual(finer.mask!.slice(0, bottom.length), bottom)
  assert.equal(finer.positions.length / 3, finer.mask!.length)
  const body = sculptResult({ ...startForm(), surface: finer }, 'Study', '#056189')
  assert.ok(!JSON.stringify(body).includes('mask'))
})

function protectedWhere(
  surface: Surface,
  weights: Float32Array,
  near: (x: number, y: number, z: number) => boolean,
  expected: number,
) {
  const p = surface.positions
  let matches = 0
  weights.forEach((weight, i) => {
    const x = p[3 * i],
      y = p[3 * i + 1],
      z = p[3 * i + 2]
    if (near(x, y, z)) {
      assert.equal(weight, expected, [x, y, z].join(', '))
      ++matches
    }
  })
  assert.ok(matches > 0, 'The inspected region must contain vertices')
}
test('speaker pockets protect the front, leave the back editable and combine with the painted mask', async () => {
  const { doc } = await reviewRecipe(starters.find((s) => s.id === 'pebble')!.model)
  const draft = startBody(doc, 'shell')
  const before = structuredClone(doc)
  assert.deepEqual(
    openingTools(doc, draft).map((f) => f.id),
    ['speakerSeat', 'knobSeat'],
  )
  const grille = openingMask(doc, draft, 'speakerSeat', 2)
  const knob = openingMask(doc, draft, 'knobSeat', 2)
  const all = openingMask(doc, draft, '', 2)
  assert.ok(all.every((n, i) => n === Math.max(grille[i], knob[i])))
  const surface = draft.surface
  protectedWhere(surface, grille, (x, y, z) => Math.hypot(x + 19, y) < 24 && z > 14, 1)
  protectedWhere(surface, grille, (x, y, z) => Math.hypot(x - 27, y) < 9 && z > 14, 0)
  protectedWhere(surface, knob, (x, y, z) => Math.hypot(x - 27, y) < 9 && z > 14, 1)
  protectedWhere(surface, all, (x, y, z) => z < 0 || y > 37, 0)
  const history = new StrokeHistory(surface)
  assert.ok(history.protect('base'))
  const baseWeights = history.brush.mask.slice()
  assert.ok(history.addMask(grille))
  assert.ok(!history.addMask(grille))
  assert.ok(history.addMask(knob))
  assert.ok(history.brush.mask.every((n, i) => n === Math.max(all[i], baseWeights[i])))
  assert.ok(history.undo() && history.undo())
  assert.deepEqual(history.brush.mask, baseWeights)
  assert.ok(history.undo(true) && history.undo(true))
  assert.throws(() => history.addMask(new Float32Array(1)), /surface changed/)
  const point: Stamp = { point: [-19, 0, 21], normal: [0, 0, 1], pressure: 1 }
  const beforeStroke = surface.positions.slice()
  const unmasked = startBody(doc, 'shell')
  assert.ok(new SculptBrush(unmasked.surface).stamp({ ...brush, strength: 1 }, point))
  assert.notDeepEqual(unmasked.surface.positions, beforeStroke)
  history.apply({ ...brush, strength: 1 }, point)
  assert.ok(!history.commit())
  assert.deepEqual(surface.positions, beforeStroke)
  assert.ok(
    history.apply(
      { ...brush, mirror: 'x', strength: 1 },
      { point: [30, -34, 0], normal: [0, -1, 0], pressure: 1 },
    ),
  )
  assert.ok(history.commit())
  assert.equal(
    all.some(
      (n, i) => n === 1 && [0, 1, 2].some((j) => surface.positions[3 * i + j] !== beforeStroke[3 * i + j]),
    ),
    false,
  )
  assert.deepEqual(doc, before)
})
test('CAD copy uses the original counterbore pattern and excludes adjacent bodies', async () => {
  const { doc } = await reviewRecipe(starters.find((s) => s.id === 'dial')!.model)
  const draft = startBody(doc, 'base')
  assert.ok(draft.origin[0] > 100)
  assert.deepEqual(
    openingTools(doc, draft).map((f) => f.id),
    ['mounts', 'socket'],
  )
  const mask = openingMask(doc, draft, 'mounts', 1)
  const socket = openingMask(doc, draft, 'socket', 1)
  for (const a of [-40, 40])
    for (const b of [-29, 29]) {
      protectedWhere(draft.surface, mask, (x, y) => Math.hypot(x - a, y - b) < 5.1, 1)
      protectedWhere(draft.surface, socket, (x, y) => Math.hypot(x - a, y - b) < 5.1, 0)
    }
  protectedWhere(draft.surface, mask, (x, y) => Math.hypot(x, y) < 15.5, 0)
  protectedWhere(draft.surface, socket, (x, y) => Math.hypot(x, y) < 15.5, 1)
  assert.throws(() => openingMask(doc, draft, 'fit', 1), /existing round/)
  assert.throws(() => openingMask(doc, draft, '', 0), /positive/)
  assert.throws(() => openingMask(doc, startForm(), '', 1), /existing round/)
})
test('a rotated rectangular cut protects only the matching side on another workplane', () => {
  const f = sculptResult(startForm('sphere', 24, [40, 40, 40]), 'Side grip', '#343456', [35, -12, 28])
  f.plane = 'xz'
  f.rotation = 90
  const pocket: Feature = {
    ...base,
    body: f.id,
    op: 'cut',
    id: 'pocket',
    w: 20,
    d: 4,
    h: 6,
    x: 35,
    y: -28,
    z: 5,
    rotation: 90,
    radius: 1,
    size: 0,
  }
  const doc = docFor(f)
  doc.features.push(
    pocket,
    { ...pocket, id: 'inactive', hidden: true },
    { ...pocket, id: 'angled', draft: 14 },
    { ...pocket, id: 'distant', x: 481 },
  )
  const draft = startBody(doc, f.id)
  assert.deepEqual(
    openingTools(doc, draft).map((f) => f.id),
    ['pocket', 'distant'],
  )
  const mask = openingMask(doc, draft, 'pocket', 0.5)
  protectedWhere(draft.surface, mask, (x, y, z) => x > 17.5 && Math.abs(y) < 1.8 && Math.abs(z) < 9, 1)
  protectedWhere(draft.surface, mask, (x, y, z) => x > 17.5 && Math.abs(y) > 8 && Math.abs(z) < 1.8, 0)
  protectedWhere(draft.surface, mask, (x) => x < 10, 0)
  assert.throws(() => openingMask(doc, draft, 'distant', 1), /No vertices/)
})
