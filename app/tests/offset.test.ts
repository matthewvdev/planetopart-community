import assert from 'node:assert/strict'
import test from 'node:test'
import { base, readDrawing, type Feature } from '../src/model.ts'
import { offsetProfiles, roundAll } from '../src/offset.ts'
import { regionDraft, extrudeRegions } from '../src/regionTool.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { expand } from '../src/model.ts'
await initKernel()
const sketch: Feature = { ...base, h: 0, size: 0, radius: 0, w: 60, d: 40 }
test('offset a sketch and pull the resulting ring with a through cutter', () => {
  const { profiles, paths } = offsetProfiles(sketch, -3, false)
  assert.equal(paths.length, 2)
  assert.equal(profiles[0].w, 54)
  assert.equal(profiles[0].d, 34)
  const doc = readDrawing({ name: 'Wall', features: [sketch, ...profiles] })
  const r = regionDraft(doc)
  assert.equal(r.areas.length, 2)
  r.picked.add(r.areas.findIndex((a) => a.holes.length === 1))
  const result = extrudeRegions(doc, r)
  assert.equal(buildSolids(expand(result.features))[0].volume, (60 * 40 - 54 * 34) * 10)
})
test('round outward offset and cut into a supporting body. Reject collapsed offsets', () => {
  const {
    profiles: [p],
  } = offsetProfiles(base, 2, true, base)
  assert.deepEqual([p.z, p.support, p.body, p.radius, p.w, p.d], [15, base.id, base.body, 14, 120, 84])
  assert.throws(() => offsetProfiles(sketch, -21, false), /No outline/)
})
test('rounding every corner preserves extrusion, profile orientation and location', () => {
  const shape: Feature = {
    ...base,
    x: 12,
    y: 3,
    w: 50,
    d: 40,
    radius: 0,
    size: 0,
    rotation: 15,
    points: [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, 0.5],
      [-0.5, 0.5],
    ],
    shape: 'polygon',
  }
  const rounded = roundAll(shape, 5)
  assert.deepEqual([rounded.h, rounded.rotation, rounded.x, rounded.y], [15, 15, 12, 3])
  assert.ok(rounded.points!.length > 12)
  assert.ok(Math.abs(buildSolids([rounded])[0].volume - (2000 - (4 - Math.PI) * 25) * 15) < 10)
  assert.throws(() => roundAll(shape, 27), /radius/)
})
