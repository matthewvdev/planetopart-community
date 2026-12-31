import test from 'node:test'
import assert from 'node:assert/strict'
import { base, modify, readDrawing, type Feature } from '../src/model.ts'
import { editVertex, vertices } from '../src/profileEdit.ts'
import { distance, type Pt } from '../src/sketchTools.ts'
const square: Feature = {
  ...base,
  w: 20,
  d: 20,
  h: 5,
  radius: 0,
  size: 0,
  shape: 'polygon',
  points: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
  ],
}
test('moving a corner keeps other coordinates, profile rotation, and box integrity on every plane', () => {
  for (const plane of ['xy', 'xz', 'yz'] as const) {
    const original = { ...square, x: -0.145, y: 18.309, rotation: 41.1, plane }
    const pts = vertices(original)
    let item: Feature = original
    for (let k = 0; k < 75; k++) {
      const point: Pt = [pts[1][0] + k * 0.012, pts[1][1] - k * 0.1]
      const edited = editVertex(item, 1, { kind: 'point', point })
      item = readDrawing({ name: 'check', features: [edited.feature] }).features[0]
      const check = vertices(item)
      assert.equal(item.rotation, original.rotation)
      for (let i = 0; i < pts.length; i++) assert.ok(distance(i === 1 ? point : pts[i], check[i]) < 1e-9)
    }
  }
})
test('edit the selected outgoing segment, split it, remove the new vertex, and finish individual corners', () => {
  const angled = editVertex(square, 0, { kind: 'angle', value: 15 }).feature
  const pts = vertices(angled)
  assert.ok(Math.abs(distance(pts[0], pts[1]) - 20) < 1e-6)
  const straight = editVertex(angled, 0, { kind: 'horizontal' }).feature
  const extended = editVertex(straight, 0, { kind: 'length', value: 25 }).feature
  assert.ok(distance(vertices(extended)[1], [15, -10]) < 1e-6)
  const split = editVertex(extended, 3, { kind: 'add' })
  assert.equal(split.selected, 4)
  assert.deepEqual(vertices(split.feature)[4], [-10, 0])
  const deleted = editVertex(split.feature, 4, { kind: 'remove' })
  assert.deepEqual(deleted.feature.points, extended.points)
  assert.deepEqual(vertices(editVertex(square, 0, { kind: 'chamfer', value: 3 }).feature).slice(0, 2), [
    [-10, -7],
    [-7, -10],
  ])
  assert.ok(vertices(editVertex(square, 0, { kind: 'fillet', value: 3 }).feature).length > 9)
  assert.throws(() => editVertex(square, 0, { kind: 'point', point: [0, 11] }), /crossed/)
  assert.throws(() => editVertex(square, 0, { kind: 'chamfer', value: 24 }), /smaller/)
})
test('equal side constraint survives project reload, selection and depth changes', () => {
  const f = { ...base, equalSides: true, w: 20, d: 20 }
  const fs = modify([f], f.id, { d: 40 })
  const [reopened] = readDrawing({ name: 'check', features: fs }).features
  assert.deepEqual([reopened.w, reopened.d, reopened.equalSides], [40, 40, true])
  assert.equal(modify([reopened], f.id, { w: 16 })[0].d, 16)
  assert.equal(modify([reopened], f.id, { w: 16, equalSides: false })[0].d, 40)
})
