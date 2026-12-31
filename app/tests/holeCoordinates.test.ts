import assert from 'node:assert/strict'
import { test } from 'node:test'
import { base, sample, type Feature, readDrawing } from '../src/model.ts'
import {
  startHoles,
  placeCenter,
  editHoleCoordinate,
  holeCoordinates,
  mirroredCenters,
  mirrorHolePlacement,
  holePlan,
  checkHoles,
  circleMode,
} from '../src/holes.ts'
import { initKernel } from '../src/kernel.ts'
import { exportSTEP } from '../src/step.ts'
import { importSTEP, measureVolume } from 'replicad'
await initKernel()
const plate: Feature = {
  ...base,
  id: 'plate',
  body: 'plate',
  name: 'Plate',
  w: 72,
  d: 60,
  h: 8,
  x: 18.572,
  y: 29.97,
  z: 9,
  size: 0,
  radius: 0,
}
const doc = { ...sample(), features: [plate], selected: 'plate' }
const draft = startHoles(doc, plate)
const first = { ...placeCenter(draft, draft.face.center), fromCenter: true }
const shifted = editHoleCoordinate(editHoleCoordinate(first, 0, 24), 1, -21)
test('Face-relative hole offsets do not move when changing coordinates', () => {
  assert.deepEqual(holeCoordinates(first), [0, 0])
  assert.deepEqual(holeCoordinates(shifted), [24, -21])
  assert.deepEqual(holeCoordinates({ ...shifted, fromCenter: false }), [42.572, 8.97])
  assert.deepEqual(holeCoordinates(editHoleCoordinate(shifted, 1, 0)), [24, 0])
  assert.deepEqual(shifted.centers, [[42.572, 8.97]])
})
test('Mirroring at the plate center avoids coincident and duplicate holes', () => {
  assert.equal(mirroredCenters(first).length, 0)
  assert.deepEqual(mirroredCenters(editHoleCoordinate(first, 1, -21)), [[18.572, 50.97]])
  assert.equal(mirroredCenters(circleMode(shifted, true)).length, 0)
  const mirrored = mirrorHolePlacement(shifted)
  assert.equal(new Set(mirrored.ids).size, 4)
  assert.equal(mirrored.ids[0], first.ids[0])
  assert.deepEqual(mirrored.centers, [
    [42.572, 8.97],
    [-5.428, 8.97],
    [42.572, 50.97],
    [-5.428, 50.97],
  ])
  assert.deepEqual(mirrorHolePlacement(mirrored), mirrored)
})
test('Four independent counterbores on an offset plate survive a project and exact STEP round trip', async () => {
  const d = mirrorHolePlacement({
    ...shifted,
    diameter: 5.5,
    drill: { ...shifted.drill, style: 'bore', head: 9.5, depth: 3.5 },
  })
  const plan = holePlan(doc, d)
  checkHoles(doc, plan)
  const restored = readDrawing(JSON.parse(JSON.stringify({ ...doc, features: plan.features })))
  assert.deepEqual(
    restored.features.slice(1).map((f) => [f.x, f.y]),
    d.centers,
  )
  const active = { ...startHoles(restored, restored.features[2]), fromCenter: true }
  assert.deepEqual(holeCoordinates(active), [-24, -21])
  assert.equal(mirroredCenters(active).length, 0)
  const shape = await importSTEP(await exportSTEP(restored.features))
  try {
    const volume = 72 * 60 * 8 - Math.PI * (5.5 ** 2 * 4.5 + 9.5 ** 2 * 3.5)
    assert.ok(Math.abs(measureVolume(shape as any) - volume) < 1e-4)
  } finally {
    shape.delete()
  }
})
