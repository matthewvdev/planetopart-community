import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newSketch, add, areas, curves } from '../src/sketch.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { expand, sample, base, readDrawing } from '../src/model.ts'
import { boundsOf } from '../src/sketchTools.ts'
import { traceBody, type Trace } from '../src/projection.ts'
import { readFileSync } from 'node:fs'
await initKernel()
const trace: Trace = { id: base.id, plane: 'xy', level: 11, arcs: true, slice: false }
test('bearing mount silhouette finds the four mounting holes, planar cut finds the larger counterbores', () => {
  for (const slice of [true, false]) {
    const c = traceBody(sample(), { ...trace, slice })
    assert.equal(c.filter((a) => a.kind === 'circle' && a.r === (slice ? 8 : 4.5)).length, 4)
    assert.equal(c.filter((a) => a.kind === 'arc').length, 4)
    const s = add(newSketch(), c, { rules: false })
    assert.equal(curves(s).length, 13)
    assert.equal(areas(s).length, 6)
  }
  const facets = traceBody(sample(), { ...trace, arcs: false })
  assert.ok(facets.length > 100 && facets.every((c) => c.kind === 'line'))
})
test('offset section and orthogonal projection respect the xz and yz work frames', () => {
  const doc = {
    ...sample(),
    features: [{ ...base, radius: 0, size: 0, w: 30, d: 25, h: 12, x: 42, y: -30, z: 22 }],
  }
  for (const plane of ['xz', 'yz'] as const)
    for (const slice of [false, true]) {
      const cs = traceBody(doc, { ...trace, slice, plane, level: plane === 'xz' ? 30 : 42 })
      assert.equal(cs.length, 4)
      const box = boundsOf(cs)
      assert.equal(box[1], 22)
      assert.equal(box[3], 34)
      assert.equal(box[0], plane === 'xz' ? 27 : -42.5)
    }
  assert.throws(() => traceBody(doc, { ...trace, slice: true }), /misses/)
  assert.throws(() => traceBody(doc, trace, 3), /room/)
})
test('projection is computed after a union and subsequent drill, without consuming the solid', () => {
  const d = readDrawing(JSON.parse(readFileSync('examples/files/02-Angle-bracket.planetopart', 'utf8')))
  const before = buildSolids(expand(d.features), d.combines)[0]
  const projected = traceBody(d, { ...trace, id: before.id, plane: 'xz' })
  assert.ok(projected.some((c) => c.kind === 'circle'))
  const after = buildSolids(expand(d.features), d.combines)[0]
  assert.equal(before, after)
})
