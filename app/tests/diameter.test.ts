import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { base, expand, readDrawing, sample, type Drawing, type Feature, type Plane } from '../src/model.ts'
import { faceSelection } from '../src/selection.ts'
import { pointToTrianglesDistance, type Vec3 } from '../src/measurements.ts'
import { diameterGrip, resizeDiameter } from '../src/diameter.ts'
import { startHoles, placeCenter, holePlan } from '../src/holes.ts'
import { exportSTEP } from '../src/step.ts'
import { importSTEP, measureVolume } from 'replicad'
import { toWorld } from '../src/planes.ts'
await initKernel()
const shape: Feature = { ...base, shape: 'circle', w: 40, d: 40, h: 24, radius: 0, size: 0 }
const make = (...features: Feature[]): Drawing => ({ ...sample(), features, selected: features[0].id })
function at(doc: Drawing, at: Vec3) {
  const [mesh] = buildSolids(expand(doc.features), doc.combines)
  const hit = pointToTrianglesDistance(at, mesh.positions, mesh.owners)!
  assert.ok(hit && hit.distance < 0.1, 'Surface near ' + at)
  const face = faceSelection(mesh, hit.triangleIndex, hit.normal, hit.closest)!
  const f = doc.features.find((f) => f.id === hit.owner!.split('~')[0])!
  return diameterGrip(f, face)
}
async function exact(doc: Drawing) {
  const shape = await importSTEP(await exportSTEP(doc.features, doc.combines))
  try {
    return measureVolume(shape)
  } finally {
    shape.delete()
  }
}
const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 0.005, actual + ' vs ' + expected)
for (const plane of ['xy', 'xz', 'yz', '@35,50'] as Plane[]) {
  test(
    'radial grip on ' + plane + ' updates diameter, patch and true volume without changing height',
    async () => {
      const doc = make({ ...shape, plane })
      const grip = at(doc, toWorld(plane, [20, 0, 10]))!
      assert.equal(grip.size, 40)
      const next = resizeDiameter(doc, grip, 31.45)
      assert.ok(next.face.area > 2000)
      const result = readDrawing({ ...doc, features: next.features })
      assert.equal(result.features[0].d, 31.45)
      assert.equal(result.features[0].h, 24)
      close(await exact(result), Math.PI * (31.45 / 2) ** 2 * 24)
      assert.equal(doc.features[0].w, 40)
    },
  )
}
test('bearing mount identifies the collar, central bore and patterned seats without selecting the face finish', () => {
  const doc = sample()
  const grip = at(doc, [28, 0, 23])!
  assert.equal(grip.size, 56)
  assert.equal(at(doc, [27, 0, 32]), undefined)
  assert.equal(at(doc, [21, 0, 33]), undefined)
  assert.equal(at(doc, [15.5, 0, 16])?.size, 31)
  const seats = at(doc, [52, 26, 12])!
  assert.equal(seats.count, 4)
  assert.equal(seats.size, 16)
  assert.equal(resizeDiameter(doc, seats, 17).features.at(-1)?.w, 17)
  assert.throws(() => resizeDiameter(doc, at(doc, [15.5, 0, 16])!, 250))
})
test('shell inner cylinder sets thickness without altering the outer radius or flattening a wall', () => {
  const doc = make({ ...shape, shell: { wall: 4, open: 'top' } })
  const inner = at(doc, [16, 0, 18])!
  assert.equal(inner.mode, 'wall')
  const edited = resizeDiameter(doc, inner, 35)
  assert.equal(edited.features[0].shell?.wall, 2.5)
  assert.equal(edited.features[0].w, 40)
  assert.throws(() => resizeDiameter(doc, inner, 41))
  assert.throws(() => resizeDiameter(doc, at(doc, [20, 0, 18])!, 5))
})
test('a counterbore has two independent diameters with valid depth and clearance', async () => {
  const block: Feature = { ...base, w: 55, d: 50, h: 20, size: 0, radius: 0 }
  const parent = make(block)
  const draft = placeCenter(startHoles(parent, block), [0, 0])
  const holes = holePlan(parent, { ...draft, drill: { ...draft.drill, style: 'bore' } })
  const doc = make(...holes.features)
  const shaft = at(doc, [3, 0, 9])!,
    head = at(doc, [6, 0, 19])!
  assert.equal(shaft.mode, 'shaft')
  assert.equal(head.mode, 'head')
  assert.throws(() => resizeDiameter(doc, head, 4), /wider/)
  assert.throws(() => resizeDiameter(doc, shaft, 13), /wider/)
  const revised = make(...resizeDiameter(doc, head, 14).features)
  assert.equal(revised.features[1].w, 6)
  assert.equal(revised.features[1].drill?.head, 14)
  const result = make(...resizeDiameter(revised, at(revised, [3, 0, 9])!, 8).features)
  assert.equal(result.features[1].drill?.head, 14)
  close(await exact(result), 55 * 50 * 20 - 17 * Math.PI * 16 - 3 * Math.PI * 49)
})
