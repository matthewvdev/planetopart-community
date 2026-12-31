import assert from 'node:assert/strict'
import { test } from 'node:test'
import { edgeToEdgeDistance, pointToTrianglesDistance, type Vec3 } from '../src/measurements.ts'

test('a repeated corner leaves a measurable edge in every vertex order', () => {
  const a = [0, 0, 0], b = [8, 0, 0]
  const back = [0, 0, -6, 8, 0, -6, 0, 8, -6]
  for (const ends of [[a, a, b], [a, b, a], [b, a, a]]) {
    const mesh = Float32Array.from([...back, ...ends.flat()])
    const hit = pointToTrianglesDistance([3, 4, 0], mesh, ['back', 'seam'])
    assert.ok(hit)
    assert.equal(hit.owner, 'seam')
    assert.equal(hit.distance, 4)
    assert.deepEqual(hit.closest, [3, 0, 0])
    assert.deepEqual(hit.normal, [0, 0, 0])
  }
})

test('a thin triangle keeps its interior in either winding', () => {
  const width = 2 ** -15
  const b = [8192, 0, 0], c = [8192, width, 0]
  for (const ends of [[b, c], [c, b]]) {
    const mesh = Float32Array.from([0, 0, 0, ...ends.flat()])
    const hit = pointToTrianglesDistance([6144, width / 2, 0], mesh)
    assert.ok(hit)
    assert.equal(hit.distance, 0)
    assert.deepEqual(hit.closest, [6144, width / 2, 0])
  }
})

test('a closer sloping face wins between two horizontal faces', () => {
  const sheet = (z: number) => [0, 0, z, 10, 0, z, 0, 10, z]
  const mesh = [...sheet(-0.5), 0, 0, 0, 0, 0, 10, 8, -6, 0, ...sheet(10)]
  // The middle plane has normal (3, 4, 0). The other gaps are 3 and 7.5 mm.
  const hit = pointToTrianglesDistance([3.5, 0.5, 2.5], mesh)
  assert.ok(hit)
  assert.equal(hit.triangleIndex, 1)
  assert.equal(hit.distance, 2.5)
  assert.deepEqual(hit.delta, [-1.5, -2, 0])
})

test('nearly parallel segments still meet at their midpoints', () => {
  const offset = 2 ** -16
  const hit = edgeToEdgeDistance([0, 0, 0], [8192, 0, 0], [0, -offset, 0], [8192, offset, 0])
  assert.equal(hit.distance, 0)
  assert.deepEqual([hit.s, hit.t], [0.5, 0.5])
  assert.deepEqual(hit.closestA, [4096, 0, 0])
  assert.deepEqual(hit.closestB, hit.closestA)
})

test('skew segments retain their own parameters when the order is swapped', () => {
  const a: [Vec3, Vec3] = [[0, 0, 0], [12, 16, 0]]
  const b: [Vec3, Vec3] = [[-1, 7, -6], [-1, 7, 2]]
  const ab = edgeToEdgeDistance(...a, ...b)
  const ba = edgeToEdgeDistance(...b, ...a)
  assert.deepEqual([ab.distance, ab.s, ab.t], [5, 0.25, 0.75])
  assert.deepEqual([ba.distance, ba.s, ba.t], [5, 0.75, 0.25])
  assert.deepEqual(ab.delta, [-4, 3, 0])
  assert.deepEqual(ba.delta, [4, -3, 0])
})
