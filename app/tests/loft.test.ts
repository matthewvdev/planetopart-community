import test from 'node:test'
import assert from 'node:assert/strict'
import { base, modify, readDrawing, validLoft, type Feature } from '../src/model.ts'
import { loftFeature, startLoft, loftScene, insertSection, setSection, useSection } from '../src/loft.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { boundingBox } from '../src/measurements.ts'
import { exportSTEP, importSTEP } from '../src/step.ts'
import { measureVolume, importSTEP as readShape } from 'replicad'
await initKernel()
const square: Feature = { ...base, w: 40, d: 40, h: 0, z: 0, size: 0, radius: 0 }
test('taper on all planes has exact frustum volume, stable booleans and STEP round trip', async () => {
  for (const plane of ['xy', 'xz', 'yz'] as const) {
    const draft = startLoft({ ...square, plane })
    const part = await loftFeature(draft)
    const [preview] = buildSolids([part])
    assert.ok(Math.abs(preview.volume - 31360) < 0.02)
    const dims = { xy: [40, 40, 30], xz: [40, 30, 40], yz: [30, 40, 40] }
    assert.deepEqual(boundingBox(preview.positions).size, dims[plane])
    const other = { ...square, plane, id: 'cut', body: 'cut', w: 10, d: 10, h: 35, z: -1 }
    const combines = [{ id: 'b', a: part.id, b: other.id, op: 'cut' as const, hidden: false }]
    const [bored] = buildSolids([part, other], combines)
    assert.ok(Math.abs(bored.volume - 28360) < 0.02)
    const exact = await readShape(await exportSTEP([part, other], combines))
    try {
      assert.ok(Math.abs(measureVolume(exact) - 28360) < 0.001)
    } finally {
      exact.delete()
    }
  }
})
test('circle to circle loft is smooth and its taper is editable after moving and saving', async () => {
  const circle = { ...square, shape: 'circle' as const }
  const f = await loftFeature(startLoft(circle))
  const moved = modify([f], f.id, { x: 24, y: 11, z: 9, rotation: 90 })
  const [saved] = readDrawing(JSON.parse(JSON.stringify({ name: 'Round', features: moved }))).features
  const draft = setSection(startLoft(saved), 1, { w: 16, x: 5 })
  const changed = await loftFeature(draft)
  const again = startLoft(changed)
  assert.ok(Math.abs(again.origin[0] - 24) < 0.001 && Math.abs(again.origin[1] - 11) < 0.001)
  assert.equal(changed.id, saved.id)
  const [mesh] = buildSolids([changed])
  const volume = Math.PI * 10 * (20 * 20 + 20 * 8 + 8 * 8)
  assert.ok(Math.abs(mesh.volume / volume - 1) < 0.002)
  const file = await exportSTEP([changed])
  const closed = await importSTEP(file)
  const size = boundingBox(closed.positions)
  assert.ok(Math.abs(size.center[0] - 24) < 0.03 && Math.abs(size.center[1] - 11) < 0.03)
  const exact = await readShape(file)
  try {
    assert.ok(Math.abs(measureVolume(exact) / volume - 1) < 0.0001)
  } finally {
    exact.delete()
  }
})
test('copy an existing parallel profile into a three-section loft and roundtrip construction data', async () => {
  const second = { ...square, id: 'round', body: 'round', shape: 'circle' as const, w: 24, d: 24, z: 48, x: 4 }
  const d = insertSection(useSection(startLoft(square), 1, second), 1)
  assert.equal(d.spec.sections[2].z, 48)
  assert.equal(d.spec.sections[1].z, 24)
  d.spec.ruled = false
  const f = await loftFeature(d)
  const fs = loftScene([square, second], d, f)
  assert.deepEqual(
    fs.map((a) => a.hidden),
    [true, true, false],
  )
  assert.equal(square.hidden, false)
  assert.ok(buildSolids(fs)[0].volume > 0)
  assert.deepEqual(readDrawing({ name: 'Vessel', features: fs }).features[2].loft, d.spec)
  const exact = await readShape(await exportSTEP(fs))
  try {
    assert.ok(Math.abs(buildSolids(fs)[0].volume / measureVolume(exact) - 1) < 0.005)
  } finally {
    exact.delete()
  }
})
test('bad loft metadata never reaches the geometry engine', async () => {
  const d = startLoft(square)
  assert.equal(validLoft(d.spec), true)
  for (const change of [
    { z: 0 },
    { w: 0 },
    { radius: 99 },
    { x: Infinity },
    { shape: 'polygon' as const, points: [] },
  ]) {
    const spec = setSection(d, 1, change).spec
    if ('radius' in change) assert.ok(spec.sections[1].radius <= spec.sections[1].d / 2)
    else assert.equal(validLoft(spec), false)
  }
  assert.throws(() => readDrawing({ name: 'bad', features: [{ ...square, loft: d.spec }] }), /valid/)
})
