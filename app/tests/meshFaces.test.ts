import test from 'node:test'
import assert from 'node:assert/strict'
import { base, expand, readDrawing, sample, type Drawing, type Feature } from '../src/model.ts'
import { beginEdges, edgeResult, commitEdges, place } from '../src/edgeFinish.ts'
import { faceAt, faceOf, faceSize, follow, onFace, pullFrom, validFace, type Vec3 } from '../src/faces.ts'
import { supportAt } from '../src/attachments.ts'
import { offsetProfiles } from '../src/offset.ts'
import { checkHoles, holePlan, placeCenter, startHoles } from '../src/holes.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { exportSTEP, importSTEP } from '../src/step.ts'
import { measureVolume, importSTEP as readShape } from 'replicad'
await initKernel()
const block: Feature = { ...base, w: 80, d: 60, h: 20, size: 0, radius: 0 }
const doc = (...features: Feature[]): Drawing => ({ ...sample(), features, selected: features[0].id })
const close = (a: number, b: number, tol = 0.0001) => assert.ok(Math.abs(a - b) < tol, a + ' vs ' + b)
const native = async (features: Feature[]) => {
  const shape = await readShape(await exportSTEP(features))
  try {
    return measureVolume(shape)
  } finally {
    shape.delete()
  }
}
const support = (f: Feature, p: Vec3, n: Vec3) => {
  const face = faceAt([f], f.id, p, n)
  assert.ok(face)
  assert.ok(validFace(onFace(face).on, new Set([f.id])))
  assert.deepEqual(faceOf([f], face), face)
  assert.equal(faceSize([f], face), undefined)
  return face
}
const source = buildSolids([block])[0].positions
test('STL supports work on both windings, rotation and translation, including the underside and side planes', () => {
  for (const reverse of [false, true]) {
    const raw = source.slice()
    if (reverse)
      for (let i = 0; i < raw.length; i += 9)
        for (let j = 0; j < 3; j++) {
          const t = raw[i + j]
          raw[i + j] = raw[i + j + 3]
          raw[i + j + 3] = t
        }
    const f = place(raw, block.color)
    const top = support(f, [0, 0, 20], [0, 0, 1])
    const bottom = support(f, [0, 0, 0], [0, 0, -1])
    const front = support(f, [0, -30, 10], [0, -1, 0])
    const side = support(f, [40, 0, 10], [1, 0, 0])
    assert.deepEqual([top.plane, top.side, top.outline.length, top.level], ['xy', 1, 4, 20])
    assert.deepEqual([bottom.plane, bottom.side, bottom.level], ['xy', -1, 0])
    assert.deepEqual([front.plane, front.side, front.center], ['xz', 1, [0, 10]])
    assert.deepEqual([side.plane, side.side, side.center], ['yz', 1, [0, 10]])
    const raised = { ...f, z: 50, x: 20, y: -9, rotation: 90 }
    const turned = faceOf([raised], front)!
    assert.deepEqual([turned.plane, turned.side], ['yz', 1])
    close(turned.level, 50)
    close(faceOf([raised], top)!.level, 70)
    assert.equal(faceOf([{ ...f, rotation: 37 }], front)!.plane, '@-53,90')
    assert.equal(faceAt([f], f.id, [0, 1, 20], [0.7, 0.7, 0]), undefined)
    const reloaded = readDrawing(doc(f))
    assert.deepEqual(faceOf(reloaded.features, top), top)
    const hole = { ...block, id: 'p', body: f.body, ...onFace(top), ...pullFrom(top, -5) }
    close(follow([raised, hole])[1].z, 65)
    assert.equal(supportAt(doc(f), { on: hole.on, level: 20, support: f.id }).face?.of, f.id)
    assert.equal(supportAt(doc(f), { level: 20, support: f.id }).face, undefined)
    assert.equal(supportAt(doc(f), { on: hole.on, level: 2, support: f.id }).face, undefined)
  }
})
test('separate coplanar pads resolve to different outlines and the same key after triangle reordering', () => {
  const a = { ...block, x: -60 },
    b = { ...block, x: 60, id: 'b', body: 'b' }
  const [m, n] = buildSolids([a, b])
  const f = place(Float32Array.from([...m.positions, ...n.positions]), a.color)
  const l = support(f, [-60, 10, 20], [0, 0, 1]),
    r = support(f, [70, 0, 20], [0, 0, 1])
  assert.notEqual(l.key, r.key)
  assert.deepEqual(
    [l.center, r.center],
    [
      [-60, 0],
      [60, 0],
    ],
  )
  const after = { ...f, mesh: place(Float32Array.from([...n.positions, ...m.positions]), a.color).mesh }
  assert.deepEqual(faceOf([after], r)?.center, r.center)
  assert.equal(faceAt([f], f.id, [0, 0, 20], [0, 0, 1]), undefined)
})
test('a real fillet supports an offset pocket and through drilling on separate faces, including STEP and project reload', async () => {
  const parent = doc(block)
  const draft = await beginEdges(parent, block, { mode: 'fillet' })
  let result: Drawing
  try {
    const edge = draft.model.edges.find((e) => e.key.startsWith('LINE:2000000:'))!
    const spec = { keys: [edge.key], size: 3, kind: 'fillet' as const }
    result = readDrawing({ ...parent, ...commitEdges(parent, draft, spec, edgeResult(draft, spec)) })
  } finally {
    draft.model.dispose()
  }
  const f = result.features[1]
  const top = support(f, [0, 0, 20], [0, 0, 1])
  assert.ok(top.outline.length > 4)
  const front = support(f, [0, -30, 10], [0, -1, 0])
  const [sketch] = offsetProfiles(f, -6, false, f, top).profiles
  const pocket = { ...sketch, ...pullFrom(top, -4) }
  const saved = readDrawing({ ...result, features: [...result.features, pocket] })
  assert.deepEqual(faceOf(saved.features, saved.features[2].on), top)
  const vol = await native(result.features)
  const cut = await native(saved.features)
  assert.ok(vol - cut > 11000 && vol - cut < 14000)
  const plan = holePlan(saved, placeCenter(startHoles(saved, f, front), [0, 8]))
  checkHoles(saved, plan)
  const next = readDrawing({ ...saved, features: plan.features })
  assert.equal(next.features.at(-1)?.on?.key, front.key)
  const drilled = await native(next.features)
  close(cut - drilled, Math.PI * 9 * 60, 0.005)
  close(buildSolids(expand(next.features))[0].volume, drilled, 20)
})
test('imported STEP ring preserves a circular bore and permits another hole after its first cut', async () => {
  const outer = { ...block, shape: 'circle' as const, w: 80, d: 80 }
  const bore = { ...outer, id: 'cut', op: 'cut' as const, w: 20, d: 20, z: -1, h: 22 }
  const f = place((await importSTEP(await exportSTEP([outer, bore]))).positions, outer.color)
  const top = support(f, [27, 0, 20], [0, 0, 1])
  assert.equal(top.outline[0].kind, 'circle')
  assert.equal(top.openings?.length, 1)
  assert.equal(top.openings?.[0][0].kind, 'circle')
  const [smaller] = offsetProfiles(f, -4, false, f, top).profiles
  close(smaller.w, 72, 0.01)
  const project = doc(f)
  const plan = holePlan(project, placeCenter(startHoles(project, f, top), [25, 0]))
  checkHoles(project, plan)
  close(buildSolids([f])[0].volume - buildSolids(expand(plan.features))[0].volume, Math.PI * 9 * 20, 7)
})
