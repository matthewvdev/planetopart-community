import test from 'node:test'
import assert from 'node:assert/strict'
import { unzipSync, strFromU8 } from 'fflate'
import { sample, base, type Feature } from '../src/model.ts'
import { export3MF } from '../src/print.ts'
import { initKernel, buildSolids, exportSTL } from '../src/kernel.ts'
import { printMesh } from '../src/printMesh.ts'
import { exportSTEP, importSTEP, sourceBlob } from '../src/step.ts'
import { openFile } from '../src/files.ts'
import { cutGroups } from '../src/cutGroups.ts'
import { importSTEP as read, measureVolume } from 'replicad'
await initKernel()
const box: Feature = { ...base, w: 10, d: 10, h: 10, size: 0, radius: 0 }
const [m] = buildSolids([box])
test('print formats discard Float32-collapsed slivers identically without changing the displayed part', async () => {
  const bad = { ...m, positions: Float32Array.from([...m.positions, 5, 5, 10, 5 + 1e-11, 5, 10, -5, -5, 0]) }
  const saved = await exportSTL([bad]).arrayBuffer()
  assert.equal(new DataView(saved).getUint32(80, true), 12)
  assert.equal(saved.byteLength, 84 + 12 * 50)
  const pkg = unzipSync(new Uint8Array(await export3MF(sample(), [bad]).arrayBuffer()))
  const xml = strFromU8(pkg['3D/3dmodel.model'])
  assert.equal(xml.match(/<triangle /g)?.length, 12)
  assert.equal(xml.match(/<vertex /g)?.length, 8)
  assert.equal(bad.positions.length, 13 * 9)
})
test('open, non-finite, flipped, doubled and point-only joins within one object are rejected', () => {
  const reversed = m.positions.slice()
  reversed.set(m.positions.slice(3, 6))
  reversed.set(m.positions.slice(0, 3), 3)
  const invalid = m.positions.slice()
  invalid[4] = NaN
  const touch = m.positions.map((v) => v + 10)
  for (const p of [
    m.positions.slice(9),
    invalid,
    reversed,
    Float32Array.from([...m.positions, ...m.positions]),
    Float32Array.from([...m.positions, ...touch]),
  ]) {
    assert.throws(() => printMesh(p))
    assert.throws(() => exportSTL([{ ...m, positions: p }]))
    assert.throws(() => export3MF(sample(), [{ ...m, positions: p }]))
  }
  assert.doesNotThrow(() => exportSTL([m, { ...m, positions: touch }]))
})
const circle: Feature = { ...box, w: 20, d: 20, shape: 'circle' }
test('STEP import can adapt the mesh to its budget while retaining an exact source', async () => {
  const step = await exportSTEP([circle])
  const precise = await importSTEP(step)
  assert.equal(precise.resolution, undefined)
  const limit = precise.positions.length / 9 - 1
  const file = new File([step], 'test.step')
  const f = (await openFile(file, (blob) => importSTEP(blob, limit))).features[0]
  assert.ok(f.mesh!.positions.length / 9 <= limit)
  assert.equal(f.mesh!.resolution, 0.02)
  assert.equal(await sourceBlob(f).text(), await step.text())
  const analytic = await read(await exportSTEP([f]))
  try {
    assert.ok(Math.abs(measureVolume(analytic) - 1000 * Math.PI) < 1e-6)
  } finally {
    analytic.delete()
  }
  await assert.rejects(importSTEP(step, 8), /150,000/)
})
test('a run of disjoint drilling tools can be cut in one pass without grouping overlaps or reordering', async () => {
  const plate = { ...box, w: 110, d: 42 }
  const holes = Array.from({ length: 32 }, (_, i): Feature => ({
    ...circle,
    id: 'h' + i,
    op: 'cut',
    w: 5,
    d: 5,
    x: (i % 8) * 12 - 42,
    y: Math.floor(i / 8) * 10 - 15,
    z: -1,
    h: 12,
  }))
  assert.equal(cutGroups(holes).length, 1)
  const hit = { ...holes[0], x: -39 }
  const before = [...holes, hit, ...holes, box, ...holes]
  const groups = cutGroups(before)
  assert.deepEqual(groups.flat(), before)
  for (const group of groups) {
    if (group.includes(hit)) assert.equal(group.length, 1)
    if (group.includes(box)) assert.equal(group.length, 1)
  }
  const ticks: number[] = []
  const shape = await read(await exportSTEP([plate, ...holes], [], (n, _total) => ticks.push(n)))
  try {
    assert.equal(ticks.at(-1), 34)
    assert.ok(Math.abs(measureVolume(shape) - (110 * 42 - 32 * Math.PI * 2.5 ** 2) * 10) < 1e-5)
  } finally {
    shape.delete()
  }
})
