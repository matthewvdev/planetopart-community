import { exportDXF, importDXF } from '../src/dxf.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { base, sample, readDrawing, expand, modify, type Drawing, type Feature } from '../src/model.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { exportSTEP } from '../src/step.ts'
import { measureVolume, importSTEP } from 'replicad'
import { startHoles, holePlan, placeCenter, checkHoles, removeCenter } from '../src/holes.ts'
import { faceOf, follow } from '../src/faces.ts'
import { headDepth } from '../src/drill.ts'
await initKernel()
const box: Feature = { ...base, radius: 0, w: 50, d: 40, h: 30, size: 0 }
const doc: Drawing = { ...sample(), features: [box], selected: box.id }
const exact = async (list: Feature[]) => {
  const shape = await importSTEP(await exportSTEP(list))
  try {
    return measureVolume(shape)
  } finally {
    shape.delete()
  }
}
test('plain, counterbored and countersunk holes keep exact radii and depths on all six faces', async () => {
  for (const key of ['top', 'bottom', '+x', '-x', '+y', '-y']) {
    const face = faceOf([box], { of: box.id, key })!
    const draft = placeCenter(startHoles(doc, box, face), face.center)
    const span = face.plane === 'xy' ? 30 : face.plane === 'xz' ? 40 : 50
    for (const style of ['plain', 'bore', 'sink'] as const)
      for (const through of [true, false]) {
        const drill = { ...draft.drill, style, angle: 82 }
        const depth = headDepth(drill, 6)
        const plan = holePlan(doc, { ...draft, through, drill })
        const saved = readDrawing(JSON.parse(JSON.stringify({ ...doc, features: plan.features })))
        const v = 50 * 40 * 30 - Math.PI * ((through ? span : 10) * 9 + depth * (style === 'bore' ? 27 : 12))
        checkHoles(doc, plan)
        const solid = buildSolids(expand(saved.features))[0]
        assert.ok(
          Math.abs(solid.volume - v) < (60000 - v) * 0.002,
          JSON.stringify([key, style, through, solid.volume, v]),
        )
        const volume = await exact(saved.features)
        assert.ok(Math.abs(volume - v) < 0.0001, JSON.stringify([key, style, through, volume, v]))
      }
  }
})
test('hole centers, editing, invalid dimensions and empty cuts', () => {
  const draft = startHoles(doc, box)
  const d = placeCenter(placeCenter(draft, [-12, 0]), [14, 0])
  const plan = holePlan(doc, d)
  assert.equal(plan.holes.length, 2)
  checkHoles(doc, plan)
  assert.equal(removeCenter(d).centers.length, 1)
  const copy = { ...doc, features: plan.features }
  const edit = startHoles(copy, plan.holes[0])
  const next = holePlan(copy, placeCenter(edit, [0, 0]))
  assert.equal(next.features.length, 3)
  assert.equal(next.holes[0].id, plan.holes[0].id)
  const moved = follow(modify(next.features, box.id, { h: 45 }))
  assert.equal(moved[1].h + moved[1].z, 45)
  assert.throws(() => checkHoles(doc, holePlan(doc, placeCenter(draft, [80, 99]))), /misses/)
  assert.throws(
    () => holePlan(doc, { ...d, through: false, length: 2, drill: { ...d.drill, style: 'bore' } }),
    /blind depth/,
  )
  assert.throws(() =>
    readDrawing({ ...doc, features: [box, { ...plan.holes[0], drill: { ...d.drill, entry: 7 } }] }),
  )
})

test('DXF sketch output includes the stem and recess diameters', async () => {
  const d = placeCenter(startHoles(doc, box), [4, -3])
  for (const style of ['plain', 'bore', 'sink'] as const) {
    const f = holePlan(doc, { ...d, drill: { ...d.drill, style } }).features
    const profiles = importDXF(await exportDXF(f).text()).filter((a) => a.shape === 'circle')
    assert.deepEqual(
      profiles.map((a) => a.w),
      style === 'plain' ? [6] : [6, 12],
    )
    assert.ok(profiles.every((a) => a.x === 4 && a.y === -3))
  }
})
