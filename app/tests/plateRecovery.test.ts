import assert from 'node:assert/strict'
import test from 'node:test'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { exportSTL } from '../src/printFile.ts'
import { openFile } from '../src/files.ts'
import { base, expand, readDrawing, type Feature } from '../src/model.ts'
import { holeLayout, spaceHoles } from '../src/holeSpacing.ts'
import { isSTLPlateCandidate, recoverPlate } from '../src/plateRecovery.ts'
import { boundingBox } from '../src/measurements.ts'
import { exportSTEP } from '../src/step.ts'
import { importSTEP, measureVolume } from 'replicad'
await initKernel()

const plate: Feature = { ...base, w: 80, d: 40, h: 4, radius: 0, size: 0 }
const round: Feature = { ...plate, id: 'bore', shape: 'circle', op: 'cut', x: -25, w: 6, d: 6, h: 6, z: -1 }
const pair: Feature = { ...round, id: 'other', x: 25 }
const slot: Feature = { ...round, id: 'slot', x: 0, shape: 'rect', w: 12, d: 5 }
const source = async (...features: Feature[]) => {
  const stl = exportSTL(buildSolids(expand(features.length ? features : [plate, round, pair])))
  return openFile(new File([stl], 'Test plate.stl'))
}
test('Real STL to driving sketch, changed spacing and STEP keeps both holes and a non-circular opening', async () => {
  const d = await source(plate, round, pair, slot)
  const before = structuredClone(d)
  const { copy, holes, thickness } = recoverPlate(d)
  assert.deepEqual(d, before)
  assert.notEqual(copy.id, d.id)
  assert.equal(holes.length, 2)
  assert.equal(thickness, 4)
  assert.equal(copy.features.length, 4)
  assert.ok(copy.features.slice(1).every((f) => f.through))
  assert.ok(copy.features.every((f) => !f.mesh))
  const active = readDrawing(JSON.parse(JSON.stringify(copy)))
  const layout = holeLayout(active)!
  assert.ok(layout && layout.source && layout.obstacles.length === 1)
  assert.throws(
    () => spaceHoles(active, layout, { first: 0, second: 1, anchor: 'middle', span: 16 }),
    /opening|cut|overlap/i,
  )
  const edited = spaceHoles(active, layout, { first: 0, second: 1, anchor: 'middle', span: 55, diameter: 6.35 })
  const updated = readDrawing({ ...active, ...edited })
  assert.deepEqual(
    holeLayout(updated)!.holes.map((h) => Math.round(Math.abs(h.at[0]) * 10)),
    [275, 275],
  )
  assert.ok(!updated.features[0].pathLink!.stale)
  const exact = await importSTEP(await exportSTEP(updated.features))
  try {
    assert.ok(Math.abs(measureVolume(exact) - 4 * (80 * 40 - 12 * 5 - 2 * Math.PI * 3.175 ** 2)) < 0.005)
  } finally {
    exact.delete()
  }
})
test('A single round opening is editable and other independent bodies stay in the original', async () => {
  const d = await source(plate, round)
  const other = { ...plate, id: 'aux', body: 'aux', x: 150 }
  d.features.push(other)
  const { copy, holes } = recoverPlate(d)
  assert.equal(d.features.length, 2)
  assert.equal(copy.features.length, 2)
  assert.equal(holes.length, 1)
  assert.equal(holes[0].w, 6)
  assert.ok(!holeLayout(copy))
  assert.ok(!copy.features.some((f) => f.id === other.id))
})
test('New location, rotation, workplane and inverted mesh winding retain the physical bounds', async () => {
  const d = await source()
  const f = d.features[0]
  const p = f.mesh!.positions
  for (let i = 0; i < p.length; i += 9)
    for (let j = 0; j < 3; j++) [p[i + j], p[i + 3 + j]] = [p[i + 3 + j], p[i + j]]
  const turned = { ...d, features: [{ ...f, x: 104, y: 32, z: 8, rotation: 18, plane: 'xz' as const }] }
  const { copy } = recoverPlate(turned)
  const bounds = (fs: Feature[]) => boundingBox(buildSolids(expand(fs))[0].positions)
  const a = bounds(turned.features),
    b = bounds(copy.features)
  for (const i of [0, 1, 2]) {
    assert.ok(Math.abs(a.center[i] - b.center[i]) < 0.003)
    assert.ok(Math.abs(a.size[i] - b.size[i]) < 0.003)
  }
})
test('Refuse open shells, chamfers, blind holes, counterbores, tapers, extra solids and plain blocks', async () => {
  const second = { ...plate, id: 'loose', body: 'loose', x: 210 }
  for (const fs of [
    [plate],
    [plate, round, pair, second],
    [{ ...plate, size: 1 }, round, pair],
    [plate, { ...round, h: 2, z: 3 }, pair],
    [plate, round, pair, { ...round, id: 'recess', w: 11, d: 11, h: 2, z: 3 }],
  ]) {
    const d = await source(...fs)
    const before = structuredClone(d)
    assert.throws(() => recoverPlate(d), /flat plate|round through/i)
    assert.deepEqual(d, before)
  }
  const open = await source()
  open.features[0].mesh!.positions.splice(0, 9)
  assert.throws(() => recoverPlate(open), /open or overlapping/)
  const tilted = await source()
  const p = tilted.features[0].mesh!.positions
  for (let i = 0; i < p.length; i += 3) if (p[i + 2] > 2) p[i] += 0.3
  assert.throws(() => recoverPlate(tilted), /flat plate/)
})
test('A modified mesh, attached cut, combine, hidden item or native STEP must stay intact', async () => {
  const d = await source(),
    f = d.features[0]
  for (const changed of [
    { ...d, features: [{ ...f, hidden: true }] },
    { ...d, features: [{ ...f, sourceSTEP: 'original' }] },
    { ...d, features: [{ ...f, pattern: { dx: 10, dy: 20 } }] },
    { ...d, features: [f, { ...round, body: f.id }] },
    { ...d, combines: [{ id: 'join', a: f.id, b: 'other', op: 'join' as const, hidden: false }] },
  ]) {
    assert.equal(isSTLPlateCandidate(changed), false)
    assert.throws(() => recoverPlate(changed), /unmodified STL/)
  }
})
