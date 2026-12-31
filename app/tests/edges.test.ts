import test from 'node:test'
import assert from 'node:assert/strict'
import { base, expand, modify, readDrawing, sample, type Drawing, type Feature } from '../src/model.ts'
import { beginEdges, edgeResult, commitEdges } from '../src/edgeFinish.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { exportSTEP, importSTEP } from '../src/step.ts'
import { boundingBox } from '../src/measurements.ts'
import { measureVolume, importSTEP as readShape } from 'replicad'
await initKernel()
const plate: Feature = { ...base, h: 20, w: 80, d: 45, radius: 0, size: 0 }
const blank: Drawing = { ...sample(), features: [plate], selected: plate.id }
const close = (n: number, wanted: number, tol = 0.0001) =>
  assert.ok(Math.abs(n - wanted) < tol, n + ' expected ' + wanted)
const exactVolume = async (doc: Drawing) => {
  const shape = await readShape(await exportSTEP(doc.features, doc.combines))
  try {
    return measureVolume(shape)
  } finally {
    shape.delete()
  }
}
test('selected vertical edge gets a true chamfer. Unrelated edges are unchanged. Saved edge IDs survive regeneration and movement', async () => {
  const d = await beginEdges(blank, plate, { mode: 'chamfer' })
  let saved
  try {
    const edge = d.model.edges.find((e) => e.key.startsWith('LINE:2000000:'))!
    assert.equal(d.model.edges.length, 12)
    const spec = { ...d.spec, keys: [edge.key], size: 4 }
    const result = edgeResult(d, spec)
    const next = commitEdges(blank, d, spec, result)
    saved = readDrawing({ ...blank, ...next })
    assert.equal(plate.hidden, false)
    assert.equal(saved.features[0].hidden, true)
    close(await exactVolume(saved), 80 * 45 * 20 - 4 * 4 * 10)
    close(buildSolids(saved.features)[0].volume, 80 * 45 * 20 - 160)
    assert.throws(() => edgeResult(d, { ...spec, keys: ['unrecognized'] }))
    assert.throws(() => edgeResult(d, { ...spec, size: 1000 }))
    assert.throws(() =>
      readDrawing({ ...saved, features: [{ ...next.features.at(-1), edgeFinish: { ...spec, size: -1 } }] }),
    )
  } finally {
    d.model.dispose()
  }
  const doc = {
    ...saved,
    features: modify(saved.features, saved.selected, { x: 55, y: -12, z: -10, rotation: 90 }),
  }
  const edit = await beginEdges(doc, doc.features[1], { mode: 'chamfer', edit: true })
  try {
    assert.equal(edit.spec.keys.length, 1)
    const spec = { ...edit.spec, kind: 'fillet' as const, size: 3 }
    const result = edgeResult(edit, spec)
    const updated = { ...doc, ...commitEdges(doc, edit, spec, result) }
    assert.equal(updated.features.length, 2)
    const mesh = buildSolids(updated.features)[0]
    const stp = await importSTEP(await exportSTEP(updated.features))
    close(await exactVolume(updated), 72000 - 180 * (1 - Math.PI / 4))
    assert.deepEqual(boundingBox(mesh.positions).center, [55, -12, 0])
    assert.deepEqual(boundingBox(stp.positions).center, [55, -12, 0])
  } finally {
    edit.model.dispose()
  }
})
test('top edge of a subtracted circular bore is chamfered after the operation, leaving other root bodies in place', async () => {
  const bore: Feature = { ...plate, id: 'tool', body: 'tool', z: -1, h: 25, shape: 'circle', w: 20, d: 20 }
  const other = { ...plate, id: 'keep', body: 'keep', x: 100 }
  const doc = {
    ...blank,
    features: [plate, bore, other],
    combines: [{ id: 'c', a: plate.id, b: bore.id, op: 'cut' as const, hidden: false }],
  }
  const d = await beginEdges(doc, bore, { mode: 'chamfer' })
  try {
    const top = d.model.edges.find((e) => e.key.startsWith('CIRCLE:') && e.points[2] === 20)!
    assert.ok(top.points.length > 8)
    const spec = { ...d.spec, keys: [top.key], size: 2 }
    const part = edgeResult(d, spec)
    const saved = readDrawing({ ...doc, ...commitEdges(doc, d, spec, part) })
    assert.deepEqual(
      saved.features.map((f) => f.hidden),
      [true, true, false, false],
    )
    const extra = (2 * Math.PI * (100 + 120 + 144)) / 3 - 2 * Math.PI * 100
    close(await exactVolume(saved), 144000 - 2000 * Math.PI - extra)
    assert.equal(buildSolids(expand(saved.features), saved.combines).length, 2)
  } finally {
    d.model.dispose()
  }
})
test('new edge finish supports other build planes and imported STEP geometry, invalid edge signatures fail safely', async () => {
  const f = { ...plate, plane: 'yz' as const, size: 1.5 }
  const d = await beginEdges({ ...blank, features: [f] }, f, { mode: 'fillet', replaceRim: true })
  try {
    assert.equal(d.model.edges.length, 12)
    const spec = { ...d.spec, keys: d.model.edges.map((e) => e.key) }
    const result = edgeResult(d, spec)
    const updated = { ...blank, ...commitEdges(blank, d, spec, result) }
    const mesh = buildSolids(expand(updated.features))[0]
    boundingBox(mesh.positions).size.forEach((d, i) => close(d, [20, 80, 45][i]))
    const saved = updated.features[1]
    const imported = { ...saved, edgeFinish: undefined, mesh: d.preview.mesh }
    const again = await beginEdges({ ...blank, features: [imported] }, imported, { mode: 'fillet' })
    try {
      assert.equal(again.model.edges.length, 12)
    } finally {
      again.model.dispose()
    }
    await assert.rejects(exportSTEP([{ ...saved, edgeFinish: { ...spec, keys: ['missing'] } }]))
  } finally {
    d.model.dispose()
  }
})
