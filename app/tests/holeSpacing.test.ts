import assert from 'node:assert/strict'
import test from 'node:test'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { type Drawing, type Feature, base, sample, readDrawing, expand } from '../src/model.ts'
import { faceOf } from '../src/faces.ts'
import { holePlan, placeCenter, startHoles } from '../src/holes.ts'
import { type PairEdit, holeLayout, spaceHoles } from '../src/holeSpacing.ts'
import { importArtwork } from '../src/artwork.ts'
import { dimensionKey } from '../src/variables.ts'
import { exportSTEP } from '../src/step.ts'
import { importSTEP, measureVolume } from 'replicad'
import { constrain } from '../src/sketch.ts'
await initKernel()
const patch: PairEdit = { first: 0, second: 1, anchor: 'middle', span: 55 }
const volume = (doc: Drawing) => buildSolids(expand(doc.features), doc.combines)[0].volume
const reopen = (doc: Drawing) => readDrawing(JSON.parse(JSON.stringify(doc)))
const change = (doc: Drawing, edit: Partial<PairEdit> = {}) => {
  const layout = holeLayout(doc)
  assert.ok(layout, 'missing a pair')
  return reopen({ ...doc, ...spaceHoles(doc, layout, { ...patch, ...edit }) })
}
function linked() {
  return importArtwork(
    '<svg xmlns="http://www.w3.org/2000/svg" width="80mm" height="40mm" viewBox="0 0 80 40"><rect width="80" height="40" fill="#2244ff"/><circle cx="15" cy="20" r="3" fill="white"/><circle cx="65" cy="20" r="3" fill="white"/></svg>',
    'Bracket.svg',
    { colors: ['#2244ff'], lift: 4 },
  )
}
const drilled = (
  points: [number, number][] = [
    [-25, 0],
    [25, 0],
  ],
  style: 'plain' | 'bore' | 'sink' = 'plain',
) => {
  const box: Feature = { ...base, w: 80, d: 42, radius: 4, h: 14, size: 0 }
  const d: Drawing = { ...sample(), features: [box], selected: box.id }
  let draft = startHoles(d, box, faceOf(d.features, { of: box.id, key: 'top' }))
  for (const p of points) draft = placeCenter(draft, p)
  const plan = holePlan(d, { ...draft, drill: { ...draft.drill, style } })
  return reopen({ ...d, features: plan.features })
}

test('A linked plate retains its driving sketch, outer size, hole identity and STEP volume', async () => {
  const d = linked()
  const before = structuredClone(d)
  const next = change(d, { diameter: 6.35 })
  assert.deepEqual(d, before)
  const [root, a, b] = next.features
  assert.equal(root.w, 80)
  assert.equal(root.h, 4)
  assert.deepEqual(
    [a.x, b.x].sort((x, y) => x - y),
    [-27.5, 27.5],
  )
  assert.deepEqual([a.w, b.w], [6.35, 6.35])
  assert.ok(a.through && b.through)
  assert.deepEqual(root.pathLink!.holes, d.features[0].pathLink!.holes)
  assert.equal(root.pathLink!.stale, false)
  const reopened = change(next, { span: 46, diameter: 7 })
  assert.deepEqual(reopened.paths![0].sketch!.constraints.map((c) => c.type).sort(), [
    'diameter',
    'diameter',
    'distance',
  ])
  assert.equal(Math.abs(reopened.features[1].x - reopened.features[2].x), 46)
  const shape = await importSTEP(await exportSTEP(reopened.features))
  try {
    assert.ok(Math.abs(measureVolume(shape) - 4 * (80 * 40 - 2 * Math.PI * (7 / 2) ** 2)) < 0.003)
  } finally {
    shape.delete()
  }
})
test('Fixed points stay fixed even when the selected midpoint would otherwise move them', () => {
  const d = linked()
  const layout = holeLayout(d)!
  const p = d.paths![0]
  const changeRule = constrain(p.sketch!, { type: 'fixed', point: layout.holes[0].point! })
  assert.ok(changeRule.ok)
  p.sketch = changeRule.sketch
  assert.throws(() => change(d), /center is fixed/)
  assert.throws(() => change(d, { anchor: 'second' }), /center is fixed/)
  const next = change(d, { anchor: 'first' })
  assert.equal(next.features[1].x, d.features[1].x)
  assert.equal(Math.abs(next.features[2].x - next.features[1].x), 55)
})
test('A single anchor works in either direction and with angled centers', () => {
  const d = drilled([
    [-12, -9],
    [12, 9],
  ])
  const next = change(d, { anchor: 'second', span: 35 })
  assert.deepEqual(
    next.features.slice(1).map((f) => [f.x, f.y]),
    [
      [-16, -12],
      [12, 9],
    ],
  )
  const fixed = change(d, { anchor: 'first', span: 35 })
  assert.deepEqual(
    fixed.features.slice(1).map((f) => [f.x, f.y]),
    [
      [-12, -9],
      [16, 12],
    ],
  )
  assert.ok(Math.abs(volume(d) - volume(fixed)) < 0.01)
})
test('Adjusting two out of three drills preserves the other drill and its recess', () => {
  const d = drilled(
    [
      [-25, 0],
      [0, 0],
      [25, 0],
    ],
    'bore',
  )
  const next = change({ ...d, selected: d.features[3].id }, { first: 0, second: 2, span: 54, diameter: 6.5 })
  assert.deepEqual(next.features[2], d.features[2])
  assert.deepEqual(
    next.features.slice(1).map((f) => f.x),
    [-27, 0, 27],
  )
  assert.ok(next.features.slice(1).every((f) => f.drill?.head === 12 && f.drill.depth === 3))
  assert.throws(() => change(d, { span: 10 }), /touch or overlap/)
  assert.throws(() => change(d, { diameter: 13, first: 0, second: 2 }), /recess/)
})
test('Reject collisions, broken links, repeated features, invalid inputs and stale edits without changing the design', () => {
  const d = linked()
  const original = structuredClone(d)
  for (const span of [0, NaN, Infinity, 50000, 6, 2, 78]) assert.throws(() => change(d, { span }))
  assert.throws(() => change(d, { first: 1, second: 1 }), /different holes/)
  assert.throws(() => change(d, { diameter: NaN }), /diameter/)
  const layout = holeLayout(d)!
  assert.throws(() => spaceHoles(original, layout, patch), /design changed/)
  assert.deepEqual(d, original)
  const off = structuredClone(d)
  off.features[0].pathLink!.stale = true
  assert.equal(holeLayout(off), undefined)
  assert.equal(holeLayout(sample()), undefined)
  const paused = drilled()
  paused.features[1].hidden = true
  assert.equal(holeLayout(paused), undefined)
})
test('An existing dimension formula cannot be silently dropped by a spacing edit', () => {
  const d = drilled()
  d.parameters = { variables: [], links: [{ target: dimensionKey(d.features[1].id, 'x'), formula: '-25' }] }
  assert.throws(() => change(d), /linked dimension|cannot take/)
  const next = change(d, { anchor: 'first' })
  assert.deepEqual(next.parameters, d.parameters)
})
