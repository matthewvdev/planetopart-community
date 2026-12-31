import { before, test } from 'node:test'
import assert from 'node:assert/strict'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { base, sample, expand, type Feature } from '../src/model.ts'
import { packSolids, unpackSolids } from '../src/solidExchange.ts'
import { printMesh } from '../src/printMesh.ts'
import { exportSTEP, printSolids } from '../src/step.ts'
import { openFile } from '../src/files.ts'
import { printJob } from '../src/printJob.ts'
import { signedVolume } from '../src/measurements.ts'
import { unzipSync, strFromU8 } from 'fflate'
const rod: Feature = { ...base, shape: 'circle', w: 18, d: 18, h: 35, size: 0, radius: 0 }
const cap: Feature = { ...rod, id: 'cap', body: 'cap', x: 50, w: 20, d: 20, h: 3 }
const bore: Feature = { ...rod, id: 'bore', w: 6, d: 6, z: -1, h: 37, op: 'cut' }
const parts = [rod, bore, cap]
const fittedVolume = (9 ** 2 - 3 ** 2) * Math.PI * 35
before(async () => {
  await initKernel()
})
test('Source-based print tessellation increases cylinder fidelity for a cut rod and leaves the design unchanged', async () => {
  const before = structuredClone(parts)
  const errors: number[] = []
  const counts: number[] = []
  for (const tolerance of [0.04, 0.01, 0.005, 0.001]) {
    const [mesh, extra] = await printSolids(parts, [], tolerance)
    assert.equal(mesh.id, rod.id)
    assert.equal(extra.id, cap.id)
    assert.doesNotThrow(() => printMesh(mesh.positions))
    counts.push(mesh.positions.length / 9)
    errors.push(Math.abs(signedVolume(mesh.positions) / fittedVolume - 1))
  }
  assert.ok(
    counts.every((x, i) => !i || x > counts[i - 1]),
    counts.join(),
  )
  assert.ok(
    errors.every((x, i) => !i || x < errors[i - 1]),
    errors.join(),
  )
  assert.ok(errors.at(-1)! < 0.0001)
  assert.deepEqual(before, parts)
})
test('Assembly worker packets transfer each STEP only once without any preview arrays', async () => {
  const shape = await openFile(new File([await exportSTEP(parts)], 'test.step'))
  const packet = packSolids(shape.features)
  assert.equal(packet.sources.length, 1)
  assert.deepEqual(
    packet.items.map((f) => f.mesh?.positions.length),
    [0, 0],
  )
  assert.ok(shape.features[0].mesh?.positions.length)
  const restored = unpackSolids(structuredClone(packet))
  const [mesh] = await printSolids(restored, [], 0.005)
  assert.ok(Math.abs(signedVolume(mesh.positions) / fittedVolume - 1) < 0.0003)
})
test('Validated print job writes identical scoped triangles to 3MF and STL and reports progress', async () => {
  const job = { type: 'print' as const, features: parts, combines: [] }
  const log: string[] = []
  const mf = await printJob(
    { ...job, quality: { format: '3mf', name: 'Source & test', tolerance: 0.01 } },
    (text) => log.push(text),
  )
  const stl = await printJob({ ...job, quality: { format: 'stl', name: 'Test', tolerance: 0.01 } }, (text) =>
    log.push(text),
  )
  const xml = strFromU8(unzipSync(new Uint8Array(await mf.arrayBuffer()))['3D/3dmodel.model'])
  assert.match(xml, /Source &amp; test/)
  const n = new DataView(await stl.arrayBuffer()).getUint32(80, true)
  assert.equal((xml.match(/<triangle /g) || []).length, n)
  assert.equal(stl.size, 84 + n * 50)
  assert.ok(log.some((t) => t.includes('triangles')))
  assert.ok(log.some((t) => t.includes('0.01 mm')))
})
test('Active material and ordered booleans survive precision export. Mesh-only inputs stay on quick output.', async () => {
  const other = { ...rod, id: 'neg', body: 'neg', x: 0, w: 6, d: 6, z: -1, h: 37 }
  const steps = [{ id: 'diff', a: rod.id, b: other.id, op: 'cut' as const, hidden: false }]
  const [mesh] = await printSolids([rod, other], steps, 0.005)
  assert.ok(Math.abs(signedVolume(mesh.positions) / fittedVolume - 1) < 0.0003)
  const demo = sample()
  const display = buildSolids(expand(demo.features))
  assert.ok(display[0].positions.length > 0)
  const [rebuild] = await printSolids(demo.features, [], 0.01)
  assert.ok(printMesh(rebuild.positions).triangles.length)
  for (const tol of [-1, 0, 0.0009, NaN, 0.1001]) await assert.rejects(printSolids([rod], [], tol), /tolerance/)
  const fake = {
    ...rod,
    mesh: {
      positions: [0, 0, 0],
      center: [0, 0, 0] as [number, number, number],
      size: [1, 1, 1] as [number, number, number],
    },
  }
  await assert.rejects(printSolids([fake]), /triangle mesh/)
})
