// PlaneToPart open-heart wristwatch. Millimetres, dial up, 12 o'clock along +Y.
// Run node examples/watch.mjs [mesh folder] [optional STEP file] from app/.
import { base, constrain, expand, readDrawing } from '../src/model.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { defaultGear, gearPlan } from '../src/gearPart.ts'
import { exportSTEP } from '../src/step.ts'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'

const rose = '#e3a572',
  bronze = '#ad6240',
  gold = '#ffcf89',
  brass = '#e3ac44',
  blue = '#103e57',
  navy = '#092238',
  hide = '#131e32',
  thread = '#bf9471',
  lume = '#eaf4df',
  flame = '#fa592c',
  ruby = '#bb1743',
  steel = '#92abbc',
  ink = '#142333'
const { sin, cos, PI, hypot } = Math
const rad = PI / 180
const disc = (w) => ({ shape: 'circle', w, d: w })
const rect = (w, d, radius = 0, rotation = 0) => ({ shape: 'rect', w, d, radius, rotation })
const steps = (n, fn) => Array.from({ length: n }, (_, i) => fn(i))
function polygon(points) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  const w = Math.max(...xs) - Math.min(...xs),
    d = Math.max(...ys) - Math.min(...ys)
  const x = Math.min(...xs) + w / 2,
    y = Math.min(...ys) + d / 2
  return { shape: 'polygon', w, d, x, y, points: points.map(([u, v]) => [(u - x) / w, (v - y) / d]) }
}
export function watch() {
  const features = [],
    groups = {},
    links = []
  const variables = [
    { name: 'Window', formula: '10.6 mm' },
    { name: 'IndexWidth', formula: '1.05 mm' },
  ]
  let stage = 'case'
  function part(id, name, x, y, z, h, p, color, size = 0, owner, plane = 'xy') {
    const f = constrain({
      ...base,
      radius: 0,
      ...p,
      x,
      y,
      z,
      h,
      plane,
      color,
      size,
      id,
      name,
      body: owner?.id ?? id,
      op: owner ? 'cut' : 'new',
    })
    groups[id] = stage
    features.push(f)
    return f
  }
  function profile(id, name, z, h, points, c, owner) {
    const p = polygon(points)
    return part(id, name, p.x, p.y, z, h, p, c, 0, owner)
  }
  function cut(body, id, name, x, y, p) {
    return part(id, name, x, y, body.z - 0.1, body.h + 0.2, p, body.color, 0, body, body.plane)
  }
  function ring(id, name, x, y, z, h, outer, inner, c, b = 0, rotation = 0) {
    const p = part(id, name, x, y, z, h, { ...disc(outer), rotation }, c, b)
    cut(p, id + 'Bore', name + ' opening', x, y, { ...disc(inner), rotation })
    return p
  }
  function link(f, field, formula) {
    links.push({ target: 'part:' + f.id + ':' + field, formula })
  }
  // The cut in the case is a through cut. Keep the back and the plate separate.
  part('back', 'Case back', 0, 0, 0, 1.15, disc(39.6), bronze, 0.38)
  const middle = ring('case', 'Case middle', 0, 0, 1.15, 6.5, 42, 36, rose, 0.55)
  part('stemBore', 'Crown seat', 0, 4.52, 20.68, 0.6, disc(3.6), rose, 0, middle, 'yz')
  part('plateBase', 'Movement plate', 0, 0, 1.15, 2.9, disc(35.8), ink, 0.22)
  stage = 'lugs'
  for (const s of [-1, 1])
    for (const t of [-1, 1]) {
      const key = (s > 0 ? 'R' : 'L') + (t > 0 ? 'Top' : 'Bottom')
      const side = (t > 0 ? 'Upper' : 'Lower') + (s > 0 ? ' right' : ' left')
      const arc = steps(17, (i) => {
        const a = (39 + (21.9 * i) / 16) * rad
        return [21.004 * cos(a), 21.004 * sin(a)]
      })
      const pts = [
        ...arc,
        [10.22, 24.45],
        [10.5, 24.85],
        [12.7, 24.85],
        [13.12, 24.51],
        [14.1, 19.6],
        [15.1, 16.14],
      ]
      const lug = profile(
        'lug' + key,
        side + ' lug',
        1.95,
        5.1,
        pts.map(([x, y]) => [s * x, t * y]),
        rose,
      )
      part(
        'lugHole' + key,
        side + ' spring bar bore',
        t * 23,
        4.5,
        s > 0 ? 9.9 : -14.3,
        4.4,
        disc(1.3),
        rose,
        0,
        lug,
        'yz',
      )
      part(
        'lugFacet' + key,
        side + ' pin end',
        t * 23,
        4.5,
        s > 0 ? 10.3 : -13.14,
        2.84,
        disc(1.19),
        bronze,
        0.14,
        undefined,
        'yz',
      )
    }
  stage = 'train'
  const cx = -1.02,
    cy = -7.25
  const plan = gearPlan({
    ...defaultGear,
    module: 0.26,
    teeth: 20,
    driven: 12,
    backlash: 0.025,
    bore: 0,
    drivenBore: 0,
    width: 0.52,
  })
  for (const [i, g] of plan.features.entries()) {
    const x = cx + g.x,
      y = cy
    const wheel = part(
      'wheel' + i,
      i ? '12-tooth pinion' : '20-tooth wheel',
      x,
      y,
      4.05,
      0.52,
      g,
      i ? rose : brass,
    )
    cut(wheel, 'pivotBore' + i, 'Wheel pivot ' + (i + 1), x, y, disc(i ? 0.56 : 0.7))
    cut(wheel, 'wheelPorts' + i, 'Wheel openings ' + (i + 1), x, y, {
      ...disc(i ? 0.52 : 1.3),
      pattern: { count: i ? 6 : 5, diameter: i ? 1.57 : 2.85 },
      drill: { style: 'plain', head: 2, depth: 0.25, angle: 90, side: 1 },
    })
    part('shaft' + i, 'Wheel arbor ' + (i + 1), x, y, 4.05, 0.64, disc(i ? 0.52 : 0.66), steel, 0.07)
    part('collet' + i, 'Pivot collar ' + (i + 1), x, y, 4.69, 0.25, disc(i ? 1 : 1.28), gold, 0.05)
    part('jewel' + i, 'Pivot jewel ' + (i + 1), x, y, 4.94, 0.24, disc(i ? 0.66 : 0.8), ruby, 0.09)
  }
  stage = 'balance'
  // The visible assembly is a static study, with a separate hairspring under the bridge.
  const spiral = (r) =>
    steps(121, (i) => {
      const a = rad * (40 + 8.25 * i),
        d = r + i * 0.014
      return [cx + d * cos(a), cy + d * sin(a)]
    })
  profile('spring', 'Hairspring', 5.22, 0.16, [...spiral(0.72), ...spiral(0.84).reverse()], steel)
  ring('balance', 'Balance rim', cx, cy, 5.4, 0.42, 7.42, 6.43, gold, 0.09)
  for (const i of [0, 1, 2]) {
    const a = (i * 120 + 32) * rad
    part(
      'balanceSpoke' + i,
      'Balance spoke ' + (i + 1),
      cx + 1.895 * cos(a),
      cy + 1.895 * sin(a),
      5.4,
      0.42,
      rect(2.627, 0.32, 0.08, a / rad),
      brass,
      0.047,
    )
  }
  part('staff', 'Balance staff', cx, cy, 5.18, 0.68, disc(1.16), steel, 0.065)
  profile(
    'bridge',
    'Balance bridge',
    5.86,
    0.67,
    [
      [cx - 0.38, cy + 0.61],
      [-5.2, -5.58],
      [-7, -5.3],
      [-7, -8.26],
      [-5.45, -8.23],
      [cx - 0.2, cy - 0.83],
      [cx + 0.53, cy - 0.45],
      [cx + 0.62, cy + 0.39],
    ],
    steel,
  )
  part('chaton', 'Gold jewel setting', cx, cy, 6.53, 0.46, disc(1.79), gold, 0.11)
  part('capstone', 'Ruby capstone', cx, cy, 6.99, 0.24, disc(1.06), ruby, 0.1)
  const screw = part('bridgeScrew', 'Bridge screw', -4, -7.02, 6.53, 0.28, disc(1.09), navy, 0.065)
  part('screwSlot', 'Screwdriver slot', -4, -7.02, 6.68, 0.2, rect(1.15, 0.15, 0, 32), navy, 0, screw)
  stage = 'dial'
  const dial = part('dial', 'Ocean blue dial', 0, 0, 6.6, 1.05, disc(35.8), blue, 0.09)
  cut(dial, 'handHole', 'Hand stack opening', 0, 0, disc(1.24))
  link(cut(dial, 'window', 'Open heart', 0, cy, disc(10.6)), 'w', 'Window')
  const rim = ring('windowRim', 'Window setting', 0, cy, 7.65, 0.24, 11.55, 10.6, rose, 0.09)
  link(rim, 'w', 'Window + 0.95 mm')
  link(features.at(-1), 'w', 'Window')
  const wire = ring('windowWire', 'Bright inner edge', 0, cy, 7.89, 0.1, 10.94, 10.6, gold, 0.038)
  link(wire, 'w', 'Window + 0.34 mm')
  link(features.at(-1), 'w', 'Window')
  stage = 'track'
  ring('chapter', 'Minute track', 0, 0, 7.65, 0.28, 35.8, 32.42, navy, 0.06)
  ring('rail', 'Gilt minute rail', 0, 0, 7.65, 0.19, 32.42, 32.12, gold, 0.04)
  for (let i = 0; i < 60; i++) {
    const a = i * 6 * rad,
      major = i % 5 === 0
    part(
      'tick' + i,
      'Minute ' + (i || 60),
      16.97 * sin(a),
      16.97 * cos(a),
      7.93,
      0.12,
      rect(major ? 0.34 : 0.15, major ? 1.06 : 0.58, 0.035, -i * 6),
      major ? gold : lume,
      0.026,
    )
  }
  stage = 'markers'
  for (let i = 1; i <= 12; i++) {
    const a = i * 30 * rad,
      len = i === 6 ? 1.94 : i % 3 === 0 ? 3.74 : 3.08,
      r = 15.75 - len / 2
    for (const offset of i === 12 ? [-0.73, 0.73] : [0]) {
      const x = r * sin(a) + offset,
        y = r * cos(a),
        key = i + (offset < 0 ? 'a' : offset > 0 ? 'b' : '')
      const marker = part(
        'bar' + key,
        'Hour index ' + key,
        x,
        y,
        7.65,
        0.46,
        rect(1.05, len, 0.09, -i * 30),
        gold,
        0.115,
      )
      const insert = part(
        'lume' + key,
        'Luminous inlay ' + key,
        x,
        y,
        8.11,
        0.11,
        rect(0.57, len - 0.59, 0.06, -i * 30),
        lume,
        0.036,
      )
      link(marker, 'w', 'IndexWidth')
      link(insert, 'w', 'IndexWidth - 0.48 mm')
    }
  }
  // A small applied emblem drawn as three stacked planes.
  profile(
    'diamond',
    'Dial emblem',
    7.65,
    0.27,
    [
      [-2.2, 9.65],
      [0, 10.76],
      [2.2, 9.65],
      [0, 8.54],
    ],
    gold,
  )
  for (const i of [0, 1])
    profile(
      'chevron' + i,
      'Emblem layer ' + (i + 1),
      7.65,
      0.24,
      [
        [-2, 9.16],
        [0, 8.16],
        [2, 9.16],
        [2, 8.59],
        [0, 7.59],
        [-2, 8.59],
      ].map(([x, y]) => [x, y - i * 0.93]),
      rose,
    )
  stage = 'hands'
  part('post', 'Central arbor', 0, 0, 4.05, 4.24, disc(1.15), steel, 0.08)
  function hand(id, label, angle, z, len, w) {
    const a = angle * rad
    const turn = (pts) => pts.map(([x, y]) => [x * cos(a) + y * sin(a), -x * sin(a) + y * cos(a)])
    const points = [
      [-0.32 * w, -1.22],
      [-w * 0.52, len * 0.6],
      [-w * 0.37, len * 0.87],
      [0, len],
      [w * 0.37, len * 0.87],
      [w * 0.52, len * 0.6],
      [0.32 * w, -1.22],
    ]
    profile(id, label, z, 0.29, turn(points), gold)
    profile(
      id + 'Fill',
      label + ' lume',
      z + 0.29,
      0.11,
      turn([
        [-w * 0.16, 2],
        [-w * 0.29, len * 0.6],
        [0, len * 0.92],
        [w * 0.29, len * 0.6],
        [w * 0.16, 2],
      ]),
      lume,
    )
  }
  // Clockwise from twelve, with all three hands at 10:08:42.
  const seconds = 42,
    minutes = 8 + seconds / 60
  hand('hour', 'Hour hand', (10 + minutes / 60) * 30, 8.29, 10.75, 1.93)
  hand('minute', 'Minute hand', minutes * 6, 8.71, 14.94, 1.42)
  const sec = seconds * 6
  const vector = (r) => [r * sin(sec * rad), r * cos(sec * rad)]
  part('seconds', 'Sweep seconds', ...vector(6.14), 9.16, 0.18, rect(0.21, 20.82, 0.085, -sec), flame, 0.04)
  // Keep the tangency in the hand’s own rotated frame to avoid rounding the center.
  ring('counter', 'Seconds counterweight', ...vector(-5.085), 9.16, 0.18, 1.63, 0.95, flame, 0.045, -sec)
  part('pivot', 'Central pin cap', 0, 0, 9.34, 0.34, disc(2.14), rose, 0.12)
  part('pivotDot', 'Pinion button', 0, 0, 9.68, 0.19, disc(1.07), navy, 0.07)
  part('pin', 'Seconds pin', 0, 0, 9.87, 0.11, disc(0.51), gold, 0.035)
  stage = 'bezel'
  ring('bezelSeat', 'Bezel seat', 0, 0, 7.65, 0.51, 40.85, 35.81, bronze, 0.1)
  ring('rehaut', 'Inner bevel', 0, 0, 8.16, 0.73, 39.78, 36.05, gold, 0.24)
  ring('bezel', 'Polished bezel', 0, 0, 8.89, 1.81, 40.66, 36.42, rose, 0.76)
  ring('rimLight', 'Bezel highlight', 0, 0, 10.7, 0.13, 37.14, 36.42, gold, 0.047)
  stage = 'crown'
  const stem = (id, label, x, len, p, c, b = 0) => part(id, label, 0, 4.52, x, len, p, c, b, undefined, 'yz')
  stem('stem', 'Stem tube', 20.68, 1.17, disc(3.49), bronze, 0.15)
  stem('collar', 'Crown shoulder', 21.85, 0.52, disc(5.5), gold, 0.12)
  const flutes = steps(30, (i) =>
    [
      [-0.37, 2.91],
      [-0.21, 3.22],
      [0.21, 3.22],
      [0.37, 2.91],
    ].map(([a, r]) => {
      const ang = ((a + i) * 2 * PI) / 30
      return [r * cos(ang), r * sin(ang)]
    }),
  ).flat()
  stem('crown', 'Fluted crown', 22.37, 2.26, polygon(flutes), rose)
  stem('crownLip', 'Crown rim', 24.63, 0.54, disc(5.82), gold, 0.21)
  stem('cabochon', 'Crown cabochon', 25.17, 0.58, disc(4.31), blue, 0.26)
  stage = 'band'
  for (const t of [-1, 1]) {
    const key = t === 1 ? 'North' : 'South'
    const end = t === 1 ? 'Upper' : 'Lower'
    const shape = (pts) => pts.map(([x, y]) => [x, y * t])
    const strap = profile(
      'strap' + key,
      end + ' strap',
      2.7,
      3.6,
      shape([
        [-9.75, 21.5],
        [-10, 21.9],
        [-10, 24.6],
        [-9, 58],
        [9, 58],
        [10, 24.6],
        [10, 21.9],
        [9.75, 21.5],
      ]),
      hide,
    )
    part(
      'springbar' + key,
      end + ' spring bar',
      t * 23,
      4.5,
      -10.3,
      20.6,
      disc(1.15),
      steel,
      0.07,
      undefined,
      'yz',
    )
    part('strapHole' + key, end + ' pin channel', t * 23, 4.5, -10.6, 21.2, disc(1.3), hide, 0, strap, 'yz')
    const pad = profile(
      'pad' + key,
      end + ' strap padding',
      6.3,
      0.69,
      shape([
        [-7.25, 22.38],
        [-8, 23.43],
        [-7, 58],
        [7, 58],
        [8, 23.43],
        [7.25, 22.38],
      ]),
      hide,
    )
    if (t < 0)
      for (let i = 0; i < 3; i++)
        for (const p of [strap, pad]) {
          cut(p, p.id + 'Eye' + i, 'Strap hole ' + (i + 1), 0, -39 - i * 7, disc(2.44))
        }
    for (const s of [-1, 1])
      for (let i = 0; i < 13; i++) {
        const y = 23.44 + i * 2.75,
          x = s * (9.02 - (y - 24) * 0.0297)
        part(
          'stitch' + key + (s > 0 ? 'R' : 'L') + i,
          'Saddle stitch ' + key + ' ' + (s > 0 ? 'R' : 'L') + (i + 1),
          x,
          t * y,
          6.3,
          0.17,
          rect(0.29, 1.92, 0.14, s * t * 4.1),
          thread,
          0.058,
        )
      }
  }
  return {
    drawing: {
      name: 'Mechanical wristwatch',
      features,
      combines: [],
      parameters: { variables, links },
      selected: '',
    },
    groups,
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { drawing, groups } = watch()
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
  console.log(Object.fromEntries(Object.entries(groups).map(([k, v]) => [v, k])))
  writeFileSync(new URL('./files/11-Watch.planetopart', import.meta.url), json)
  const dir = process.argv[2]
  if (dir) {
    mkdirSync(dir, { recursive: true })
    const data = [],
      index = []
    for (const p of parts) {
      const f = project.features.find((f) => f.id === p.id)
      index.push({ id: p.id, name: f.name, color: f.color, group: groups[p.id], count: p.positions.length / 3 })
      data.push(
        Buffer.from(Float32Array.from(p.positions).buffer),
        Buffer.from(Float32Array.from(p.normals).buffer),
      )
    }
    writeFileSync(join(dir, 'parts.json'), JSON.stringify(index))
    writeFileSync(join(dir, 'parts.bin'), Buffer.concat(data))
  }
  if (process.argv[3]) {
    const blob = await exportSTEP(project.features)
    writeFileSync(process.argv[3], Buffer.from(await blob.arrayBuffer()))
    console.log('STEP validated', blob.size)
  }
}
