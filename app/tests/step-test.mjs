// Node 22.18+ or 24+. Run with node tests/step-test.mjs in the source project.
// Compare each STEP reimport with an independently calculated solid volume.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
const project = [
  new URL('../', import.meta.url),
  new URL('app/', import.meta.url),
  new URL('./', import.meta.url),
].find((base) => existsSync(new URL('src/step.ts', base)))
assert.ok(project, 'Place this test inside the project or its tests directory.')
const { exportSTEP, importSTEP: readMesh } = await import(new URL('src/step.ts', project))
const { sample } = await import(new URL('src/model.ts', project))
const { getOC, measureVolume, importSTEP } = await import(
  new URL('node_modules/replicad/dist/replicad.js', project)
)

const base = {
  id: 'f0',
  body: 'f0',
  name: 'Bracket',
  x: 0,
  y: 0,
  z: 0,
  w: 40,
  d: 20,
  h: 10,
  radius: 0,
  shape: 'rect',
  rotation: 0,
  op: 'new',
  finish: 'chamfer',
  size: 0,
  rim: 'top',
  hidden: false,
  color: '#4477aa',
}

function expectedVolume({ w, d, h, radius, size, finish, rim, shape }) {
  // Integrate planar section area over Z, including changes in the corner radius.
  const count = 200_000
  let area = 0
  for (let i = 0; i < count; i++) {
    const z = ((i + 0.5) * h) / count
    const t = Math.max(0, size - Math.min(rim === 'bottom' ? h : h - z, rim === 'top' ? h : z))
    const inset = finish === 'fillet' ? size - Math.sqrt(size ** 2 - t ** 2) : t
    area +=
      shape === 'circle'
        ? Math.PI * (w / 2 - inset) ** 2
        : (w - 2 * inset) * (d - 2 * inset) - (4 - Math.PI) * Math.max(0, radius - inset) ** 2
  }
  return (area * h) / count
}

let passes = 0
const surfaces = ['CYLINDRICAL_SURFACE(', 'CONICAL_SURFACE(']
async function check(features, expected, combines = [], extras = [], bounds, expectedName = 'Bracket') {
  const blob = await exportSTEP(features, combines)
  const text = await blob.text()
  const markers = [
    'ISO-10303-21;',
    'MANIFOLD_SOLID_BREP(',
    'END-ISO-10303-21;',
    'COLOUR_RGB(',
    expectedName,
    ...extras,
  ]
  for (const marker of markers) assert.ok(text.includes(marker), marker)
  const imported = await importSTEP(blob)
  const oc = getOC()
  const analyzer = new oc.BRepCheck_Analyzer(imported.wrapped)
  try {
    assert.ok(analyzer.IsValid(), 'STEP reader returned an invalid body')
    const actual = measureVolume(imported)
    assert.ok(Math.abs(actual - expected) < expected * 0.000006, `${actual} != ${expected}`)
    if (bounds) {
      const box = imported.boundingBox
      const coords = box.bounds.flat()
      box.delete()
      assert.ok(
        coords.every((v, i) => Math.abs(v - bounds[i]) < 0.00001),
        `${coords} != ${bounds}`,
      )
    }
    passes++
  } finally {
    analyzer.delete()
    imported.delete()
  }
}

await assert.rejects(exportSTEP([{ ...base, h: 0 }]), /Extrude/)
await assert.rejects(
  exportSTEP([
    { ...base, hidden: true },
    { ...base, id: 'join', op: 'join' },
  ]),
  /Extrude/,
)
for (const opts of [
  {},
  { size: 1 },
  { size: 2, finish: 'fillet', rim: 'both' },
  { size: 1, rim: 'both', radius: 4, rotation: 23 },
  { size: 1, rim: 'top', radius: 8, finish: 'fillet' },
  { size: 1, rim: 'bottom', radius: 10, finish: 'fillet' },
  { size: 1, rim: 'both', radius: 10, w: 20, d: 40 },
  { size: 1, rim: 'top', radius: 10, w: 20, d: 20 },
  { size: 2, rim: 'both', radius: 2 },
  { size: 2, rim: 'top', radius: 1 },
  { size: 2, rim: 'bottom', radius: 1, finish: 'fillet' },
  { size: 2, rim: 'both', radius: 1, finish: 'fillet' },
  { size: 2, shape: 'circle', rim: 'both' },
  { size: 2, shape: 'circle', rim: 'top', finish: 'fillet' },
]) {
  const feature = { ...base, ...opts }
  await check([feature], expectedVolume(feature))
}

// Multiple bodies and independent feature histories.
const cap = { ...base, shape: 'circle', id: 'cap', op: 'join', w: 12, d: 12, z: 10, h: 5, size: 1 }
const hole = { ...cap, id: 'hole', op: 'cut', w: 6, d: 6, z: -1, h: 18, size: 0 }
const key = { ...base, id: 'f1', body: 'f1', x: 20, name: 'Key' }
const eraser = { ...base, id: 'erase', op: 'cut' }
await check(
  [base, cap, hole, { ...key, x: 65 }, { ...base, id: 'ignore', h: 0 }, { ...base, id: 'hide', hidden: true }],
  16000 + expectedVolume(cap) - 15 * 9 * Math.PI,
  [],
  [...surfaces, 'Key'],
)
await assert.rejects(exportSTEP([base, eraser]), /material/)

// Bearing mount with a repeated hole and counterbore.
const [plate, boss, bore, holes, seats] = sample().features
const analytic =
  expectedVolume(plate) +
  expectedVolume(boss) -
  Math.PI *
    ((plate.h + boss.h) * (bore.w / 2) ** 2 +
      4 * ((plate.h - seats.h) * (holes.w / 2) ** 2 + seats.h * (seats.w / 2) ** 2))
await check([{ ...plate, name: 'Bracket' }, boss, bore, holes, seats], analytic, [], surfaces)

// Concavity, winding order, closing endpoint, and intersection as a feature.
const profile = [
  [-0.5, -0.5],
  [0.5, -0.5],
  [0.5, 0],
  [0, 0],
  [0, 0.5],
  [-0.5, 0.5],
]
for (const points of [profile, profile.slice().reverse(), [...profile, profile[0]]]) {
  await check([{ ...base, shape: 'polygon', points, rotation: 30 }], 6000)
}
await check([base, { ...base, id: 'mask', op: 'intersect', shape: 'polygon', points: profile }], 6000)

// Nested operations, empty sets and hidden operands.
const left = { ...base, id: 'f2', body: 'f2', x: -30, name: 'Token' }
const first = { id: 'c1', a: 'f0', b: 'f1', op: 'intersect', hidden: false }
const second = { ...first, id: 'c2', b: 'f2', op: 'cut' }
const clearKey = { ...key, id: 'erase', op: 'cut' }
await check([base, key], 4000, [first])
await check([base, key, left], 10000, [{ ...first, op: 'join' }, second])
await check([base, key, left], 2000, [
  { ...second, a: 'f1', op: 'join' },
  { ...first, op: 'cut' },
])
await check([base, eraser, key], 8000, [{ ...first, op: 'join' }])
await check([base, key, clearKey], 8000, [{ ...first, op: 'cut' }])
await assert.rejects(exportSTEP([base, key, clearKey], [first]), /material/)
await check([base, { ...key, hidden: true }], 8000, [first])
await check([base, key], 16000, [{ ...first, hidden: true }])

// Principal planes. The rotation around sketch Z precedes the plane transform.
const skew = { ...base, x: 9, y: 7, z: 3, rotation: 90 }
await check([{ ...skew, plane: 'xz' }], 8000, [], [], [-1, -13, -13, 19, -3, 27])
await check([{ ...skew, plane: 'yz' }], 8000, [], [], [3, -1, -13, 13, 19, 27])
const sideHole = { ...hole, x: 0, y: 5, h: 22, z: -11, plane: 'xz' }
await check([base, sideHole], 8000 - Math.PI * 9 * 20)

// Revolved sections. A quarter-turn about local Y sweeps the positive X
// half-plane toward negative Z. Verify coordinates as well as Pappus volumes.
const turned = { ...base, x: 8, y: 7, z: 5, w: 10, d: 10, h: 1, revolve: { angle: 90, offset: 0 } }
await check([turned], 250 * Math.PI, [], [], [3, 2, -5, 13, 12, 5])
await check([{ ...turned, plane: 'xz' }], 250 * Math.PI, [], [], [3, -5, 2, 13, 5, 12])
await check([{ ...turned, plane: 'yz' }], 250 * Math.PI, [], [], [-5, 3, 2, 5, 13, 12])
await check([{ ...turned, radius: 1 }], (96 + Math.PI) * 2.5 * Math.PI)
await check([{ ...turned, radius: 5, d: 20 }], (100 + 25 * Math.PI) * 2.5 * Math.PI)
const full = { ...turned, revolve: { angle: 360, offset: 0 } }
await check([full], 1000 * Math.PI)
await check([{ ...full, shape: 'circle' }], 250 * Math.PI ** 2)
await check(
  [{ ...full, shape: 'circle', revolve: { angle: 145, offset: 1 } }],
  (300 * Math.PI ** 2 * 145) / 360,
)
await check(
  [
    {
      ...full,
      shape: 'polygon',
      points: [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
      ],
    },
  ],
  (2000 * Math.PI) / 3,
)

// Import path. Verify directed edges pair in a closed, outward-oriented mesh.
async function importedFeature(features, expected, center, size) {
  const blob = await exportSTEP(features)
  const sourceSTEP = 'data:application/step;base64,' + Buffer.from(await blob.arrayBuffer()).toString('base64')
  const { positions: p, normals: n } = await readMesh(blob)
  assert.ok(p instanceof Float32Array && n instanceof Float32Array)
  assert.equal(p.length, n.length)
  assert.equal(p.length % 9, 0)
  const edges = new Set()
  let volume = 0
  for (let i = 0; i < p.length; i += 9) {
    const a = p.slice(i, i + 3),
      b = p.slice(i + 3, i + 6),
      c = p.slice(i + 6, i + 9)
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      if (!edges.delete(v + ' ' + u)) {
        assert.ok(!edges.has(u + ' ' + v))
        edges.add(u + ' ' + v)
      }
    }
    const ux = b[0] - a[0],
      uy = b[1] - a[1],
      uz = b[2] - a[2]
    const vx = c[0] - a[0],
      vy = c[1] - a[1],
      vz = c[2] - a[2]
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx
    volume += (a[0] * x + a[1] * y + a[2] * z) / 6
    for (let j = i; j < i + 9; j += 3) {
      assert.ok(Math.abs(Math.hypot(n[j], n[j + 1], n[j + 2]) - 1) < 1e-6)
      assert.ok(n[j] * x + n[j + 1] * y + n[j + 2] * z > 0)
    }
  }
  assert.equal(edges.size, 0)
  assert.ok(Math.abs(volume - expected) / expected < 0.002)
  return {
    ...base,
    sourceSTEP,
    mesh: { positions: [...p], normals: [...n], center, size },
    w: size[0],
    d: size[1],
    h: size[2],
  }
}

// Verify both historic zero-depth through cutters and new region profiles.
await check([base, { ...hole, h: 0, through: true }], 8000 - 90 * Math.PI, [], ['CYLINDRICAL_SURFACE('])
const { regionDraft, extrudeRegions } = await import(new URL('src/regionTool.ts', project))
const planar = {
  features: [
    { ...base, h: 0 },
    { ...key, h: 0, w: 10, d: 10, x: 0, shape: 'circle' },
  ],
}
const draft = regionDraft(planar)
draft.picked.add(draft.areas.findIndex((a) => a.holes.length === 1))
await check(
  extrudeRegions(planar, draft).features,
  8000 - 250 * Math.PI,
  [],
  ['CYLINDRICAL_SURFACE('],
  undefined,
  'Region 1',
)
const { setRule } = await import(new URL('src/profileEdit.ts', project))
const squareProfile = {
  ...base,
  shape: 'polygon',
  points: [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
  ],
}
const locked = setRule(squareProfile, { type: 'length', i: 0, value: 35 })
await check([locked], 7500)
const origin = await importedFeature([{ ...base, x: 4, y: 6, z: 8 }], 8000, [4, 6, 13], [40, 20, 10])
const translated = { ...origin, x: 8, y: 3, z: 7, rotation: 90 }
await check([translated], 8000, [], [], [-2, -17, 7, 18, 23, 17])
await check(
  [translated, { ...hole, x: 8, y: 3, z: 6, h: 12 }],
  8000 - 90 * Math.PI,
  [],
  ['CYLINDRICAL_SURFACE('],
)
const assembly = await importedFeature([base, { ...key, x: 60 }], 16000, [30, 0, 5], [100, 20, 10])
await check([{ ...assembly, rotation: 90 }], 16000, [], [], [-10, -50, 0, 10, 50, 10])
const importedMount = await importedFeature(sample().features, analytic, [0, 0, 16.5], [116, 80, 33])
await check([importedMount], analytic, [], surfaces)
await assert.rejects(exportSTEP([{ ...translated, sourceSTEP: undefined }]), /STL/)
await assert.rejects(exportSTEP([{ ...translated, sourceSTEP: 'invalid' }]), /embedded STEP/)
await assert.rejects(readMesh(new Blob(['Invalid STEP'])), /valid STEP/)
await assert.rejects(readMesh(new Blob([new Uint8Array(16 * 1024 * 1024 + 1)])), /16 MB/)
console.log(`Passed ${passes} STEP round trips, four closed mesh imports and eight input checks`)
