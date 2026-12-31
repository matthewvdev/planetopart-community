// Run with Node 22.18 or later from the project root, after npm ci.
import test from 'node:test'
import assert from 'node:assert/strict'
import { initKernel, buildSolids, exportSTL } from '../src/kernel.ts'
import { expand, sample } from '../src/model.ts'

await initKernel()
const box = {
  id: 'a',
  body: 'a',
  name: 'Box',
  op: 'new',
  shape: 'rect',
  w: 30,
  d: 30,
  h: 30,
  x: 0,
  y: 0,
  z: 0,
  rotation: 0,
  radius: 0,
  finish: 'chamfer',
  size: 0,
  rim: 'both',
  hidden: false,
  color: '#aabbcc',
}

function checkMesh({ positions, normals, edges, owners }) {
  assert.equal(normals.length, positions.length)
  assert.equal(owners.length * 9, positions.length)
  assert(positions.every(Number.isFinite) && normals.every(Number.isFinite) && edges.every(Number.isFinite))
  const open = new Set()
  for (let i = 0; i < positions.length; i += 3) {
    const j = i % 9 === 6 ? i - 6 : i + 3
    const a = positions.subarray(i, i + 3).join(',')
    const b = positions.subarray(j, j + 3).join(',')
    assert.notEqual(a, b)
    assert(Math.abs(Math.hypot(...normals.subarray(i, i + 3)) - 1) < 0.00001)
    const key = a + '/' + b
    assert(!open.has(key))
    if (!open.delete(b + '/' + a)) open.add(key)
  }
  assert.equal(open.size, 0, 'Each triangle half-edge must have an oppositely oriented mate.')
}

test('sketch → cube → chamfer → exported binary STL', async () => {
  assert.equal(buildSolids([{ ...box, h: 0 }]).length, 0)
  const [cube] = buildSolids([box])
  checkMesh(cube)
  assert.equal(cube.volume, 27000)
  assert.equal(cube.edges.length / 6, 12)
  assert.equal(buildSolids([{ ...box, name: 'Renamed' }])[0], cube)
  const [bevel] = buildSolids([{ ...box, size: 2 }])
  checkMesh(bevel)
  assert.equal(bevel.edges.length / 6, 28)
  const expected = 30 ** 2 * 26 + (4 / 3) * (30 ** 2 + 30 * 26 + 26 ** 2)
  assert(Math.abs(bevel.volume - expected) < 1e-5)
  const file = exportSTL([bevel])
  const view = new DataView(await file.arrayBuffer())
  assert.equal(view.getUint32(80, true), bevel.owners.length)
  assert.equal(file.size, 84 + 50 * bevel.owners.length)
})

test('fillets and chamfers preserve watertight tangent corners, sharp corners and capsules', () => {
  for (const rim of ['top', 'bottom', 'both']) {
    for (const finish of ['chamfer', 'fillet']) {
      for (const radius of [0, 1, 2, 15]) {
        const [m] = buildSolids([{ ...box, radius, d: 40, finish, size: 2, rim }])
        checkMesh(m)
        assert(m.volume > 0 && m.volume < 36000)
      }
    }
  }
})

test('concave and reversed sketch outlines, with or without a repeated closing point', () => {
  const points = [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0],
    [0, 0],
    [0, 0.5],
    [-0.5, 0.5],
  ]
  for (const loop of [points, [...points].reverse(), [...points, points[0]]]) {
    const [m] = buildSolids([{ ...box, shape: 'polygon', points: loop, x: 15, y: 25, rotation: 33 }])
    assert(Math.abs(m.volume - 20250) < 1e-5)
    checkMesh(m)
    assert.equal(m.edges.length / 6, 18)
  }
  const facets = Array.from({ length: 24 }, (_, i) => [
    0.5 * Math.cos((Math.PI * i) / 12),
    0.5 * Math.sin((Math.PI * i) / 12),
  ])
  const [m] = buildSolids([{ ...box, shape: 'polygon', points: facets }])
  assert.equal(m.edges.length / 6, 24 * 3)
})

test('ordered body operations preserve tool ancestry, nesting, empty bodies and visibility', () => {
  const b = { ...box, id: 'b', body: 'b', x: 10 }
  const c = { ...box, id: 'c', body: 'c', x: 20 }
  const combine = (a, b, op) => ({ id: a + b, a, b, op, hidden: false })
  for (const [op, expected] of [
    ['cut', 9000],
    ['join', 36000],
    ['intersect', 18000],
  ]) {
    const [result] = buildSolids([box, b], [combine('a', 'b', op)])
    assert.equal(result.id, 'a')
    assert.equal(result.volume, expected)
    assert.equal(buildSolids([box, { ...b, body: 'a', op }])[0].volume, expected)
    assert.deepEqual(new Set(result.owners), new Set(['a', 'b']))
    checkMesh(result)
  }
  const ordered = (...ops) => buildSolids([box, b, c], ops)
  const ab = combine('a', 'b', 'cut')
  const ac = combine('a', 'c', 'cut')
  const bc = combine('b', 'c', 'cut')
  assert.equal(ordered(ab, ac)[0].volume, 9000)
  assert.equal(ordered(bc, ab)[0].volume, 18000)
  assert.equal(ordered(ab, { ...ac, op: 'intersect' }).length, 0)
  assert.equal(ordered({ ...ab, hidden: true }, bc).length, 2)
  assert.equal(buildSolids([box, { ...b, hidden: true }], [ab])[0].volume, 27000)
  assert.equal(buildSolids([box, { ...b, x: 0 }, c], [ab, { ...ac, op: 'join' }])[0].volume, 27000)
})

test('sample cutters remain selectable at both preview and export precision', () => {
  const features = expand(sample().features)
  const [preview] = buildSolids(features, [], true)
  const [final] = buildSolids(features)
  assert(preview.positions.length < final.positions.length)
  for (const m of [preview, final]) {
    checkMesh(m)
    assert.deepEqual(new Set(m.owners), new Set(features.map((f) => f.id)))
  }
})

function bounds({ positions: p }) {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; ++i) {
    lo[i % 3] = Math.min(lo[i % 3], p[i])
    hi[i % 3] = Math.max(hi[i % 3], p[i])
  }
  return [lo, hi]
}

test('workplane transforms, rotated profile and a cross-drilled bore', () => {
  const f = { ...box, x: 3, y: 6, z: 7, w: 10, d: 6, h: 4 }
  assert.deepEqual(bounds(buildSolids([f])[0]), [
    [-2, 3, 7],
    [8, 9, 11],
  ])
  assert.deepEqual(bounds(buildSolids([{ ...f, plane: 'xz' }])[0]), [
    [-2, -11, 3],
    [8, -7, 9],
  ])
  assert.deepEqual(bounds(buildSolids([{ ...f, plane: 'yz' }])[0]), [
    [7, -2, 3],
    [11, 8, 9],
  ])
  assert.deepEqual(bounds(buildSolids([{ ...f, plane: 'yz', rotation: 90 }])[0]), [
    [7, 0, 1],
    [11, 6, 11],
  ])
  const drill = {
    ...box,
    id: 'drill',
    shape: 'circle',
    op: 'cut',
    plane: 'xz',
    x: 0,
    y: 15,
    z: -20,
    w: 10,
    d: 10,
    h: 40,
  }
  const [m] = buildSolids([box, drill])
  checkMesh(m)
  assert(m.owners.includes('drill'))
  assert(Math.abs(m.volume - (27000 - 750 * Math.PI)) < 5)
})

test('revolve from the positive radial side about local +Y on each plane', () => {
  const f = { ...box, x: 3, y: 6, z: 7, w: 10, d: 6, h: 1, revolve: { angle: 90, offset: 2 } }
  const [quarter] = buildSolids([f])
  checkMesh(quarter)
  assert.deepEqual(bounds(quarter), [
    [-4, 3, -5],
    [8, 9, 7],
  ])
  assert.deepEqual(bounds(buildSolids([{ ...f, plane: 'xz' }])[0]), [
    [-4, -7, 3],
    [8, 5, 9],
  ])
  assert.deepEqual(bounds(buildSolids([{ ...f, plane: 'yz' }])[0]), [
    [-5, -4, 3],
    [7, 8, 9],
  ])
  assert(Math.abs(quarter.volume - (Math.PI * (144 - 4) * 6) / 4) < 1)
  const full = { ...f, revolve: { angle: 360, offset: 2 } }
  const [ring] = buildSolids([full])
  checkMesh(ring)
  assert(Math.abs(ring.volume - quarter.volume * 4) < 1e-5)
  assert.deepEqual(bounds(ring), [
    [-16, 3, -5],
    [8, 9, 19],
  ])
  const [torus] = buildSolids([{ ...full, shape: 'circle', d: 10 }])
  checkMesh(torus)
  assert(Math.abs(torus.volume / (2 * Math.PI ** 2 * 7 * 25) - 1) < 0.004)
  const coneShape = {
    ...full,
    shape: 'polygon',
    points: [
      [-0.5, -0.5],
      [0.5, -0.5],
      [-0.5, 0.5],
    ],
    revolve: { angle: 360, offset: 0 },
  }
  const [cone] = buildSolids([coneShape])
  checkMesh(cone)
  assert(Math.abs(cone.volume - (Math.PI * 10 ** 2 * 6) / 3) < 1)
  const [bored] = buildSolids([box, { ...coneShape, id: 'turned', op: 'cut' }])
  assert(bored.owners.includes('turned'))
  checkMesh(bored)
})

function imported(positions, extra = {}) {
  const [lo, hi] = bounds({ positions })
  const center = lo.map((x, i) => (x + hi[i]) / 2)
  const size = lo.map((x, i) => hi[i] - x)
  return {
    ...box,
    x: center[0],
    y: center[1],
    z: lo[2],
    w: size[0],
    d: size[1],
    h: size[2],
    mesh: { positions: Array.from(positions), center, size },
    ...extra,
  }
}

test('closed imports weld triangle lists and correct global or local winding without changing the source', () => {
  const [original] = buildSolids([{ ...box, w: 40, d: 20, h: 10, x: 27, y: 32, z: 50 }])
  for (const flip of ['none', 'one', 'all']) {
    const p = [...original.positions]
    for (let i = 0; i < p.length; i += 9) {
      if (flip === 'none' || (flip === 'one' && i)) continue
      for (let j = i; j < i + 3; ++j) [p[j], p[j + 3]] = [p[j + 3], p[j]]
    }
    const f = imported(p)
    const [m] = buildSolids([f])
    checkMesh(m)
    assert(Math.abs(m.volume - 8000) < 1e-5)
    assert.deepEqual(bounds(m), [
      [7, 22, 50],
      [47, 42, 60],
    ])
    const moved = { ...f, x: 1, y: 2, z: -4, rotation: 90 }
    const [placed] = buildSolids([moved])
    assert.deepEqual(bounds(placed), [
      [-9, -18, -4],
      [11, 22, 6],
    ])
    assert(Math.abs(placed.volume - 8000) < 1e-5)
    assert.deepEqual(f.mesh.positions, p)
    const cutter = { ...box, id: 'cut', body: 'cut', w: 40, d: 40, x: 1, y: 2, z: 1 }
    const [rest] = buildSolids([moved, cutter], [{ id: 'ab', op: 'cut', a: 'a', b: 'cut' }])
    checkMesh(rest)
    assert(Math.abs(rest.volume - 4000) < 1e-5)
    assert.deepEqual(new Set(rest.owners), new Set(['a', 'cut']))
  }
  assert.throws(() => buildSolids([imported(original.positions.slice(9))]), /closed|manifold/i)
  assert.throws(
    () => buildSolids([imported([...original.positions, ...original.positions.slice(0, 9)])]),
    /closed|manifold/i,
  )
})

test('binary STL triangle soup can be reimported with the same material volume', async () => {
  const [original] = buildSolids(expand(sample().features))
  const binary = new DataView(await exportSTL([original]).arrayBuffer())
  const p = []
  for (let i = 84; i < binary.byteLength; i += 50) {
    for (let k = 0; k < 9; ++k) p.push(binary.getFloat32(i + 12 + k * 4, true))
  }
  const [m] = buildSolids([imported(p)])
  checkMesh(m)
  assert(Math.abs(m.volume - original.volume) < 0.05)
})

test('STEP triangle soup can be placed and used for booleans', async () => {
  const { exportSTEP, importSTEP } = await import('../src/step.ts')
  const step = await exportSTEP(sample().features)
  const { positions } = await importSTEP(step)
  const f = imported(positions)
  const [m] = buildSolids([f])
  checkMesh(m)
  assert(Math.abs(m.volume / 149145.63 - 1) < 0.001)
  const move = { ...f, x: 20, y: 20, z: 0, rotation: 90 }
  const [turned] = buildSolids([move])
  assert(Math.abs(turned.volume - m.volume) < 1e-4)
  const cap = { ...box, id: 'cap', body: 'cap', x: 20, y: 20, z: 15, w: 100, d: 130, h: 40 }
  const [remaining] = buildSolids([move, cap], [{ id: 'cut', op: 'cut', a: 'a', b: 'cap' }])
  assert(remaining.volume < m.volume)
  assert(remaining.volume > 0)
  checkMesh(remaining)
})
