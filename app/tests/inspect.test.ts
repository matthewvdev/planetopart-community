import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pickEdge, pickPatch, comparePicks, angleAt } from '../src/inspect.ts'
import { base, sample, expand } from '../src/model.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { pointToTrianglesDistance, pointToEdgesDistance, type Vec3 } from '../src/measurements.ts'
await initKernel()
const close = (a: number, b: number, tol = 0.001) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b)
const box = { ...base, w: 80, d: 60, h: 20, size: 0, radius: 0 }
const solid = buildSolids([box])[0]
const part = buildSolids(expand(sample().features))[0]
function surface(q: Vec3, m = solid) {
  return pickPatch(m, pointToTrianglesDistance(q, m.positions)!.triangleIndex)!
}
function edge(q: Vec3, m = solid) {
  return pickEdge(m, pointToEdgesDistance(q, m.edges)!.segmentIndex)!
}
test('connected face with one bore, exact parallel planes and perpendicular faces', () => {
  const top = surface([0, 0, 20])
  close(top.area, 4800)
  close(top.perimeter, 280)
  const bottom = surface([0, 0, 0])
  close(comparePicks(bottom, top)!.distance!, 20)
  const wall = surface([0, -30, 5])
  close(wall.area, 1600)
  close(comparePicks(top, wall)!.angle, 90)
  const plate = buildSolids([
    box,
    { ...box, id: 'bore', shape: 'circle', op: 'cut', w: 20, d: 20, h: 40, z: -10 },
  ])[0]
  const annulus = surface([20, 0, 20], plate)
  close(annulus.area, 4800 - 100 * Math.PI, 1.2)
  close(annulus.perimeter, 280 + 20 * Math.PI, 0.05)
})
test('isolated coplanar islands stay separate including contacts at just one vertex', () => {
  const positions = new Float32Array([
    0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0, 2, 1, 0, 1, 2, 0,
  ])
  const m = { id: 'a', positions }
  assert.deepEqual(pickPatch(m, 0)?.triangles, [0, 1])
  close(pickPatch(m, 1)!.perimeter, 4)
  close(pickPatch(m, 2)!.area, 0.5)
  assert.equal(pickPatch(m, 3), undefined)
})
test('sharp straight edge stitching, minimum gap, direction and angle', () => {
  const a = edge([0, 30, 20])
  const b = edge([0, -30, 20])
  close(a.length, 80)
  close(comparePicks(a, b)!.distance!, 60)
  close(comparePicks(a, b)!.angle, 0)
  close(comparePicks(a, edge([40, 0, 20]))!.angle, 90)
  const edges = new Float32Array([2, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 2, 0, 0, 5, 0, 0, 1, 0, 0, 1, 1, 1])
  close(pickEdge({ id: 'a', edges }, 0)!.length, 5)
  close(
    angleAt([
      [1, 0, 0],
      [0, 0, 0],
      [-1, 0, 1],
    ])!,
    135,
  )
  assert.equal(
    angleAt([
      [1, 1, 0],
      [1, 1, 0],
      [1, 2, 0],
    ]),
    undefined,
  )
})
test('fit complete circular rims and compare center distance on the bearing mount', () => {
  const bore = edge([15.5, 0, 33], part)
  close(bore.diameter!, 31)
  const left = edge([-36, 26, 15], part),
    right = edge([36, 26, 15], part)
  close(left.diameter!, 16)
  close(right.diameter!, 16)
  close(comparePicks(left, right)!.distance!, 88)
  close(comparePicks(left, edge([0, -40, 10], part))!.distance!, Math.hypot(66, 1.4))
})
