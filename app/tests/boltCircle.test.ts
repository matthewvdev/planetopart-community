import test from 'node:test'
import assert from 'node:assert/strict'
import { base, sample, expand, readDrawing, type Feature, type Drawing, offsets } from '../src/model.ts'
import {
  startHoles,
  holePlan,
  checkHoles,
  placeCenter,
  circleMode,
  drillPoints,
  aimCircle,
} from '../src/holes.ts'
import { RecessWarning, throughSeats } from '../src/drillCheck.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { faceOf } from '../src/faces.ts'
import { exportSTEP } from '../src/step.ts'
import { importSTEP, measureVolume } from 'replicad'
import { mirror, linearPattern } from '../src/patterns.ts'
import { regenerate } from '../src/regenerate.ts'
import { targets } from '../src/variables.ts'
await initKernel()
const flange: Feature = {
  ...base,
  id: 'disk',
  body: 'disk',
  shape: 'circle',
  w: 60,
  d: 60,
  h: 6,
  radius: 0,
  size: 0,
}
const doc: Drawing = { ...sample(), features: [flange], selected: 'disk' }
const seeded = circleMode(startHoles(doc, flange), true)
const make = () => ({
  ...seeded,
  diameter: 5.5,
  circle: { count: 4, diameter: 44, angle: 0 },
  drill: { ...seeded.drill, style: 'bore' as const, head: 9.5, depth: 2.5 },
})
const roundTrip = (d: Drawing) => readDrawing(JSON.parse(JSON.stringify(d)))
test('a linked bolt circle retains its origin and one feature through CAD export and editing', async () => {
  const draft = make()
  assert.deepEqual(
    drillPoints(draft).map((p) => p.map((v) => Math.round(v) || 0)),
    [
      [22, 0],
      [0, 22],
      [-22, 0],
      [0, -22],
    ],
  )
  const plan = holePlan(doc, draft)
  checkHoles(doc, plan)
  assert.equal(plan.features.length, 2)
  const saved = roundTrip({ ...doc, ...plan })
  const hole = saved.features[1]
  const d = startHoles(saved, hole)
  assert.deepEqual(d.circle, draft.circle)
  const changed = holePlan(saved, { ...d, circle: { angle: 10, count: 7, diameter: 41 } })
  checkHoles(saved, changed)
  assert.equal(changed.holes[0].id, hole.id)
  assert.equal(expand(changed.features).length, 8)
  const shape = await importSTEP(await exportSTEP(saved.features))
  try {
    const expected = Math.PI * (900 * 6 - (4 * (9.5 ** 2 * 2.5 + 5.5 ** 2 * 3.5)) / 4)
    assert.ok(Math.abs(measureVolume(shape) - expected) < 1e-5)
  } finally {
    shape.delete()
  }
})
test('dragging a pattern hole drives diameter and angle, moving the center leaves pitch intact', () => {
  const d = placeCenter(make(), [3, 1])
  assert.equal(d.centers.length, 1)
  const n = aimCircle(d, 1, [-16, 1])
  assert.deepEqual(n.circle, { count: 4, diameter: 38, angle: 90 })
  assert.deepEqual(
    drillPoints(n).map(([x, y]) => [Math.round(x), Math.round(y)]),
    [
      [3, 20],
      [-16, 1],
      [3, -18],
      [22, 1],
    ],
  )
  assert.deepEqual(placeCenter(n, [4, 2]).circle, n.circle)
  assert.equal(circleMode(n, false).circle, undefined)
  const multiple = placeCenter(placeCenter(startHoles(doc, flange), [4, 0]), [-4, 0])
  assert.throws(() => circleMode(multiple, true), /one center/)
})
test('a pattern checks every member, minimum spacing and the full head, including project reloads', () => {
  const d = make()
  assert.throws(() => checkHoles(doc, holePlan(doc, placeCenter(d, [14, 0]))), /Hole 1 misses/)
  assert.throws(() => holePlan(doc, { ...d, circle: { ...d.circle, count: 22 } }), /overlap/)
  assert.throws(() => holePlan(doc, { ...d, circle: { ...d.circle, count: 3.5 } }), /whole number/)
  const h = holePlan(doc, d).holes[0]
  for (const pattern of [
    { count: 1, diameter: 50 },
    { count: 2000000, diameter: 44 },
    { count: 3, diameter: 0 },
    { count: 4, diameter: 44, dx: 12 },
  ]) {
    assert.throws(() => readDrawing({ ...doc, features: [flange, { ...h, pattern }] }))
  }
})
test('recess breakthrough is checked against all six sides and requires intentional override', () => {
  const body: Feature = { ...flange, shape: 'rect', w: 34, d: 27, h: 30 }
  const stock = { ...doc, features: [body] }
  for (const key of ['top', 'bottom', '+x', '-x', '+y', '-y']) {
    const face = faceOf([body], { of: body.id, key })!
    const d = placeCenter(startHoles(stock, body, face), face.center)
    const depth = face.plane === 'xy' ? 30 : face.plane === 'xz' ? 27 : 34
    for (const style of ['sink', 'bore'] as const) {
      const cut = (length: number) =>
        holePlan(stock, {
          ...d,
          drill: {
            ...d.drill,
            style,
            angle: 20,
            head: style === 'sink' ? d.diameter + 2 * length * Math.tan(Math.PI / 18) : 11,
            depth: length,
          },
        })
      checkHoles(stock, cut(depth - 1))
      const warning = cut(depth + 1)
      assert.throws(() => checkHoles(stock, warning), RecessWarning)
      checkHoles(stock, warning, true)
    }
  }
})
test('drilled patterns are editable from Variables and give a warning before losing a stem', () => {
  const d = roundTrip({ ...doc, ...holePlan(doc, make()) })
  const id = d.features[1].id
  const table = (key: string, formula: string) => ({
    variables: [],
    links: [{ target: 'part:' + id + ':' + key, formula }],
  })
  const t = targets(d)
    .filter((t) => t.id === id)
    .map((t) => t.field)
  for (const field of ['pitchDiameter', 'rotation', 'holeCount', 'head', 'recess']) assert(t.includes(field))
  const patch = regenerate(d, {
    variables: [],
    links: [
      ...table('rotation', '-30').links,
      ...table('pitchDiameter', '40').links,
      ...table('holeCount', '8').links,
    ],
  })
  const changed = roundTrip({ ...d, ...patch })
  assert.equal(changed.features[1].rotation, -30)
  assert.deepEqual(changed.features[1].pattern, { count: 8, diameter: 40 })
  assert.throws(() => regenerate(d, table('pitchDiameter', '110')), /miss|disappear/)
  const recess = table('recess', '7')
  assert.throws(() => regenerate(d, recess), /4 holes/)
  const after = regenerate(d, recess, true).features!
  assert.equal(throughSeats(after, buildSolids(expand(after))).size, 4)
  assert.equal(d.features[1].drill?.depth, 2.5)
  assert.throws(
    () => regenerate(d, { variables: [], links: [{ target: 'part:disk:h', formula: '2' }] }),
    RecessWarning,
  )
})
test('an odd indexed pattern reflects its start position and remains linked in copies', () => {
  const d = make()
  const plan = holePlan(doc, { ...d, circle: { count: 5, angle: 24, diameter: 40 } })
  const copy = linearPattern(plan.features, { spacing: 75, count: 2, angle: 0 }).features
  assert.deepEqual(copy[1].pattern, plan.holes[0].pattern)
  const mirrored = mirror(plan.features, { plane: 'yz', offset: 45 }).features
  const out = offsets(mirrored[1])
  for (const [x, y] of offsets(plan.holes[0])) assert(out.some(([u, v]) => Math.hypot(x + u, y - v) < 1e-7))
})
