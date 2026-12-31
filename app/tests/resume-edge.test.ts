import test from 'node:test'
import assert from 'node:assert/strict'
import { base, sample, readDrawing, type Drawing, type Feature } from '../src/model.ts'
import { carry, motionAround, move, type Vec3 } from '../src/planes.ts'
import { resumeTraces } from '../src/resumeEdge.ts'
import { beginEdges, edgeResult, commitEdges, replaceGeometry } from '../src/edgeFinish.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { exportSTEP, importSTEP } from '../src/step.ts'
import { boundingBox } from '../src/measurements.ts'
import { measureVolume, importSTEP as readShape } from 'replicad'

await initKernel()
const block: Feature = { ...base, h: 20, w: 80, d: 45, radius: 0, size: 0 }
const first: Drawing = { ...sample(), features: [block], selected: block.id }
const close = (a: number, b: number, t = 0.0001) => assert.ok(Math.abs(a - b) < t, `${a} expected ${b}`)
const near = (p: Vec3, q: Vec3, t = 0.0001) => p.forEach((v, i) => close(v, q[i], t))

test('Reopen a moved bevel on a tilted part. Its source edges, grip and restored part use the new placement', async () => {
  const start = await beginEdges(first, block, { mode: 'chamfer' })
  let doc: Drawing
  const effect = motionAround([1, 2, 3], 39, [9, 6, 2], [43, -15, 23])
  let samplePoint: Vec3
  try {
    const edges = start.model.edges.filter((e) => e.key.startsWith('LINE:2000000:'))
    assert.equal(edges.length, 4)
    const spec = { ...start.spec, keys: edges.slice(0, 2).map((e) => e.key), size: 2 }
    const p = edges[0].points
    samplePoint = move(effect, [p[0], p[1], 5.25])
    const change = commitEdges(first, start, spec, edgeResult(start, spec))
    const part = change.features[1]
    const shifted = { ...carry(part, effect), name: 'Left foot' }
    doc = readDrawing({
      ...first,
      ...change,
      features: [change.features[0], shifted, { ...block, id: 'spare', body: 'spare', x: 190 }],
    })
  } finally {
    start.model.dispose()
  }
  const f = doc.features[1]
  const draft = await beginEdges(doc, f, { mode: 'chamfer', edit: true })
  try {
    const { picks, selected, anchor } = resumeTraces(f, draft.model.edges, samplePoint)
    assert.equal(picks.length, 2)
    assert.deepEqual(
      selected.map((e) => e.key),
      f.edgeFinish!.keys,
    )
    assert.deepEqual(
      picks.map((p) => p.id),
      [f.id, f.id],
    )
    near(anchor, samplePoint)
    const spec = { ...draft.spec, kind: 'fillet' as const, size: 4 }
    const update = commitEdges(doc, draft, spec, edgeResult(draft, spec))
    assert.equal(update.features.length, 3)
    assert.equal(update.features[2], doc.features[2])
    const changed = update.features[1]
    assert.equal(changed.name, 'Left foot')
    assert.equal(changed.id, f.id)
    assert.deepEqual(changed.edgeFinish, spec)
    const original = replaceGeometry(doc, f, draft.preview, 'Solid')
    const sharp = original.features[1]
    assert.equal(sharp.id, f.id)
    assert.equal(sharp.name, f.name)
    assert.equal(sharp.sourceSTEP, f.sourceSTEP)
    assert.equal(sharp.edgeFinish, undefined)
    assert.equal(original.features[2], doc.features[2])
    assert.equal(original.features[0].hidden, true)
    const mesh = buildSolids([sharp])[0]
    close(mesh.volume, 80 * 45 * 20, 0.04)
    near(boundingBox(mesh.positions).center, move(effect, [0, 0, 10]), 0.002)
    const precise = await exportSTEP([sharp])
    const file = await readShape(precise)
    try {
      close(measureVolume(file), 80 * 45 * 20, 0.01)
    } finally {
      file.delete()
    }
    near(boundingBox((await importSTEP(precise)).positions).center, move(effect, [0, 0, 10]), 0.003)
    const edited = await readShape(await exportSTEP([changed]))
    try {
      close(measureVolume(edited), 80 * 45 * 20 - 2 * 20 * 16 * (1 - Math.PI / 4), 0.02)
    } finally {
      edited.delete()
    }
  } finally {
    draft.model.dispose()
  }
})
test('Restoring the grip rejects unrecognized edges and preserves multi-edge order', () => {
  const a = { key: 'a', points: [0, 0, 0, 10, 0, 0] },
    b = { key: 'b', points: [0, 0, 0, 0, 10, 0] }
  const f: Feature = {
    ...block,
    x: 0,
    y: 0,
    z: -10,
    mesh: { positions: [], center: [0, 0, 0], size: [80, 45, 20] },
    edgeFinish: { kind: 'fillet', size: 3, keys: ['b', 'a'] },
  }
  const before = structuredClone(f)
  const result = resumeTraces(f, [a, b], [0.1, 7.8, 2])
  assert.deepEqual(
    result.selected.map((e) => e.key),
    ['b', 'a'],
  )
  near(result.anchor, [0, 7.8, 0])
  assert.throws(() => resumeTraces(f, [a]), /could not/)
  assert.throws(
    () => resumeTraces({ ...f, edgeFinish: { ...f.edgeFinish!, keys: ['a', 'a'] } }, [a, b]),
    /invalid/,
  )
  assert.deepEqual(f, before)
})
