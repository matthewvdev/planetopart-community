import test from 'node:test'
import assert from 'node:assert/strict'
import { base, sample, modify, readDrawing, expand, type Feature } from '../src/model.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { exportSTEP } from '../src/step.ts'
import { measureVolume, importSTEP } from 'replicad'
import { faceOf, resize, follow, sizeAfter } from '../src/faces.ts'
import { draftCap, sketchLevel, draftLimits } from '../src/extrusion.ts'
import { featureCurves, boundsOf, circle, rectangle } from '../src/sketchTools.ts'
import { independentEdits, rebuildPaths } from '../src/pathLinks.ts'
import { newSketch, add, curves } from '../src/sketch.ts'
import { pathRegions } from '../src/paths.ts'
import { extrudeRegions } from '../src/regionTool.ts'
import { regenerate } from '../src/regenerate.ts'
await initKernel()
const part = { ...base, w: 45, d: 35, h: 20, z: 9, size: 0, radius: 0 }
const doc = (features: Feature[]) => ({ ...sample(), features, selected: features[0].id })
const load = (fs: Feature[]) => readDrawing(JSON.parse(JSON.stringify(doc(fs)))).features
const near = (v: number, w: number, e = 1e-5) => assert.ok(Math.abs(v - w) < e, v + ' expected ' + w)

test('symmetric total height stays centered through face pulls, precise input and project round trips', () => {
  for (const plane of ['xy', 'xz', 'yz'] as const) {
    let fs = modify([{ ...part, plane }], 'plate', { symmetric: true, h: 3.001 })
    const lower = { of: part.id, key: 'bottom' }
    const upper = { of: part.id, key: 'top' }
    for (let i = 0; i < 30; i++) {
      const face = i % 2 ? lower : upper
      const n = sizeAfter(fs, face, 0.5)
      fs = load(resize(fs, face, n))
      near(sketchLevel(fs[0]), part.z)
      near(fs[0].h, 4.001 + i)
      near(faceOf(fs, lower)!.level + faceOf(fs, upper)!.level, part.z * 2)
    }
    fs = modify(fs, 'plate', { symmetric: false })
    near(fs[0].z, part.z)
    near(fs[0].h, 33.001)
  }
})
test('support levels on both caps and complete through cuts survive a symmetric pull', () => {
  const above = {
    ...part,
    id: 'pad',
    op: 'join' as const,
    h: 4,
    z: 29,
    w: 10,
    d: 10,
    support: part.id,
    on: { of: part.id, key: 'top' },
  }
  const below = { ...above, id: 'foot', z: 5, on: { of: part.id, key: 'bottom' } }
  const hole = { ...above, id: 'hole', op: 'cut' as const, through: true, w: 3, d: 3, z: 25 }
  const fs = load(follow(modify([part, above, below, hole], 'plate', { symmetric: true, h: 40 })))
  near(fs[1].z, 29)
  near(fs[2].z, -15)
  near(buildSolids(expand(fs))[0].volume, 45 * 35 * 40 + 8 * 100 - 9 * 48)
})
test('a centered linked profile with an opening rebuilds at the same sketch level', () => {
  const sketch = add(newSketch(), [...rectangle([-30, -25], [30, 25]), circle([0, 0], 4)])
  const wire = {
    id: 'wire',
    name: 'Outline',
    hidden: false,
    plane: 'xy' as const,
    level: 12,
    curves: curves(sketch),
    guides: [],
    sketch,
  }
  const d = { ...sample(), features: [], paths: [wire] }
  const draft = pathRegions(d, wire)
  draft.picked.add(draft.areas.findIndex((a) => a.holes.length === 1))
  const original = readDrawing({ ...d, ...extrudeRegions(d, draft) })
  const fs = original.features
  const centered = independentEdits(fs, modify(fs, fs[0].id, { symmetric: true, h: 34 }))
  assert.ok(centered[0].pathLink)
  const changed = rebuildPaths({ ...original, features: centered }, wire, draft.areas)
  near(changed[0].z, -5)
  assert.equal(changed[0].pathLink?.stale, false)
})
test('inward and outward draft on three planes matches frustum integration and exact STEP', async () => {
  for (const plane of ['xy', 'xz', 'yz'] as const)
    for (const draft of [7, -14])
      for (const shape of ['rect', 'circle'] as const) {
        const p = load([{ ...part, plane, draft, shape, rotation: 17 }])[0]
        const delta = 2 * p.h * Math.tan((draft * Math.PI) / 180)
        const exact =
          p.h *
          (shape === 'rect'
            ? p.w * p.d - ((p.w + p.d) * delta) / 2 + delta ** 2 / 3
            : (Math.PI / 4) * (p.w ** 2 - delta * p.w + delta ** 2 / 3))
        const result = buildSolids([p])[0]
        near(result.volume, exact, exact * (shape === 'rect' ? 1e-6 : 0.002))
        const solid = await importSTEP(await exportSTEP([p]))
        try {
          near(measureVolume(solid), exact, 0.0001)
        } finally {
          solid.delete()
        }
      }
})
test('draft updates the cap and cache, rejects impossible project angles and invalid linked heights', () => {
  const f = { ...part, draft: -7 }
  const cap = faceOf([f], { of: f.id, key: 'top' })!
  assert.deepEqual(boundsOf(cap.outline), boundsOf(featureCurves(draftCap(f))))
  const wall = faceOf([f], { of: f.id, key: '+x' })!
  assert.equal(wall.plane, '@0,97')
  assert.equal(wall.side, 1)
  assert.ok(buildSolids([f])[0].volume > buildSolids([{ ...f, draft: 7 }])[0].volume)
  const limits = draftLimits(f)
  for (const draft of [limits.max + 1, limits.min - 1]) assert.throws(() => load([{ ...f, draft }]))
  assert.throws(() => load([{ ...f, radius: 1 }]))
  assert.throws(() => load([{ ...part, symmetric: 'yes' as any }]))
  assert.throws(
    () =>
      regenerate(doc([{ ...part, draft: 20 }]), {
        variables: [],
        links: [{ target: 'part:plate:h', formula: '600' }],
      }),
    /draft/,
  )
})
import { groupBounds, mirror } from '../src/patterns.ts'
test('mirroring a tapered solid across its base reverses the draft and preserves both cap sizes', () => {
  const f = { ...part, draft: -8 }
  const mirrored = load(mirror([f], { plane: 'xy' }).features)[0]
  near(groupBounds([f]).width, draftCap(f).w, 0.001)
  near(mirrored.w, draftCap(f).w, 0.0006)
  near(draftCap(mirrored).d, part.d, 0.0006)
  assert.equal(mirrored.draft, 8)
  near(mirrored.z, -part.z - part.h)
})
