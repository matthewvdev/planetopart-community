import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { pointToTrianglesDistance, type Vec3 } from '../src/measurements.ts'
import { base, sample, type Combine, type Drawing, type Feature, type SolidMesh } from '../src/model.ts'
import { bodySelection, containsTriangle, faceSelection } from '../src/selection.ts'
import { removeResult } from '../src/transform.ts'

await initKernel()
const box: Feature = { ...base, w: 80, d: 60, h: 20, size: 0, radius: 0 }
const close = (actual: number, expected: number, tolerance = 0.001) =>
  assert.ok(Math.abs(actual - expected) < tolerance, `Expected ${expected} ± ${tolerance}, got ${actual}`)

// Pick interior points in model coordinates so the tests do not depend on
// triangle ordering. Use geometric normals as a raycast would.
function pick(mesh: SolidMesh, position: Vec3) {
  const hit = pointToTrianglesDistance(position, mesh.positions, mesh.owners)
  assert.ok(hit && hit.distance < 0.13, `No surface near ${position}`)
  const face = faceSelection(mesh, hit.triangleIndex, hit.normal, hit.closest)
  assert.ok(face, `No selectable face near ${position}`)
  assert.ok(containsTriangle(face, mesh, hit.triangleIndex))
  return { face, triangle: hit.triangleIndex, owner: hit.owner }
}

function independent(id: string, changes: Partial<Feature>): Feature {
  return { ...box, ...changes, id, body: id }
}
const combine = (id: string, op: Combine['op'], a: string, b: string): Combine => ({
  id,
  op,
  a,
  b,
  hidden: false,
})

test('a box groups triangles by face, preserves exact area and rejects stale triangle picks', () => {
  const [mesh] = buildSolids([box])
  assert.equal(mesh.patches?.length, mesh.owners.length)
  assert.equal(new Set(mesh.patches).size, 6)
  const top = pick(mesh, [-29, 12, 20]).face
  assert.ok(top.flat)
  close(top.area, 4800)
  assert.ok(containsTriangle(top, mesh, pick(mesh, [31, -18, 20]).triangle))
  assert.ok(!containsTriangle(top, mesh, pick(mesh, [1, 4, 0]).triangle))
  assert.ok(!containsTriangle(top, mesh, pick(mesh, [40, 2, 11]).triangle))
  const body = bodySelection(mesh)
  assert.deepEqual(body.size, [80, 60, 20])
  close(body.area, 2 * (4800 + 1600 + 1200))
  for (const t of [-1, mesh.owners.length, 0.5])
    assert.equal(faceSelection(mesh, t, top.normal, top.point), undefined)
  const [edited] = buildSolids([{ ...box, h: 25 }])
  assert.equal(mesh.id, edited.id)
  assert.ok(!containsTriangle(top, edited, pick(edited, [-29, 12, 25]).triangle))
})

test('a channel separates two top patches with the same owner while its floor and underside stay connected', () => {
  const slot: Feature = { ...box, id: 'groove', op: 'cut', w: 8, d: 70, z: 12, h: 12 }
  const [mesh] = buildSolids([box, slot])
  const left = pick(mesh, [-20, 6, 20]),
    right = pick(mesh, [20, 6, 20])
  assert.equal(left.owner, right.owner)
  assert.ok(!containsTriangle(left.face, mesh, right.triangle))
  close(left.face.area, 36 * 60)
  close(right.face.area, 36 * 60)
  const floor = pick(mesh, [0, 13, 12])
  assert.equal(floor.owner, slot.id)
  close(floor.face.area, 8 * 60)
  assert.ok(containsTriangle(floor.face, mesh, pick(mesh, [2, -17, 12]).triangle))
  close(pick(mesh, [-20, 6, 0]).face.area, 80 * 60)
})

test('a union joins coplanar faces across a Boolean seam while selection of the result includes the cutter walls', () => {
  const b = independent('extension', { x: 60, w: 40 })
  const c = independent('bore', { x: 60, shape: 'circle', w: 20, d: 20, z: -1, h: 22 })
  const [mesh] = buildSolids(
    [box, b, c],
    [combine('joint', 'join', box.id, b.id), combine('hole', 'cut', box.id, c.id)],
  )
  const left = pick(mesh, [-11, 2, 20]),
    right = pick(mesh, [74, 0, 20]),
    wall = pick(mesh, [70, 0, 8])
  assert.equal(left.owner, box.id)
  assert.equal(right.owner, b.id)
  assert.ok(containsTriangle(left.face, mesh, right.triangle))
  close(left.face.area, 120 * 60 - Math.PI * 100, 0.6)
  assert.equal(wall.owner, c.id)
  assert.ok(!containsTriangle(left.face, mesh, wall.triangle))
  assert.equal(wall.face.flat, false)
  assert.ok(containsTriangle(wall.face, mesh, pick(mesh, [50, 0, 12]).triangle))
  const result = bodySelection(wall.face.mesh)
  assert.equal(result.mesh.id, box.id)
  assert.deepEqual(result.size, [120, 60, 20])
  close(result.area, 2 * (120 * 60 - Math.PI * 100) + 2 * (120 + 60) * 20 + Math.PI * 20 * 20, 2)
})

test('a rounded rectangle isolates tangent straight walls, corner arcs, fillets and the top plane', () => {
  const [mesh] = buildSolids([{ ...box, radius: 10, finish: 'fillet', size: 4, rim: 'top' }])
  const top = pick(mesh, [0, 0, 20]).face
  assert.ok(top.flat)
  close(top.area, 72 * 52 - (4 - Math.PI) * 36, 0.5)
  const side = pick(mesh, [40, 0, 10]).face
  assert.ok(side.flat)
  close(side.area, 40 * 16)
  const corner = pick(mesh, [30 + Math.SQRT1_2 * 10, 20 + Math.SQRT1_2 * 10, 10])
  assert.equal(corner.face.flat, false)
  close(corner.face.area, Math.PI * 5 * 16, 0.3)
  assert.ok(!containsTriangle(side, mesh, corner.triangle))
  const rim = pick(mesh, [36 + Math.SQRT1_2 * 4, 0, 16 + Math.SQRT1_2 * 4])
  assert.equal(rim.face.flat, false)
  close(rim.face.area, 40 * 2 * Math.PI, 0.5)
  assert.ok(!containsTriangle(top, mesh, rim.triangle))
  assert.ok(!containsTriangle(side, mesh, rim.triangle))
  assert.ok(containsTriangle(rim.face, mesh, pick(mesh, [38, 7, 16 + Math.sqrt(12)]).triangle))
})

test('the cylindrical wall and its conical chamfer each wrap around the part without spilling onto the cap', () => {
  const cylinder: Feature = { ...box, shape: 'circle', w: 40, d: 40, size: 4, rim: 'top', finish: 'chamfer' }
  const [mesh] = buildSolids([cylinder])
  const cap = pick(mesh, [0, 3, 20]),
    bevel = pick(mesh, [18, 0, 18]),
    wall = pick(mesh, [0, -20, 9])
  assert.ok(cap.face.flat)
  assert.equal(bevel.face.flat, false)
  assert.equal(wall.face.flat, false)
  assert.ok(containsTriangle(bevel.face, mesh, pick(mesh, [-18, 0, 18]).triangle))
  assert.ok(containsTriangle(wall.face, mesh, pick(mesh, [0, 20, 4]).triangle))
  assert.ok(!containsTriangle(bevel.face, mesh, wall.triangle))
  assert.ok(!containsTriangle(bevel.face, mesh, cap.triangle))
  close(bevel.face.area, Math.PI * 36 * Math.hypot(4, 4), 1)
  close(wall.face.area, 2 * Math.PI * 20 * 16, 1)
  close(cap.face.area, Math.PI * 16 * 16, 1)
  const [preview] = buildSolids([cylinder], [], true)
  assert.ok(!containsTriangle(bevel.face, preview, pick(preview, [18, 0, 18]).triangle))
})

test('drafted walls and a tilted imported mesh remain pickable without an editable axis-aligned face', () => {
  const draft = 15
  const inset = 20 * Math.tan((draft * Math.PI) / 180)
  const [taper] = buildSolids([{ ...box, draft }])
  const side = pick(taper, [40 - inset / 2, 0, 10]).face
  assert.ok(side.flat)
  close(side.area, (60 - inset) * Math.hypot(20, inset))
  const [source] = buildSolids([box])
  const p = [...source.positions]
  // Tilt around Y, keeping the original center on z = 10.
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i],
      z = p[i + 2] - 10
    p[i] = (x + z) * Math.SQRT1_2
    p[i + 2] = 10 + (-x + z) * Math.SQRT1_2
  }
  const size = 100 * Math.SQRT1_2
  const [imported] = buildSolids([
    {
      ...box,
      w: size,
      h: size,
      z: 10 - size / 2,
      mesh: { positions: p, center: [0, 0, 10], size: [size, 60, size] },
    },
  ])
  const at = (x: number, y: number): Vec3 => [(x + 10) * Math.SQRT1_2, y, 10 + (10 - x) * Math.SQRT1_2]
  const top = pick(imported, at(-20, 10)).face
  assert.ok(top.flat)
  close(top.area, 4800)
  assert.ok(containsTriangle(top, imported, pick(imported, at(20, -10)).triangle))
  assert.equal(new Set(imported.patches).size, 6)
})

test('deleting a combined result removes consumed operands and dependent cuts but leaves unrelated bodies', () => {
  const b = independent('extension', { x: 60, w: 40 })
  const c = independent('tool', { x: 60, w: 8 })
  const d = independent('spare', { x: 140 })
  const e = independent('other', { x: 190 })
  const groove: Feature = { ...box, id: 'groove', op: 'cut', after: 'union', w: 10, z: 12 }
  const steps = [
    combine('union', 'join', box.id, b.id),
    combine('slot', 'cut', box.id, c.id),
    { ...combine('suppressed', 'join', box.id, d.id), hidden: true },
    combine('separate', 'join', d.id, e.id),
  ]
  const doc: Drawing = { ...sample(), features: [box, b, c, groove, d, e], combines: steps, selected: box.id }
  const removed = removeResult(doc, box)
  assert.deepEqual(removed.features, [d, e])
  assert.deepEqual(removed.combines, [steps[3]])
  assert.equal(removed.selected, '')
  assert.equal(doc.features.length, 6)
  assert.equal(doc.combines?.length, 4)
})

test('fillet boundaries follow the local frame on rotated front and right planes', () => {
  for (const plane of ['xz', 'yz'] as const) {
    const angle = (37 * Math.PI) / 180
    const at = (x: number, y: number, z: number): Vec3 => {
      const u = x * Math.cos(angle) - y * Math.sin(angle),
        v = x * Math.sin(angle) + y * Math.cos(angle)
      return plane === 'xz' ? [u, -z, v] : [z, u, v]
    }
    const [m] = buildSolids([
      { ...box, plane, rotation: 37, radius: 10, size: 4, finish: 'fillet', rim: 'top' },
    ])
    const top = pick(m, at(0, 0, 20))
    const wall = pick(m, at(40, 4, 9))
    const round = pick(m, at(36 + Math.sqrt(8), 4, 16 + Math.sqrt(8)))
    assert.ok(wall.face.flat && top.face.flat)
    assert.ok(!round.face.flat)
    close(top.face.area, 72 * 52 - (4 - Math.PI) * 36, 0.5)
    close(wall.face.area, 40 * 16)
    close(round.face.area, 40 * 2 * Math.PI, 0.5)
    assert.ok(!containsTriangle(top.face, m, round.triangle))
    assert.ok(!containsTriangle(wall.face, m, round.triangle))
  }
})
