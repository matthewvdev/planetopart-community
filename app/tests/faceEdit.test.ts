import assert from 'node:assert/strict'
import { test } from 'node:test'
import { measureVolume, importSTEP } from 'replicad'
import { base, sample, readDrawing, type Drawing, type Feature } from '../src/model.ts'
import { edgeModel, exportSTEP, sourceBlob } from '../src/step.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { commitEdges, encodeBytes, place } from '../src/edgeFinish.ts'
import { type FaceOperation } from '../src/faceOperation.ts'

await initKernel()
const block: Feature = { ...base, w: 70, d: 40, h: 20, radius: 0, size: 0 }
const doc = (...features: Feature[]): Drawing => ({ ...sample(), features, selected: block.id })
const top: FaceOperation = { kind: 'press', size: 5, point: [12, 4, 20], normal: [0, 0, 1] }
const close = (v: number, want: number, t = 0.001) => assert.ok(Math.abs(v - want) < t, v + ' vs ' + want)
const exact = async (d: Drawing) => {
  const solid = await importSTEP(await exportSTEP(d.features, d.combines))
  try {
    return measureVolume(solid)
  } finally {
    solid.delete()
  }
}
async function run(d: Drawing, spec: FaceOperation, existing?: Feature) {
  const file = existing ? sourceBlob(existing) : await exportSTEP(d.features, d.combines)
  const source = 'data:application/step;base64,' + encodeBytes(new Uint8Array(await file.arrayBuffer()))
  const model = await edgeModel(file, true)
  try {
    const item = place(model.finish(spec), base.color)
    const change = commitEdges(
      d,
      { sources: new Set(d.features.map((f) => f.id)), data: source, existing },
      spec,
      item,
    )
    return readDrawing({ ...d, ...change })
  } finally {
    model.dispose()
  }
}
test('press and pull opposite faces, save exact geometry and re-edit after a rigid motion', async () => {
  const start = doc(block)
  const first = await run(start, top)
  assert.equal(first.features.length, 2)
  assert.equal(first.features[0].hidden, true)
  assert.equal(first.features[1].h, 25)
  close(await exact(first), 70 * 40 * 25)
  const moved = { ...first.features[1], x: 14, y: -20, rotation: 43, z: 19 }
  const next = await run({ ...first, features: [first.features[0], moved] }, { ...top, size: -3 }, moved)
  const f = next.features[1]
  assert.equal(next.features.length, 2)
  assert.equal(f.id, moved.id)
  assert.deepEqual([f.x, f.y, f.z, f.rotation], [14, -20, 19, 43])
  close(f.h, 17)
  close(await exact(next), 70 * 40 * 17)
  const lower = await run(start, { ...top, normal: [0, 0, -1], point: [1, 2, 0], size: 7 })
  close(lower.features[1].z, -7)
  close(await exact(lower), 70 * 40 * 27)
})
test('pulling a planar profile with an opening extends the bore and preserves its analytic cylinder', async () => {
  const c: Feature = { ...block, id: 'bore', shape: 'circle', op: 'cut', w: 18, d: 18, z: -2, h: 26 }
  const result = await run(doc(block, c), top)
  close(await exact(result), (70 * 40 - 81 * Math.PI) * 25, 0.005)
  assert.ok((await (await exportSTEP(result.features)).text()).includes('CYLINDRICAL_SURFACE'))
})
test('picked openings on top and side produce different shell floors with exact volume', async () => {
  const open = await run(doc(block), { ...top, kind: 'shell', size: 2 })
  const end = await run(doc(block), { kind: 'shell', normal: [1, 0, 0], point: [35, 4, 10], size: 2 })
  close(await exact(open), 70 * 40 * 20 - 66 * 36 * 18)
  close(await exact(end), 70 * 40 * 20 - 68 * 36 * 16)
})
test('disconnected pads on one plane are identified by point, and only the chosen pad changes', async () => {
  const post: Feature = { ...block, op: 'join', x: -20, id: 'left', w: 14, d: 12, z: 20, h: 10 }
  const sibling: Feature = { ...post, id: 'right', x: 20, w: 19 }
  const start = doc(block, post, sibling)
  const result = await run(start, { ...top, point: [-18, 2, 30] })
  close(await exact(result), 70 * 40 * 20 + 14 * 12 * 15 + 19 * 12 * 10)
  close(buildSolids(result.features)[0].volume, await exact(result))
  await assert.rejects(() => run(start, { ...top, point: [0, 2, 30] }))
})
test('a slanted planar face on a rotated STEP solid can be pulled in its own direction', async () => {
  const angle = 0.61,
    n: [number, number, number] = [Math.cos(angle), Math.sin(angle), 0]
  const start = doc({ ...block, rotation: (angle * 180) / Math.PI })
  const result = await run(start, { ...top, point: [n[0] * 35, n[1] * 35, 13], normal: n })
  close(await exact(result), 75 * 40 * 20, 0.005)
})
test('a cut through a whole part, inverted normals and malformed replay data are rejected', async () => {
  const d = doc(block)
  await assert.rejects(() => run(d, { ...top, size: -25 }), /closed/)
  await assert.rejects(() => run(d, { ...top, normal: [0, 0, -1] }), /flat face/)
  const ok = await run(d, top)
  for (const extra of [
    { kind: 'scale' },
    { normal: [1, 0] },
    { normal: [0, 2, 0] },
    { point: [0, 1, null] },
    { size: 0 },
    { kind: 'shell', size: -1 },
  ]) {
    assert.throws(() =>
      readDrawing({ ...ok, features: [{ ...ok.features[1], faceOperation: { ...top, ...extra } }] }),
    )
  }
  close(await exact(ok), 70 * 40 * 25)
})
