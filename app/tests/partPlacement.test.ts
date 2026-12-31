import assert from 'node:assert/strict'
import test from 'node:test'
import { defaultHardware, hardwareHole } from '../src/hardware.ts'
import { fastenerExample } from '../scripts/fastener-example.mjs'
import { canUpdatePart, mechanicalChange } from '../src/mechanical.ts'
import { partFor } from '../src/mechanicalRecords.ts'
import { projectBlob } from '../src/projectIO.ts'
import { attachedChanges } from '../src/attachments.ts'
import { faceOf } from '../src/faces.ts'
import { holePlan, placeCenter, startHoles } from '../src/holes.ts'
import { interference } from '../src/interference.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { base, expand, readDrawing, sample, type Drawing, type Feature } from '../src/model.ts'
import { faceSeat, holeSeats, placeParts, type PartSeat } from '../src/partPlacement.ts'
import { frameOf, toWorld, type Plane, type Vec3 } from '../src/planes.ts'

await initKernel()
const at = (s: PartSeat, dz = 0) => toWorld(s.plane, [s.x, s.y, s.z + dz])
function near(a: Vec3, b: Vec3, eps = 1e-7) {
  assert(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < eps, a + ' versus ' + b)
}
function reload(doc: Drawing, change: Partial<Drawing>) {
  return readDrawing(JSON.parse(JSON.stringify({ ...doc, ...attachedChanges(doc, change) })))
}
// Use colliding source IDs to exercise the remap even for a one-off insert.
const head: Feature = { ...base, shape: 'circle', w: 8, d: 8, h: 3, radius: 0, size: 0 }
const stem: Feature = {
  ...head,
  op: 'join',
  id: 'stem',
  support: head.id,
  on: { of: head.id, key: 'bottom' },
  w: 4,
  d: 4,
  h: 13,
  z: -13,
}
const socket: Feature = {
  ...head,
  op: 'cut',
  id: 'socket',
  support: head.id,
  on: { of: head.id, key: 'top' },
  shape: 'polygon',
  points: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0, 0.5],
  ],
  w: 2,
  d: 2,
  h: 1,
  z: 2,
}
const screw = [head, stem, socket]
const plate: Feature = { ...base, x: 6, y: -4, z: 5, w: 70, d: 64, h: 28, size: 0, radius: 0 }
function drilled(key: string, plane: Plane = 'xy', style: 'bore' | 'plain' | 'sink' = 'bore') {
  const owner = { ...plate, plane }
  const empty: Drawing = { ...sample(), features: [owner], selected: owner.id }
  const face = faceOf(empty.features, { of: owner.id, key })!
  const draft = placeCenter(startHoles(empty, owner, face), face.center)
  const plan = holePlan(empty, {
    ...draft,
    diameter: 4.5,
    length: 15,
    drill: { ...draft.drill, style, head: 9, depth: 4 },
  })
  const doc = { ...empty, features: plan.features, selected: plan.selected }
  return { doc, face, hole: plan.holes[0] }
}

test('Hole entry, shoulder and screw direction on every face and on a sloping plate survive save and reload', async () => {
  for (const plane of ['xy', '@36,57'] as const) {
    for (const key of ['top', 'bottom', '+x', '-x', '+y', '-y']) {
      const { doc, face, hole } = drilled(key, plane)
      const [seat] = holeSeats(doc, hole, buildSolids(expand(doc.features)))
      assert.equal(seat.diameter, 4.5)
      assert.equal(seat.recess, 9)
      const shoulder = face.level - face.side * 4
      near(at(seat), toWorld(face.plane, [hole.x, hole.y, shoulder]))
      const fixed = reload(doc, placeParts(doc, screw, [seat], 17.25))
      const [cap, shaft, drive] = fixed.features.slice(2)
      near(at(cap), at(seat))
      near(at(shaft), toWorld(face.plane, [hole.x, hole.y, shoulder - face.side * 13]))
      near(at(drive, drive.h), at(cap, cap.h))
      assert.equal(shaft.support, cap.id)
      assert.equal(drive.on?.of, cap.id)
      assert.equal(fixed.selected, cap.id)
      assert.equal(buildSolids(expand(fixed.features)).length, 2)
      if (key === 'bottom') {
        const check = await interference(fixed.features)
        assert.equal(check.results[0].kind, 'contact')
      }
    }
  }
})

test('A tilted circular rim and an underside face use the selected center, with +Z facing out', () => {
  const plane = '@-26,49'
  const center = toWorld(plane, [4, -18, 16])
  const rim = faceSeat({ id: 'rim', center, tap: [0, 0, 0], normal: frameOf(plane).z, diameter: 7 })
  assert.equal(rim.plane, plane)
  assert.equal(rim.diameter, 7)
  near(at(rim), center)
  const underside = faceSeat({ id: 'bottom', center: [3, 4, 7], tap: [1, 2, 7], normal: [0, 0, -1] })
  assert.equal(underside.diameter, undefined)
  near(at(underside), [3, 4, 7])
  near(at(underside, 5), [3, 4, 2])
  assert.throws(() => faceSeat({ id: 'bad', center, tap: center, normal: [0, 0, 0] }))
})

test('The bearing mount seats at its actual shoulder and rejects unpaired cut patterns', () => {
  const doc = sample()
  const visible = buildSolids(expand(doc.features))
  const seats = holeSeats(doc, doc.features[3], visible)
  const fromRecess = holeSeats(doc, doc.features[4], visible)
  assert.equal(seats.length, 4)
  assert.deepEqual(
    seats.map((s) => at(s)),
    [
      [-44, -26, 10],
      [44, -26, 10],
      [44, 26, 10],
      [-44, 26, 10],
    ],
  )
  assert.deepEqual(
    fromRecess.map((s) => at(s)),
    seats.map((s) => at(s)),
  )
  assert(seats.every((s) => s.diameter === 9 && s.recess === 16))
  doc.features[4].x += 1
  assert.deepEqual(holeSeats(doc, doc.features[3]), [])
  assert.deepEqual(holeSeats(doc, doc.features[4]), [])
})

test('Bolt circles and rotated rectangular grids insert one separate assembly per center in pattern order', () => {
  const { doc, hole, face } = drilled('bottom', 'xy', 'plain')
  for (const pattern of [
    { count: 6, diameter: 36 },
    { dx: 36, dy: 28 },
  ]) {
    const patterned = { ...hole, rotation: 20, pattern }
    const design = { ...doc, features: [doc.features[0], patterned] }
    const original = JSON.stringify(design)
    const seats = holeSeats(design, patterned, buildSolids(expand(design.features)))
    const cuts = expand([patterned])
    assert.equal(seats.length, pattern.count ?? 4)
    assert.equal(seats.length, cuts.length)
    seats.forEach((s, i) => near(at(s), toWorld(face.plane, [cuts[i].x, cuts[i].y, face.level])))
    const result = reload(design, placeParts(design, screw, seats, 30))
    assert.equal(result.features.length, 2 + seats.length * 3)
    assert.equal(new Set(result.features.map((f) => f.id)).size, result.features.length)
    assert.equal(result.selected, result.features[2].id)
    for (const [i, seat] of seats.entries()) {
      const [cap, shaft, drive] = result.features.slice(2 + i * 3)
      near(at(cap), at(seat))
      assert.equal(shaft.body, cap.id)
      assert.equal(drive.body, cap.id)
      assert.equal(drive.support, cap.id)
      assert.equal(shaft.on?.of, cap.id)
      assert.equal(shaft.rotation, 30)
      assert.equal(drive.rotation, 30)
    }
    assert.equal(buildSolids(expand(result.features)).length, seats.length + 1)
    assert.equal(JSON.stringify(design), original)
  }
})

test('Multi-body assemblies rotate around their common origin, including local angles and offsets', () => {
  const doc = sample()
  const second = { ...head, body: 'second', id: 'second', rotation: 10, x: 25, y: 5 }
  const seat: PartSeat = { name: 'Plane', plane: '@12,63', x: 5, y: 9, z: 30 }
  const placed = placeParts(doc, [...screw, second], [seat, { ...seat, z: 50 }], 90)
  const [a, b, c, d, , , f] = placed.features!.slice(doc.features.length)
  near(at(d), toWorld(seat.plane, [0, 34, 30]))
  assert.equal(d.rotation, 100)
  assert.equal(a.id, b.body)
  assert.equal(c.body, a.id)
  assert.notEqual(a.id, d.id)
  assert.notEqual(c.points, f.points)
  assert.notEqual(c.points?.[0], socket.points?.[0])
  assert.equal(placed.features![0], doc.features[0])
  assert.equal(placed.selected, a.id)
})

test('Unsupported or hidden mounts and invalid or oversized insertions never change the host', () => {
  const { doc, hole } = drilled('top', 'xy', 'sink')
  assert.deepEqual(holeSeats(doc, hole), [])
  assert.deepEqual(holeSeats(doc, doc.features[0]), [])
  const normal = drilled('bottom')
  normal.doc.features[0].hidden = true
  assert.deepEqual(holeSeats(normal.doc, normal.hole), [])
  const position = { name: 'Origin', x: 0, y: 0, z: 0 }
  const original = JSON.stringify(doc)
  assert.throws(() => placeParts(doc, screw, [], 0))
  assert.throws(() => placeParts(doc, screw, [position], NaN))
  assert.throws(() => placeParts(doc, screw, [position, { ...position, z: Infinity }], 0))
  assert.throws(() => placeParts(doc, screw, [position, { ...position, plane: 'xy' }], 0), /same seat/)
  assert.throws(() => placeParts(doc, screw, [{ ...position, plane: '@bad' }], 0))
  assert.throws(() => placeParts(doc, screw, [{ ...position, diameter: 100001 }], 0))
  assert.throws(() => placeParts(doc, screw, [{ ...position, diameter: 8, recess: 6 }], 0))
  assert.throws(() => placeParts(doc, [stem], [position], 0))
  assert.throws(() => placeParts(doc, [head, { ...stem, support: 'unrelated' }], [position], 0))
  assert.throws(() => placeParts(doc, screw, Array(167).fill(position), 0), /500/)
  assert.equal(JSON.stringify(doc), original)
})

test('The downloadable M8 example reopens as four editable screws with exact seat contacts and no overlap', async () => {
  const model = fastenerExample()
  const result = readDrawing(JSON.parse(await projectBlob(model).text()))
  const record = partFor(result)
  assert.ok(record?.kind === 'hardware')
  assert.deepEqual(record.spec, { kind: 'socket', size: 8, length: 16 })
  assert.equal(record.seats.length, 4)
  assert.equal(record.ids.length, 12)
  assert.equal(result.features.length, 17)
  assert.ok(canUpdatePart(result, record))
  assert.equal(buildSolids(expand(result.features)).length, 5)
  const report = await interference(result.features)
  assert.deepEqual(
    report.results.map((r) => r.kind),
    Array(4).fill('contact'),
  )
  const changed = reload(
    result,
    mechanicalChange(
      result,
      { kind: 'hardware', spec: { ...record.spec, length: 24 } },
      record.seats,
      0,
      record,
    ),
  )
  assert.ok(canUpdatePart(changed, partFor(changed)!))
  assert.deepEqual(partFor(changed)!.ids, record.ids)
  assert.equal(changed.features.filter((f) => f.op === 'join' && f.h === 24 && f.z === -14).length, 4)
})

test('A counterbore that breaks through or a later pocket removing one stem never creates a phantom seat', () => {
  const { doc, hole } = drilled('top')
  const bad = { ...hole, drill: { ...hole.drill!, depth: plate.h } }
  const design = { ...doc, features: [plate, bad] }
  assert.deepEqual(holeSeats(design, bad, buildSolids(expand(design.features))), [])
  const old = sample()
  const clear: Feature = { ...old.features[2], id: 'open', x: -44, y: 26, w: 19, d: 19 }
  old.features.push(clear)
  assert.deepEqual(holeSeats(old, old.features[3], buildSolids(expand(old.features))), [])
  assert.deepEqual(holeSeats(doc, hole, []), [])
})

test('The M4 seat preset retains editable hardware after the editor follows linked faces on reload', () => {
  const { diameter, head, depth } = hardwareHole(4)
  for (const plane of ['xy', '@36,57', '@15,154'] as const) {
    for (const key of ['top', 'bottom', '+x', '-x', '+y', '-y']) {
      const { doc, hole } = drilled(key, plane)
      const cut = { ...hole, w: diameter, d: diameter, drill: { ...hole.drill!, head, depth } }
      const design = { ...doc, features: [doc.features[0], cut] }
      const seats = holeSeats(design, cut, buildSolids(expand(design.features)))
      assert.equal(seats.length, 1)
      for (const angle of [0, 30]) {
        const restored = reload(
          design,
          mechanicalChange(design, { kind: 'hardware', spec: defaultHardware }, seats, angle),
        )
        assert.ok(canUpdatePart(restored, partFor(restored)!), [plane, key, angle].join(' '))
      }
    }
  }
})
