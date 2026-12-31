// PlaneToPart's V8 teaching model. All dimensions are millimetres. A static
// display assembly with open induction trumpets and a sectionable bottom end.
// From app/: node examples/v8.mjs [optional directory for STEP and mesh data]
import { base, constrain, expand, readDrawing } from '../src/model.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { toPlane } from '../src/planes.ts'
import { exportSTEP } from '../src/step.ts'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

const silver = '#abbccd',
  steel = '#667992',
  ink = '#2b3b54',
  black = '#192333'
const red = '#ea4232',
  copper = '#d68a4a',
  gold = '#f3b95f',
  light = '#e4edf5'
const R = Math.SQRT1_2,
  Z = 36,
  pitch = 43,
  bore = 34,
  stroke = 22
const stations = [-1.5, -0.5, 0.5, 1.5].map((t) => pitch * t)
const front = 'xz',
  flat = 'xy'
const disc = (d) => ({ shape: 'circle', w: d, d })
const rect = (w, d, radius = 0) => ({ w, d, radius })
function poly(points) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  const w = Math.max(...xs) - Math.min(...xs),
    d = Math.max(...ys) - Math.min(...ys)
  return {
    w,
    d,
    shape: 'polygon',
    points: points.map(([x, y]) => [(x - Math.min(...xs)) / w - 0.5, (y - Math.min(...ys)) / d - 0.5]),
  }
}
const hex = (d) =>
  poly(
    Array.from({ length: 6 }, (_, i) => [
      (d / 2) * Math.cos((i * Math.PI) / 3),
      (d / 2) * Math.sin((i * Math.PI) / 3),
    ]),
  )

export function engine() {
  const features = [],
    groups = {},
    links = []
  const variables = [
    { name: 'Bore', formula: bore + ' mm' },
    { name: 'FinHeight', formula: '2.5 mm' },
  ]
  let stage = 'crank'
  function part(id, name, plane, x, y, z, h, profile, color, size = 0, owner) {
    const f = constrain({
      ...base,
      plane,
      x,
      y,
      z,
      h,
      radius: 0,
      color,
      size,
      ...profile,
      id,
      name,
      body: owner?.id ?? id,
      op: owner ? 'cut' : 'new',
    })
    features.push(f)
    groups[id] = stage
    return f
  }
  const link = (f, field, formula) => links.push({ target: 'part:' + f.id + ':' + field, formula })
  const out = (id, name, x, z, face, length, shape, c, size = 0, cut) =>
    part(id, name, front, x, z, face, length, shape, c, size, cut)
  const bankFrame = (s) => (s > 0 ? '@0,45' : '@180,45')
  const along = (s, id, name, y, t, n, l, shape, color, size = 0, cut) =>
    part(id, name, bankFrame(s), s * y, Z * R + t, Z * R + n, l, shape, color, size, cut)

  // Four transverse crank pins. A and B rods sit alongside each other on each
  // throw. Solve the slider-crank triangle for each wrist pin individually.
  for (const [j, station] of stations.entries()) {
    const phase = ([45, 135, 315, 225][j] * Math.PI) / 180
    const px = (stroke / 2) * Math.sin(phase),
      pz = (stroke / 2) * Math.cos(phase)
    const k = j + 1
    out('pin' + k, 'Crankpin ' + k, px, Z + pz, -station - 9, 18, disc(9), silver, 0.4)
    for (const s of [-1, 1]) {
      const suffix = (s > 0 ? 'A' : 'B') + k,
        y = station + 4.5 * s
      out(
        'web' + suffix,
        'Counterweight ' + suffix,
        px * 0.1,
        Z + pz * 0.1,
        -station - s * 11.5 - 2.5,
        5,
        disc(34),
        steel,
        0.8,
      )
      const axial = (s * px + pz) * R
      const center = axial + Math.sqrt(60 ** 2 - (px * R - s * pz * R) ** 2)
      const wx = s * center * R,
        wz = center * R
      stage = 'rod' + suffix
      const rotation = (Math.atan2(wz - pz, wx - px) * 180) / Math.PI
      out(
        'rod' + suffix,
        'Connecting rod ' + suffix,
        (px + wx) / 2,
        Z + (pz + wz) / 2,
        -y - 3,
        6,
        { ...rect(68, 8, 3.9), rotation },
        silver,
        0.6,
      )
      const end = out('end' + suffix, 'Big end ' + suffix, px, Z + pz, -y - 4, 8, disc(15), steel, 0.5)
      out('journal' + suffix, 'Journal bore ' + suffix, px, Z + pz, -y - 5, 10, disc(9.2), steel, 0, end)
      stage = 'piston' + suffix
      const piston = along(
        s,
        'piston' + suffix,
        'Piston ' + suffix,
        y,
        0,
        center - 8,
        16,
        disc(bore - 0.6),
        light,
        0.8,
      )
      link(piston, 'w', 'Bore - 0.6 mm')
      along(s, 'skirt' + suffix, 'Piston skirt ' + suffix, y, 0, center - 10, 14, disc(27), steel, 0, piston)
      out('wrist' + suffix, 'Wrist pin ' + suffix, wx, Z + wz, -y - 15, 30, disc(6), gold, 0.35)
      stage = 'crank'
    }
    if (j < 3) out('main' + k, 'Main journal ' + k, 0, Z, -station - 29, 15, disc(13), silver, 0.35)
  }
  out('snout', 'Crankshaft nose', 0, Z, 78.5, 34, disc(13), silver, 0.5)
  out('tail', 'Flywheel shaft', 0, Z, -106, 27.5, disc(13), silver, 0.5)

  stage = 'case'
  const shoulder = 25 / R
  const bottom = Z - 24,
    apex = Z + shoulder
  const block = out(
    'case',
    'Crankcase',
    0,
    (bottom + apex) / 2,
    -92,
    184,
    poly([
      [-30, bottom],
      [30, bottom],
      [34, bottom + 4],
      [34, apex - 34],
      [0, apex],
      [-34, apex - 34],
      [-34, bottom + 4],
    ]),
    steel,
  )
  out('tunnel', 'Crankshaft tunnel', 0, Z, -93, 186, disc(42), steel, 0, block)
  for (const s of [-1, 1])
    for (const [j, station] of stations.entries()) {
      const key = (s > 0 ? 'A' : 'B') + (j + 1)
      along(s, 'pass' + key, 'Rod clearance ' + key, station + s * 4.5, 0, 12, 15, disc(30), steel, 0, block)
    }
  stage = 'sump'
  part('rail', 'Sump flange', flat, 0, 0, 9, 3, rect(69, 186, 6), silver, 0.65)
  part('sump', 'Oil pan', flat, 0, 0, 0, 9, rect(58, 178, 8), ink, 2)
  for (let j = -2; j <= 2; j++)
    part('rib' + j, 'Sump rib ' + (3 + j), flat, 0, 31 * j, -1, 1, rect(46, 4, 1), steel, 0.3)
  stage = 'flywheel'
  out('flywheel', 'Flywheel', 0, Z, -102, 9, disc(62), ink, 1)
  out('rim', 'Flywheel ring', 0, Z, -105, 3, disc(57), silver, 0.6)
  out('rear', 'Rear hub', 0, Z, -108, 3, disc(25), steel, 0.55)

  for (const s of [-1, 1]) {
    const side = s > 0 ? 'A' : 'B'
    const y = s * 4.5
    stage = 'bank' + side
    const bank = along(s, 'bank' + side, 'Cylinder bank ' + side, y, 0, 25, 56, rect(174, 46, 3), steel, 0.75)
    for (const [j, station] of stations.entries()) {
      const key = side + (j + 1)
      const boreCut = along(
        s,
        'bore' + key,
        'Cylinder bore ' + key,
        station + y,
        0,
        24,
        58,
        disc(bore),
        silver,
        0,
        bank,
      )
      link(boreCut, 'w', 'Bore')
    }
    for (let i = 0; i < 5; i++)
      along(
        s,
        'gusset' + side + i,
        'Block rib ' + side + (i + 1),
        y + (i - 2) * 41,
        -24,
        30,
        48,
        rect(4, 2, 0.5),
        silver,
        0.35,
      )
    stage = 'head' + side
    along(s, 'gasket' + side, 'Head gasket ' + side, y, 0, 81, 2, rect(177, 49, 5), black, 0.35)
    along(s, 'head' + side, 'Cylinder head ' + side, y, 0, 83, 13, rect(179, 52, 5), silver, 1)
    along(s, 'lip' + side, 'Cover seal ' + side, y, 0, 96, 2.5, rect(176, 49, 7), ink, 0.35)
    stage = 'cover' + side
    along(s, 'cover' + side, 'Cam cover ' + side, y, 0, 98.5, 15, rect(171, 45, 8), red, 3)
    for (let j = -2; j <= 2; j++) {
      const f = along(
        s,
        'fin' + side + (j + 2),
        'Cooling fin ' + side + (j + 3),
        y,
        j * 5,
        113.5,
        2.5,
        rect(143 - 4 * Math.abs(j), 2.4, 1.2),
        light,
        0.4,
      )
      link(f, 'h', 'FinHeight')
    }
    for (let i = 0; i < 4; i++)
      for (const t of [-16, 16])
        along(
          s,
          'bolt' + side + i + (t < 0 ? 'l' : 'r'),
          'Cover bolt ' + side + (i * 2 + (t < 0 ? 1 : 2)),
          y + (i - 1.5) * 49,
          t,
          113.5,
          2.2,
          hex(4.8),
          ink,
        )

    // Bent headers use an exact revolution tangent to the two straight runs.
    for (const [j, station] of stations.entries()) {
      const key = side + (j + 1),
        q = station + y
      stage = 'exhaust' + key
      const from = [s * (89.5 + 26) * R, q, Z + (89.5 - 26) * R]
      const plane = s > 0 ? '@0,135' : '@180,135'
      const [u, v, level] = toPlane(plane, from)
      part('port' + key, 'Exhaust flange ' + key, plane, u, v, level, 3, rect(25, 12, 3), ink, 0.45)
      part('neck' + key, 'Exhaust neck ' + key, plane, u, v, level + 3, 11, disc(11.6), copper)
      const ax = Math.abs(from[0]) + 14 * R + 16 * (1 - R),
        az = from[2] - 30 * R
      part(
        'elbow' + key,
        'Header bend ' + key,
        '@-90,180',
        s * ax,
        -q,
        -az,
        11.6,
        { ...disc(11.6), rotation: s > 0 ? 0 : 180, revolve: { offset: 10.2, angle: 45 } },
        copper,
      )
      part('header' + key, 'Header pipe ' + key, flat, s * ax, q, 33, az - 33, disc(11.6), copper)
      part('collar' + key, 'Header clamp ' + key, flat, s * ax, q, 41, 3, disc(13.5), silver, 0.3)
      stage = 'intake' + key
      const ix = s * 18
      const bottom = Z + (89.5 + 26) * R
      const high = Z + 89.5 / R - 18
      const [a, b, l] = toPlane(bankFrame(-s), [s * (89.5 - 26) * R, q, bottom])
      part('runner' + key, 'Intake runner ' + key, bankFrame(-s), a, b, l, 37.5, disc(16), silver, 0.5)
      part('foot' + key, 'Throttle base ' + key, flat, ix, q, high - 6, 9, disc(21), ink, 0.9)
      // Hollow, flared trumpet profile revolved around its vertical centerline.
      const contour = [
        [7, 0],
        [9, 0],
        [9, 9],
        [10, 13],
        [12.5, 17],
        [15, 18.5],
        [15, 20],
        [14, 20.8],
        [12, 20.8],
        [9.8, 18],
        [7, 11],
      ]
      out(
        'bell' + key,
        'Intake trumpet ' + key,
        ix + 11,
        high + 13.4,
        -q,
        8,
        { ...poly(contour), revolve: { angle: 360, offset: 7 } },
        light,
      )
      part('throttle' + key, 'Throttle plate ' + key, flat, ix, q, high + 3, 1, disc(13.7), black)
      part('band' + key, 'Intake band ' + key, flat, ix, q, high + 5, 3.5, disc(20), gold, 0.4)
    }
    stage = 'collector' + side
    const cx = s * ((89.5 + 26) * R + 14 * R + 16 * (1 - R))
    const manifold = out('collector' + side, 'Collector ' + side, cx, 32, -108, 184, disc(19), steel, 0.85)
    out('collectorBore' + side, 'Tailpipe bore ' + side, cx, 32, -110, 184, disc(14), steel, 0, manifold)
    out('outlet' + side, 'Exhaust trim ' + side, cx, 32, -106, 6, disc(21), silver, 0.6)
  }

  stage = 'drive'
  out('timing', 'Timing cover', 0, 55, 92, 6, rect(54, 76, 12), ink, 2)
  out('brace', 'Accessory bracket', 0, 75, 97, 3, rect(128, 17, 7), steel, 0.65)
  // Closed belt outline follows tangent segments around three pulley centers.
  const centers = [
    [0, Z],
    [51, 75],
    [-51, 75],
  ]
  function beltProfile(r) {
    const path = []
    const angle = Math.atan2(-51, 39)
    for (const [i, cent] of centers.entries()) {
      const start = [-Math.PI - angle, angle, Math.PI / 2][i]
      const end = [angle, Math.PI / 2, Math.PI - angle][i]
      for (let j = 0; j <= 15; j++) {
        const t = start + ((end - start) * j) / 15
        path.push([cent[0] + r * Math.cos(t), cent[1] + r * Math.sin(t)])
      }
    }
    const p = poly(path)
    return [p, Math.min(...path.map((p) => p[1])) + p.d / 2]
  }
  const [outer, outerZ] = beltProfile(16),
    [inner, innerZ] = beltProfile(13.6)
  const belt = out('belt', 'Drive belt', 0, outerZ, 103, 8, outer, black)
  out('beltCut', 'Belt opening', 0, innerZ, 102, 10, inner, black, 0, belt)
  for (const [i, [x, z]] of centers.entries()) {
    const name = ['Crank', 'Right cam', 'Left cam'][i]
    stage = 'pulley' + i
    out('bearing' + i, name + ' bearing', x, z, 100, 3, disc(23), steel, 0.4)
    out('pulley' + i, name + ' pulley', x, z, 102, 11, disc(27), ink, 0.6)
    const hub = out('wheel' + i, name + ' face', x, z, 113, 2, disc(25), silver, 0.35)
    for (let j = 0; j < 6; j++) {
      const a = (j * Math.PI) / 3
      out(
        'vent' + i + j,
        name + ' port ' + (j + 1),
        x + 8.4 * Math.cos(a),
        z + 8.4 * Math.sin(a),
        112,
        4,
        disc(4.5),
        ink,
        0,
        hub,
      )
    }
    out('nut' + i, name + ' fastener', x, z, 115, 3, hex(9), gold)
  }
  stage = 'badge'
  out('plaque', 'Timing badge', 0, 73, 100, 2, rect(28, 15, 3), red, 0.7)
  out(
    'letterV',
    'V emblem',
    -5.5,
    73,
    102,
    1,
    poly([
      [-5, 5],
      [-2.5, 5],
      [0, -2.6],
      [2.5, 5],
      [5, 5],
      [1.6, -5],
      [-1.6, -5],
    ]),
    light,
  )
  const eight = out('eight', '8 emblem', 5, 73, 102, 1, rect(8, 10, 2.8), light)
  for (const i of [-1, 1])
    out(
      'aperture' + i,
      'Badge opening ' + (i < 0 ? 1 : 2),
      5,
      73 + i * 2.25,
      101,
      3,
      rect(4, 2.7, 1),
      light,
      0,
      eight,
    )
  return {
    drawing: { name: 'V8 engine', features, combines: [], parameters: { variables, links }, selected: '' },
    groups,
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { drawing, groups } = engine()
  const json = JSON.stringify(drawing, null, 2) + '\n'
  const project = readDrawing(JSON.parse(json))
  await initKernel()
  const parts = buildSolids(expand(project.features), [])
  assert.equal(parts.length, drawing.features.filter((f) => f.op === 'new').length)
  assert(parts.every((p) => p.volume > 0))
  console.log(
    parts.length,
    'solids',
    drawing.features.length,
    'features',
    parts.reduce((n, p) => n + p.positions.length / 9, 0),
    'triangles',
  )
  writeFileSync(new URL('./files/10-V8.planetopart', import.meta.url), json)
  const dir = process.argv[2]
  if (dir) {
    mkdirSync(dir, { recursive: true })
    const data = [],
      index = []
    for (const p of parts) {
      const f = project.features.find((f) => f.id === p.id)
      index.push({
        id: p.id,
        name: f.name,
        color: f.color,
        group: groups[p.id],
        count: p.positions.length / 3,
      })
      data.push(
        Buffer.from(Float32Array.from(p.positions).buffer),
        Buffer.from(Float32Array.from(p.normals).buffer),
      )
    }
    writeFileSync(join(dir, 'parts.json'), JSON.stringify(index))
    writeFileSync(join(dir, 'parts.bin'), Buffer.concat(data))
    const blob = await exportSTEP(project.features)
    writeFileSync(join(dir, 'V8-engine.step'), Buffer.from(await blob.arrayBuffer()))
    console.log('STEP validated', blob.size)
  }
}
