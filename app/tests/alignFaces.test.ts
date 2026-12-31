import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { base, sample, readDrawing, expand, type SolidMesh, type Feature, type Drawing } from '../src/model.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { pointToTrianglesDistance } from '../src/measurements.ts'
import { faceSelection } from '../src/selection.ts'
import {
  alignFace,
  alignRim,
  alignmentDefaults,
  planAlignment,
  setReference,
  nativeReference,
  type AlignRef,
} from '../src/alignFaces.ts'
import { edgeSeed } from '../src/edgePick.ts'
import { frameOf, move, toWorld, type Vec3 } from '../src/planes.ts'
import { attachedChanges } from '../src/attachments.ts'
import { interference } from '../src/interference.ts'
await initKernel()
const make = (id: string, extra: Partial<Feature> = {}): Feature => ({
  ...base,
  id,
  body: id,
  name: id,
  shape: 'rect',
  x: 0,
  y: 0,
  z: 0,
  w: 30,
  d: 24,
  h: 6,
  radius: 0,
  size: 0,
  ...extra,
})
const near = (a: Vec3, b: Vec3, eps = 0.0001) =>
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < eps, a + ' vs ' + b)
const box = make('box', { x: -55, z: 2, w: 14, d: 11, h: 18 })
const slab = make('slab', { x: 14, y: 8, z: 3 })
const doc: Drawing = { ...sample(), features: [box, slab], selected: 'box' }
const [a, b] = buildSolids(doc.features)
function at(m: SolidMesh, p: Vec3) {
  const hit = pointToTrianglesDistance(p, m.positions, m.owners)
  assert.ok(hit && hit.distance < 0.0001)
  const pick = faceSelection(m, hit.triangleIndex, hit.normal, hit.closest)
  assert.ok(pick)
  return alignFace(pick)
}
const src = at(a, [-58, 2, 2]),
  dest = at(b, [8, 1, 9])
const mate = { ...alignmentDefaults, moving: src, fixed: dest }
const save = (d: Drawing, p: Partial<Drawing>) =>
  readDrawing(JSON.parse(JSON.stringify({ ...d, ...attachedChanges(d, p) })))
test('Face centers, normal-only alignment and point alignment produce distinct placements', async () => {
  near(src.center, [-55, 0, 2])
  near(src.normal, [0, 0, -1])
  near(dest.center, [14, 8, 9])
  const original = JSON.stringify(doc)
  const snap = planAlignment(doc, mate)
  near(move(snap.motion, src.center), dest.center)
  const saved = save(doc, snap.delta)
  near(at(buildSolids(expand(saved.features))[0], [14, 8, 9]).center, dest.center)
  assert.equal((await interference(saved.features)).results[0].kind, 'contact')
  const offset = planAlignment(doc, { ...mate, mode: 'plane', gap: 2.5 })
  near(move(offset.motion, src.center), [-55, 0, 11.5])
  const tapped = planAlignment(doc, { ...mate, mode: 'points' })
  near(move(tapped.motion, src.tap), dest.tap)
  assert.equal(JSON.stringify(doc), original)
})
test('Face-to-face flip and twist respect the pivot, and a single copy keeps all originals', async () => {
  const top = at(a, [-55, 0, 20])
  const turn = planAlignment(doc, { ...mate, moving: top, u: 2, v: 3, spin: 90, gap: 1.25 })
  near(move(turn.motion, top.center), [16, 11, 10.25])
  const saved = save(doc, turn.delta)
  const side = at(buildSolids(expand(saved.features))[0], [16, 11, 10.25])
  near(side.normal, src.normal)
  const gap = await interference(saved.features)
  assert.ok(Math.abs(gap.results[0].gap! - 1.25) < 1e-6)
  const aligned = planAlignment(doc, { ...mate, moving: top, copy: true, flip: true })
  const copy = save(doc, aligned.delta)
  assert.equal(copy.features.length, 3)
  assert.equal(copy.features[0].x, box.x)
  assert.equal(copy.features[2].z, 3 - 12)
  assert.equal(copy.selected, copy.features[2].id)
})
test('Match a side to a leaned face and keep a precise gap through project reload', async () => {
  const support = make('slab', { plane: '@32,57', x: 36.7, y: -14, z: 11.3 })
  const d = { ...doc, features: [box, support] }
  const c = toWorld(support.plane, [support.x, support.y, support.z + support.h])
  const fixed = at(buildSolids(expand(d.features))[1], c)
  near(fixed.normal, frameOf(support.plane).z)
  const moving = at(a, [-48, 0, 13])
  const res = planAlignment(d, { ...mate, moving, fixed, spin: -20, gap: 0.2 })
  const m = save(d, res.delta)
  near(move(res.motion, moving.center), res.end)
  assert.ok(Math.abs((await interference(m.features)).results[0].gap! - 0.2) < 0.0001)
})
function ring(mesh: SolidMesh, z: number) {
  for (let index = 0; index < mesh.edges.length / 6; index++) {
    if (Math.abs(mesh.edges[index * 6 + 2] - z) > 0.001) continue
    const seed = edgeSeed({ mesh, index, t: 0.5, depth: 0, x: 0, y: 0, distance: 0 })
    if (seed?.diameter) {
      const r = alignRim(mesh, seed)
      if (r) return r
    }
  }
  throw Error('No circular rim')
}
test('Concentric pin and bore follow the local rim plane even on a cut', async () => {
  const pin = make('pin', { shape: 'circle', w: 8, d: 8, h: 16, x: -22, z: 2 })
  const plate = make('plate', { x: 15, z: 5 })
  const hole = make('hole', { body: 'plate', op: 'cut', x: 19, y: 4, z: 2, h: 12, shape: 'circle', w: 9, d: 9 })
  const d = { ...doc, features: [pin, plate, hole] }
  const meshes = buildSolids(d.features)
  const moving = ring(meshes[0], 2),
    fixed = ring(meshes[1], 11)
  near(moving.normal, [0, 0, -1])
  near(fixed.normal, [0, 0, 1])
  near(fixed.center, [19, 4, 11])
  const plan = planAlignment(d, { ...mate, moving, fixed, gap: -6 })
  const placed = save(d, plan.delta)
  near(ring(buildSolids(placed.features)[0], 5).center, [19, 4, 5])
  const check = await interference(placed.features, [], 0.55)
  assert.ok(Math.abs(check.results[0].gap! - 0.5) < 1e-6)
})
test('Invalid and same-body reference pairs never change the drawing', () => {
  assert.throws(() => planAlignment(doc, { ...mate, moving: dest }), /different bodies/)
  assert.throws(() => planAlignment(doc, { ...mate, spin: NaN }), /distances/)
  assert.throws(() => setReference({ ...mate, previous: '', slot: 'fixed' }, src), /other body/)
  const missing: AlignRef = { ...src, id: 'unavailable' }
  assert.throws(() => planAlignment(doc, { ...mate, moving: missing }), /visible bodies/)
})

test('An inclined through bore recovers its feature plane and clearance from a display pick', async () => {
  const guide = readDrawing(
    JSON.parse(readFileSync(new URL('../examples/files/04-Guide.planetopart', import.meta.url), 'utf8')),
  )
  const { features, combines } = guide
  const get = (owner: string) => {
    const f = features.find((f) => f.name === owner)!
    const target = toWorld(f.plane, [f.x, f.y, f.z + f.h])
    const m = buildSolids(expand(features), combines).find((m) => m.id === f.body)!
    for (let i = 0; i < m.edges.length; i += 6) {
      if (Math.abs(Math.hypot(...target.map((v, k) => m.edges[i + k] - v)) - f.w / 2) > 0.001) continue
      const seed = edgeSeed({ mesh: m, index: i / 6, t: 0.5, depth: 0, x: 0, y: 0, distance: 0 })
      if (!seed?.diameter || Math.abs(seed.diameter - f.w) > 0.001) continue
      const picked = alignRim(m, seed)
      if (picked) {
        const real = nativeReference(guide, picked)
        assert.deepEqual(real.center, target)
        return real
      }
    }
    throw Error('Missing ' + owner)
  }
  const moving = get('Gauge stem'),
    fixed = get('Hole 1')
  for (const [gap, kind, value] of [
    [-36, 'contact', 0],
    [-35.75, 'gap', 0.1],
    [-36.5, 'overlap', 50.5639337595],
  ] as const) {
    const change = planAlignment(guide, { ...alignmentDefaults, moving, fixed, gap, spin: 30 })
    const placed = save(guide, change.delta)
    const result = (await interference(placed.features, placed.combines, 0.15)).results[0]
    assert.equal(result.kind, kind)
    assert.ok(Math.abs((result.gap ?? result.volume)! - value) < 0.0000001)
  }
})
