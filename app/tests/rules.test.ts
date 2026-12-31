import test from 'node:test'
import assert from 'node:assert/strict'
import { base, modify, readDrawing, type Feature } from '../src/model.ts'
import { editVertex, vertices, setRule, sketchOf } from '../src/profileEdit.ts'
import { distance } from '../src/sketchTools.ts'
import { status } from '../src/constraints.ts'
import { mirror } from '../src/patterns.ts'
const f: Feature = {
  ...base,
  w: 40,
  d: 20,
  h: 5,
  shape: 'polygon',
  points: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
  ],
  size: 0,
  radius: 0,
}
function rectangle() {
  let shape = f
  for (let i = 0; i < 4; i++) shape = setRule(shape, { type: i % 2 ? 'vertical' : 'horizontal', i })
  shape = setRule(shape, { type: 'fixed', i: 0 })
  shape = setRule(shape, { type: 'length', i: 0, value: 40 })
  return shape
}
test('locked dimensions stay true through dragging, solving, reloading and editing a driven edge', () => {
  const rect = rectangle()
  assert.equal(status(sketchOf(rect)).freedom, 1)
  assert.throws(() => editVertex(rect, 0, { kind: 'point', point: [5, 8] }), /Unpin/)
  const dragged = editVertex(rect, 2, { kind: 'point', point: [45, 30] }).feature
  const pts = vertices(dragged)
  assert.ok(distance(pts[2], [20, 30]) < 0.0001)
  assert.ok(distance(pts[0], [-20, -10]) < 0.0001)
  const reloaded = readDrawing({ name: 'locked', features: [dragged] }).features[0]
  const resized = editVertex(reloaded, 0, { kind: 'length', value: 31 }).feature
  assert.equal(resized.rules!.at(-1)!.value, 31)
  assert.ok(distance(vertices(resized)[2], [11, 30]) < 0.0001)
  assert.equal(resized.w, 31)
  assert.equal(dragged.w, 40)
  assert.throws(() => setRule(rect, { type: 'vertical', i: 0 }))
})
test('paired edges keep equal length and perpendicular direction after dragging', () => {
  let rect = setRule(f, { type: 'equal', i: 0, j: 1 })
  rect = setRule(rect, { type: 'perpendicular', i: 0, j: 1 })
  rect = editVertex(rect, 1, { kind: 'point', point: [15, -20] }).feature
  const [a, b, c] = vertices(rect)
  assert.ok(Math.abs(distance(a, b) - distance(b, c)) < 0.0001)
  assert.ok(Math.abs((a[0] - b[0]) * (b[0] - c[0]) + (a[1] - b[1]) * (b[1] - c[1])) < 0.0001)
})
test('index updates preserve constraints after topology edits, copies and mirrors', () => {
  let rect = setRule(f, { type: 'fixed', i: 3 })
  rect = setRule(rect, { type: 'length', i: 2, value: 40 })
  const extra = editVertex(rect, 1, { kind: 'add' }).feature
  assert.deepEqual(
    extra.rules?.map((r) => r.i),
    [4, 3],
  )
  const restored = editVertex(extra, 2, { kind: 'remove' }).feature
  assert.deepEqual(
    restored.rules?.map((r) => r.i),
    [3, 2],
  )
  assert.throws(() => editVertex(rect, 2, { kind: 'add' }), /Remove/)
  const [moved] = modify([rect], rect.id, { x: 50, rotation: 75 })
  assert.deepEqual(moved.rules, rect.rules)
  const mirrored = mirror([rect], { plane: 'yz' }).features[0]
  assert.deepEqual(
    mirrored.rules?.map((r) => r.i),
    [0, 0],
  )
})
test('malformed constraints are rejected on load', () => {
  for (const rule of [
    { type: 'length', i: 1, value: -20 },
    { type: 'vertical', i: 7 },
    { type: 'fixed', i: 0, j: 2 },
    { type: 'equal', i: 0, j: 0 },
    { type: 'fake', i: 0 },
  ]) {
    assert.throws(() => readDrawing({ name: 'bad', features: [{ ...f, rules: [rule] }] }), /valid/)
  }
})
