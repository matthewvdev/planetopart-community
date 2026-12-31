import { test } from 'node:test'
import assert from 'node:assert/strict'
import { measureVolume, importSTEP } from 'replicad'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { edgeModel, exportSTEP, sourceBlob } from '../src/step.ts'
import {
  base,
  constrain,
  expand,
  modify,
  readDrawing,
  sample,
  type Drawing,
  type Feature,
} from '../src/model.ts'
import { attachedChanges } from '../src/attachments.ts'
import {
  faceAt,
  faceName,
  faceOf,
  facing,
  follow,
  onFace,
  pullFrom,
  resize,
  sizeAfter,
  type Face,
} from '../src/faces.ts'
import { commitEdges, encodeBytes, place } from '../src/edgeFinish.ts'
import type { FaceOperation } from '../src/faceOperation.ts'
import { transformBodies } from '../src/transform.ts'
import { circularPattern, mirror } from '../src/patterns.ts'
import { startHoles, holePlan, checkHoles, placeCenter, circleMode } from '../src/holes.ts'
import { RecessWarning } from '../src/drillCheck.ts'
import {
  along,
  carry,
  cross,
  dot,
  frameOf,
  isMain,
  motionAround,
  motionBetween,
  move,
  opposite,
  planeFacing,
  planeName,
  planeOf,
  placeAt,
  placeBetween,
  placeThrough,
  placeTilted,
  toPlane,
  toWorld,
  turnOf,
  validPlane,
  viewOf,
  type Motion,
  type Plane,
  type Vec3,
} from '../src/planes.ts'

await initKernel()
let seed = 1
const rnd = (from = 0, to = 1) => {
  seed = (Math.imul(seed, 48271) >>> 0) % 0x7fffffff
  return from + ((to - from) * seed) / 0x7fffffff
}
const near = (a: number, b: number, tol: number, why = '') =>
  assert.ok(Math.abs(a - b) <= tol, `${why} ${a} should be ${b}`)
const same = (a: ArrayLike<number>, b: ArrayLike<number>, tol: number, why = '') => {
  assert.equal(a.length, b.length)
  for (let i = 0; i < a.length; i++) near(a[i], b[i], tol, why)
}
const anywhere = (): Vec3 => {
  for (;;) {
    const v: Vec3 = [rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)],
      n = Math.hypot(...v)
    if (n > 0.1 && n < 1) return [v[0] / n, v[1] / n, v[2] / n]
  }
}
const part = (id: string, p: Partial<Feature> = {}): Feature =>
  constrain({ ...base, id, body: id, name: id, w: 40, d: 30, h: 20, radius: 0, size: 0, rim: 'top', ...p })
const build = (fs: Feature[]) => buildSolids(expand(fs)).map((m) => ({ ...m }))
/** Volume, and how many separate skins there are. A wall without thickness inside would be one more. */
function measure(fs: Feature[]) {
  let volume = 0
  const root = new Map<string, string>()
  const find = (k: string) => {
    while (root.get(k) !== k) k = root.get(k)!
    return k
  }
  for (const { positions: p } of build(fs))
    for (let i = 0; i < p.length; i += 9) {
      const [a, b, c] = [0, 3, 6].map((j): Vec3 => [p[i + j], p[i + j + 1], p[i + j + 2]])
      volume += dot(a, cross(b, c)) / 6
      const keys = [a, b, c].map((v) => v.map((n) => Math.round(n * 2000)).join())
      for (const k of keys) if (!root.has(k)) root.set(k, k)
      root.set(find(keys[0]), find(keys[1]))
      root.set(find(keys[1]), find(keys[2]))
    }
  return { volume, skins: [...root.keys()].filter((k) => root.get(k) === k).length }
}
/** Shoot at the finished part and say which face of which feature is hit first. */
function click(fs: Feature[], from: Vec3, dir: Vec3) {
  let best = Infinity,
    hit: { owner: string; point: Vec3; normal: Vec3 } | undefined
  for (const { positions: p, owners } of build(fs))
    for (let i = 0; i < p.length; i += 9) {
      const [a, b, c] = [0, 3, 6].map((j): Vec3 => [p[i + j], p[i + j + 1], p[i + j + 2]]),
        u = [0, 1, 2].map((k) => b[k] - a[k]) as Vec3,
        v = [0, 1, 2].map((k) => c[k] - a[k]) as Vec3,
        n = cross(u, v),
        l = Math.hypot(...n),
        facingRay = dot(n, dir)
      if (facingRay > -1e-9 * l) continue
      const t = dot(n, [0, 1, 2].map((k) => a[k] - from[k]) as Vec3) / facingRay
      if (t < 0 || t >= best) continue
      const at = [0, 1, 2].map((k) => from[k] + t * dir[k]) as Vec3
      const inside = [
        [a, b],
        [b, c],
        [c, a],
      ].every(
        ([s, e]) =>
          dot(
            n,
            cross([0, 1, 2].map((k) => e[k] - s[k]) as Vec3, [0, 1, 2].map((k) => at[k] - s[k]) as Vec3),
          ) >=
          -1e-6 * l,
      )
      if (inside) {
        best = t
        hit = { owner: owners[i / 9], point: at, normal: [n[0] / l, n[1] / l, n[2] / l] }
      }
    }
  return hit && { ...hit, face: faceAt(fs, hit.owner, hit.point, hit.normal) }
}
/** Something drawn on a face, pulled out or pushed in. */
const drawOn = (
  fs: Feature[],
  face: Face,
  amount: number,
  p: Partial<Feature> = {},
  id = 'new' + fs.length,
): Feature[] => {
  const owner = fs.find((f) => f.id === face.of.split('~')[0])!
  return [
    ...fs,
    constrain({
      ...base,
      shape: 'circle',
      w: 8,
      d: 8,
      radius: 0,
      size: 0,
      rim: 'top',
      rotation: 0,
      x: face.center[0],
      y: face.center[1],
      ...p,
      ...onFace(face),
      ...pullFrom(face, amount),
      id,
      name: id,
      body: owner.body,
    }),
  ]
}
/** 64 corners per quarter turn at most, so a drawn circle is a little smaller than a true one. */
const round = (d: number, h: number) =>
  [(Math.PI * d * d * h) / 4, ((Math.PI * d * d * h) / 4) * 0.012] as const
const doc = (features: Feature[], more: Partial<Drawing> = {}): Drawing => ({
  ...sample(),
  features,
  combines: undefined,
  selected: features[0].id,
  ...more,
})
const change = (d: Drawing, features: Feature[]) => ({ ...d, ...attachedChanges(d, { features }) })
const stepVolume = async (fs: Feature[], d?: Drawing) => {
  const shape = await importSTEP(await exportSTEP(fs, d?.combines))
  try {
    return measureVolume(shape)
  } finally {
    shape.delete()
  }
}
/** How far a mesh reaches in many directions. Two that agree everywhere have the same outside and place. */
const ways = Array.from({ length: 60 }, anywhere)
const extent = (fs: Feature[], m?: Motion) =>
  ways.map((way) => {
    let far = -Infinity
    for (const { positions: p } of build(fs))
      for (let i = 0; i < p.length; i += 3) {
        const at: Vec3 = [p[i], p[i + 1], p[i + 2]]
        far = Math.max(far, dot(way, m ? move(m, at) : at))
      }
    return far
  })

test('every plane is a right-handed frame with a level x, and the three main ones are what they were', () => {
  const old = {
    xy: ([x, y, z]: Vec3) => [x, y, z],
    xz: ([x, y, z]: Vec3) => [x, -z, y],
    yz: ([x, y, z]: Vec3) => [z, x, y],
  }
  for (const plane of ['xy', 'xz', 'yz'] as const) {
    assert.deepEqual(toWorld(plane, [1, 2, 3]), old[plane]([1, 2, 3]))
    assert.deepEqual(toPlane(plane, toWorld(plane, [1, 2, 3])), [1, 2, 3])
    assert.equal(planeFacing(frameOf(plane).z), plane)
    assert.equal(opposite(opposite(plane)), plane)
    assert.deepEqual(planeOf(frameOf(plane).z), { plane, side: 1 })
    assert.deepEqual(planeOf(frameOf(opposite(plane)).z), { plane, side: -1 })
  }
  for (let i = 0; i < 5000; i++) {
    const out = anywhere(),
      plane = planeFacing(out),
      { x, y, z } = frameOf(plane)
    same(z, out, 2e-12, plane)
    for (const v of [x, y, z]) near(Math.hypot(...v), 1, 1e-15)
    same(cross(x, y), z, 1e-15)
    near(x[2], 0, 0)
    assert.ok(y[2] >= 0)
    assert.equal(planeFacing(z), plane)
    assert.ok(validPlane(plane), plane)
    assert.equal(opposite(opposite(plane)), plane)
    assert.equal(along(plane, opposite(plane)), -1)
    const p: Vec3 = [rnd(-9000, 9000), rnd(-9000, 9000), rnd(-9000, 9000)]
    same(toWorld(plane, toPlane(plane, p)), p, 2e-11)
    // Behind it x and the level change sign, y does not.
    const [u, v, w] = toPlane(plane, p)
    same(toPlane(opposite(plane), p), [-u, v, -w], 3e-8)
    // OpenCascade turns the same way.
    const { axis, degrees } = turnOf(plane)
    same(move(motionAround(axis, degrees), [1, 2, 3]), toWorld(plane, [1, 2, 3]), 1e-11)
  }
  for (const bad of [
    '',
    'zx',
    '@',
    '@1',
    '@1,2,3',
    '@200,45',
    '@10,190',
    '@0,90',
    '@-90,90',
    '@5,0',
    '@1e3,4',
    '@05,45',
    '@NaN,1',
    '__proto__',
    'toString',
    7,
    null,
    undefined,
    {},
  ])
    assert.equal(validPlane(bad), false, String(bad))
  assert.equal(planeName('@-60,90'), 'Turned 30°')
  assert.equal(planeName('@0,45'), 'Sloped 45°, turned 90°')
  assert.throws(() => planeFacing([0, 0, 0]))
})

test('the camera looks straight at a plane, from the side the material ends', () => {
  for (let i = 0; i < 500; i++) {
    const plane = planeFacing(anywhere()),
      side = i % 2 ? 1 : -1,
      [around, up] = viewOf(plane, side)
    // This is how the stage places its camera.
    const eye: Vec3 = [Math.sin(around) * Math.cos(up), -Math.cos(around) * Math.cos(up), Math.sin(up)],
      top: Vec3 = [-Math.sin(around) * Math.sin(up), Math.cos(around) * Math.sin(up), Math.cos(up)],
      { x, y, z } = frameOf(plane)
    same(
      eye,
      z.map((n) => n * side),
      1e-12,
    )
    same(top, y, 1e-9)
    same(
      cross(top, eye),
      x.map((n) => n * side),
      1e-9,
    )
  }
})

test('a part drawn on any plane is built there, by the display kernel and in STEP', async () => {
  for (let i = 0; i < 40; i++) {
    const plane = planeFacing(anywhere()),
      f = part('a', {
        plane,
        x: rnd(-80, 80),
        y: rnd(-80, 80),
        z: rnd(-80, 80),
        rotation: rnd(0, 360),
        w: rnd(10, 60),
        d: rnd(10, 60),
        h: rnd(5, 40),
      })
    const flat = part('b', { ...f, plane: 'xy' }),
      m = motionBetween({ x: 0, y: 0, z: 0, rotation: 0 }, { plane, x: 0, y: 0, z: 0, rotation: 0 })
    near(measure([f]).volume, f.w * f.d * f.h, 0.05)
    same(extent([f]), extent([{ ...flat, rotation: f.rotation, x: f.x, y: f.y, z: f.z }], m), 2e-5, plane)
    if (i < 6) near(await stepVolume([f]), f.w * f.d * f.h, 1e-4)
  }
})

test('every side of a turned part can be drawn on, pulled out and pushed in, without a skin left inside', () => {
  for (let i = 0; i < 60; i++) {
    const plane: Plane = i % 3 ? (['xy', 'xz', 'yz'] as const)[i % 3] : planeFacing(anywhere()),
      box = part('box', {
        plane,
        x: rnd(-300, 300),
        y: rnd(-300, 300),
        z: rnd(-300, 300),
        rotation: rnd(0, 360),
      }),
      frame = frameOf(plane),
      c = toWorld(plane, [box.x, box.y, box.z + 10]),
      a = (box.rotation * Math.PI) / 180,
      out: Vec3[] = [
        [0, 0, 1],
        [0, 0, -1],
        [Math.cos(a), Math.sin(a), 0],
        [-Math.cos(a), -Math.sin(a), 0],
        [-Math.sin(a), Math.cos(a), 0],
        [Math.sin(a), -Math.cos(a), 0],
      ]
    for (const [k, local] of out.entries()) {
      const n = toWorld(plane, local),
        from = c.map((v, j) => v + n[j] * 200) as Vec3,
        hit = click([box], from, n.map((v) => -v) as Vec3)!
      assert.ok(hit.face, `${plane} side ${k}`)
      const { face } = hit
      assert.equal(face.key, ['top', 'bottom', '+x', '-x', '+y', '-y'][k])
      same(
        frameOf(face.plane).z.map((v) => v * face.side),
        n,
        1e-9,
      )
      // The middle of its outline is where the shot landed, and its corners are corners of the part.
      same(toWorld(face.plane, [...face.center, face.level]), hit.point, 2e-4)
      for (const curve of face.outline) {
        assert.equal(curve.kind, 'line')
        const p = toPlane(plane, toWorld(face.plane, [...(curve as { a: [number, number] }).a, face.level]))
        near(Math.abs((p[0] - box.x) * Math.cos(a) + (p[1] - box.y) * Math.sin(a)), box.w / 2, 1e-7)
        near(Math.abs((p[1] - box.y) * Math.cos(a) - (p[0] - box.x) * Math.sin(a)), box.d / 2, 1e-7)
      }
      for (const amount of [6, -4]) {
        const m = measure(drawOn([box], face, amount)),
          [v, tol] = round(8, amount)
        near(m.volume, 24000 + v, Math.abs(tol) + 0.05, `${plane} side ${k} by ${amount}`)
        assert.equal(m.skins, 1)
      }
      assert.ok(frame)
    }
  }
})

test('slopes: drafted walls, chamfers and the sides of a polygon', async () => {
  const wedge = part('wedge', {
    shape: 'polygon',
    w: 60,
    d: 40,
    h: 25,
    points: [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.1, 0.5],
      [-0.5, 0.5],
    ],
  })
  const slope = click([wedge], [100, 60, 12], [-1, -0.6, 0])!.face!
  assert.equal(slope.key, 'e1')
  assert.equal(slope.side, 1)
  near(
    measure(drawOn([wedge], slope, 5)).volume,
    measure([wedge]).volume + round(8, 5)[0],
    round(8, 5)[1] + 0.05,
  )
  near(await stepVolume(drawOn([wedge], slope, 5)), 60 * 40 * 25 * 0.8 + round(8, 5)[0], 1e-3)
  assert.equal(faceName([wedge], slope), 'Wall of wedge')

  const tapered = part('tapered', { draft: 10, w: 60, d: 60, h: 40 }),
    wall = click([tapered], [100, 0, 20], [-1, 0, 0])!.face!
  assert.equal(wall.plane, '@0,80')
  assert.equal(faceName([tapered], wall), 'Slope of tapered')
  const [plain, boss] = [await stepVolume([tapered]), await stepVolume(drawOn([tapered], wall, 6))]
  near(boss - plain, round(8, 6)[0], 1e-3)
  assert.equal(measure(drawOn([tapered], wall, -6)).skins, 1)
  // Pulling a leaning side out by 5 mm moves it 5 mm, measured straight out of it.
  const wider = resize([tapered], wall, sizeAfter([tapered], wall, 5))
  near(faceOf(wider, wall)!.level - wall.level, 5, 2e-3)

  const bevel = part('bevel', { size: 6, finish: 'chamfer', rim: 'both', radius: 3 })
  for (const [from, dir, key] of [
    [[100, 0, 97], [-1, 0, -1], '+xt'],
    [[100, 0, -77], [-1, 0, 1], '+xb'],
    [[0, -92, 94], [0, 1, -1], '-yt'],
  ] as [Vec3, Vec3, string][]) {
    const face = click([bevel], from, dir)!.face!
    assert.equal(face.key, key)
    const m = measure(drawOn([bevel], face, 3, { w: 4, d: 4 }))
    near(m.volume, measure([bevel]).volume + round(4, 3)[0], 0.5)
    assert.equal(m.skins, 1)
  }
})

test('turning a part takes along what stands on every side of it, like one rigid piece', async () => {
  const box = part('box', { x: 12, y: -7, rotation: 10 })
  let fs = [box]
  for (const [from, dir, amount] of [
    [[0, 0, 300], [0, 0, -1], 6],
    [[300, -7, 10], [-1, 0, 0], 9],
    [[-300, -7, 10], [1, 0, 0], -5],
    [[12, 300, 10], [0, -1, 0], 4],
    [[12, -300, 10], [0, 1, 0], -3],
  ] as [Vec3, Vec3, number][])
    fs = drawOn(fs, click([box], from, dir)!.face!, amount, {
      x: undefined,
      y: undefined,
      ...{ shape: 'rect', w: 9, d: 6, radius: 1 },
    } as Partial<Feature>)
  fs = fs.map((f) =>
    f.id === 'box'
      ? f
      : { ...f, x: faceOf(fs, f.on, f.plane)!.center[0] + 3, y: faceOf(fs, f.on, f.plane)!.center[1] + 2 },
  )
  const before = measure(fs)
  assert.equal(before.skins, 1)
  let d = doc(fs)
  for (const rotation of [40, 100, 190, 271.5, -33.333, 0, 90, 10]) {
    const now = change(d, modify(d.features, 'box', { rotation }))
    const m = motionAround([0, 0, 1], rotation - 10, [12, -7, 0])
    same(extent(now.features), extent(fs, m), 1e-4, 'turned to ' + rotation)
    const after = measure(now.features)
    near(after.volume, before.volume, 0.01)
    assert.equal(after.skins, 1)
    assert.ok(
      now.features.every((f) => f.id === 'box' || f.on),
      'still attached',
    )
    d = now
  }
  // Back where it started, to the last digit that is kept.
  for (const [i, f] of d.features.entries())
    same([f.x, f.y, f.z, f.rotation], [fs[i].x, fs[i].y, fs[i].z, fs[i].rotation], 1e-8)
  assert.deepEqual(
    d.features.map((f) => f.plane ?? 'xy'),
    fs.map((f) => f.plane ?? 'xy'),
  )
  near(await stepVolume(d.features), await stepVolume(fs), 1e-5)
  // A new height or place takes them along too, and so does moving the whole drawing to another plane.
  const moved = change(d, modify(d.features, 'box', { x: 50, y: 60, z: 5 }))
  same(extent(moved.features), extent(fs, { turn: frameOf('xy'), by: [38, 67, 5] }), 1e-4)
  const upright = change(d, modify(d.features, 'box', { plane: 'yz' }))
  near(measure(upright.features).volume, before.volume, 0.01)
  assert.equal(measure(upright.features).skins, 1)
})

test('a body turns around any axis, with holes, shells, revolved parts and unions', async () => {
  const box = part('box', { shell: { wall: 2, open: 'top' }, radius: 4 }),
    lathe = part('lathe', {
      plane: 'xz',
      w: 12,
      d: 30,
      h: 1,
      x: 70,
      y: 15,
      revolve: { angle: 360, offset: 5 },
    }),
    side = click([box], [0, -300, 10], [0, 1, 0])!.face!
  const fs = [...drawOn([box], side, -9, { w: 7, d: 7 }), lathe, part('arm', { x: 40, w: 60, d: 8, h: 8 })]
  let d = doc(fs, {
    combines: [
      { id: 'u1', a: 'box', b: 'arm', op: 'join', hidden: false },
      { id: 'u2', a: 'box', b: 'lathe', op: 'join', hidden: false },
    ],
  })
  const solids = (x: Drawing) => buildSolids(expand(x.features), x.combines)
  const exact = await stepVolume(d.features, d),
    shown = solids(d)[0].volume
  for (let i = 0; i < 12; i++) {
    const axis =
      i < 3
        ? (
            [
              [1, 0, 0],
              [0, 1, 0],
              [0, 0, 1],
            ] as Vec3[]
          )[i]
        : anywhere()
    const angle = Math.round(rnd(-180, 180) * 1000) / 1000
    d = readDrawing(
      JSON.parse(
        JSON.stringify({
          ...d,
          ...attachedChanges(d, transformBodies(d, [d.features[0]], { by: [rnd(-9, 9), 0, 3], angle, axis })),
        }),
      ),
    )
    const [solid, ...rest] = solids(d)
    assert.equal(rest.length, 0)
    near(solid.volume, shown, 0.3, 'turn ' + i)
  }
  near(await stepVolume(d.features, d), exact, 2e-3)
  assert.equal(d.features[1].on?.key, side.key)
})

test('a sketch stays on a wall that leans another way after an edit', () => {
  const wedge = part('wedge', {
    shape: 'polygon',
    w: 60,
    d: 40,
    h: 25,
    points: [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.1, 0.5],
      [-0.5, 0.5],
    ],
  })
  const slope = click([wedge], [100, 60, 12], [-1, -0.6, 0])!.face!
  const d = doc(drawOn([wedge], slope, 5, { x: slope.center[0] + 4, y: slope.center[1] - 3 }))
  const bent = change(d, [
      {
        ...wedge,
        points: [
          [-0.5, -0.5],
          [0.5, -0.5],
          [0.4, 0.5],
          [-0.5, 0.5],
        ],
      },
      d.features[1],
    ]),
    [, boss] = bent.features,
    face = faceOf(bent.features, boss.on, boss.plane)!
  assert.ok(boss.on && boss.support)
  assert.notEqual(boss.plane, slope.plane)
  near(boss.x - face.center[0], 4, 1e-6)
  near(boss.y - face.center[1], -3, 1e-6)
  assert.equal(measure(bent.features).skins, 1)
  // A draft angle does the same.
  const tapered = part('tapered', { w: 60, d: 60, h: 40 }),
    wall = click([tapered], [-100, 0, 20], [1, 0, 0])!.face!
  assert.deepEqual([wall.plane, wall.side], ['yz', -1])
  const e = doc(drawOn([tapered], wall, -5, { x: 3, y: 22 })),
    leaning = change(e, modify(e.features, 'tapered', { draft: 12 }))
  assert.ok(leaning.features[1].on)
  assert.equal(measure(leaning.features).skins, 1)
  near(
    measure([part('t', { w: 60, d: 60, h: 40, draft: 12 })]).volume - measure(leaning.features).volume,
    round(8, 5)[0],
    round(8, 5)[1] + 0.05,
  )
  const straight = change(leaning, modify(leaning.features, 'tapered', { draft: 0 }))
  assert.equal(straight.features[1].plane, 'yz')
  same([straight.features[1].x, straight.features[1].y, straight.features[1].z], [3, 22, e.features[1].z], 1e-6)
})

test('flat sides of an imported solid in any direction, and none on its round ones', () => {
  for (let i = 0; i < 12; i++) {
    const plane = planeFacing(anywhere()),
      rotation = rnd(0, 360),
      box = part('box', { plane, rotation, x: 20, y: 5, z: -8 }),
      hole = {
        ...part('hole', { shape: 'circle', w: 12, d: 12, h: 60, plane, rotation, x: 20, y: 5, z: -20 }),
        op: 'cut' as const,
        body: 'box',
      },
      solid = place(build([box, hole])[0].positions, '#aabbcc')
    const raised = carry(solid, motionAround(anywhere(), rnd(0, 360), [1, 2, 3], [9, 8, 7]))
    for (const f of [solid, constrain(raised)]) {
      // Shoot straight at every side of the box, wherever it has gone.
      const m = motionBetween({ ...solid, z: solid.z + solid.h / 2 }, { ...f, z: f.z + f.h / 2 }),
        c = move(m, toWorld(plane, [20, 5, 2]))
      let found = 0
      for (const [local, far] of [
        [[0, 0, 1], 10],
        [[0, 0, -1], 10],
        [[1, 0, 0], 20],
        [[-1, 0, 0], 20],
        [[0, 1, 0], 15],
        [[0, -1, 0], 15],
      ] as [Vec3, number][]) {
        const a = (rotation * Math.PI) / 180,
          turned: Vec3 = [
            local[0] * Math.cos(a) - local[1] * Math.sin(a),
            local[0] * Math.sin(a) + local[1] * Math.cos(a),
            local[2],
          ],
          n0 = toWorld(plane, turned),
          o = move(m, [0, 0, 0]),
          n = move(m, n0).map((v, k) => v - o[k]) as Vec3,
          u = Math.abs(local[2]) ? toWorld(plane, [Math.cos(a), Math.sin(a), 0]) : [0, 0, 0],
          u1 = move(m, u as Vec3).map((v, k) => v - o[k])
        // Beside the bore on the two ends, in the middle elsewhere.
        const from = c.map((v, k) => v + n[k] * 150 + u1[k] * 13) as Vec3,
          hit = click([f], from, n.map((v) => -v) as Vec3)!
        assert.ok(hit.face, 'side of an import')
        near(hit.face.level * hit.face.side, dot(hit.point, n), 1e-3)
        near(dot(hit.point, n) - dot(c, n), far, 1e-3)
        if (local[2]) {
          assert.equal(hit.face.openings?.length, 1)
          assert.equal(hit.face.openings![0][0].kind, 'circle')
        }
        const more = measure(
          drawOn([f], hit.face, 4, {
            w: 5,
            d: 5,
            ...(local[2] ? { x: hit.face.center[0], y: hit.face.center[1] } : {}),
          }),
        )
        if (!local[2]) {
          near(more.volume, measure([f]).volume + round(5, 4)[0], round(5, 4)[1] + 0.05)
          assert.equal(more.skins, measure([f]).skins)
          assert.equal(measure(drawOn([f], hit.face, -3, { w: 5, d: 5 })).skins, measure([f]).skins)
        }
        found++
        assert.deepEqual(faceOf([f], hit.face), hit.face)
        assert.deepEqual(readDrawing(doc([f])).features[0].plane, f.plane)
      }
      assert.equal(found, 6)
      // Down the bore, onto its round wall.
      const n = move(m, toWorld(plane, [0.3, 0.1, 0.95])).map((v, k) => v - move(m, [0, 0, 0])[k]) as Vec3,
        inside = click(
          [f],
          c.map((v, k) => v + n[k] * 0.1) as Vec3,
          move(m, toWorld(plane, [1, 0.2, 0])).map((v, k) => v - move(m, [0, 0, 0])[k]) as Vec3,
        )
      assert.ok(inside)
      assert.equal(inside.face, undefined)
    }
  }
})

test('mirrored and arrayed parts with work on turned sides', () => {
  const box = part('box', { rotation: 25, x: 40, y: 10 }),
    out: Vec3 = [Math.cos((25 * Math.PI) / 180), Math.sin((25 * Math.PI) / 180), 0],
    face = click([box], [40 + out[0] * 200, 10 + out[1] * 200, 10], out.map((v) => -v) as Vec3)!.face!,
    wedge: Partial<Feature> = {
      shape: 'polygon',
      w: 10,
      d: 8,
      points: [
        [-0.5, -0.5],
        [0.5, -0.5],
        [-0.5, 0.5],
      ],
      x: face.center[0] + 5,
      y: face.center[1] + 2,
    },
    fs = drawOn([box], face, 6, wedge)
  const { volume } = measure(fs)
  for (const plane of ['yz', 'xz', 'xy'] as const) {
    const copy = mirror(fs, { plane, offset: 3 }).features,
      m = measure(copy)
    near(m.volume, volume, 0.01)
    assert.equal(m.skins, 1)
    // The reach of the copy to one side is the reach of the original to the other.
    const k = { yz: 0, xz: 1, xy: 2 }[plane]
    const reach = (list: Feature[], way: Vec3) => {
      let far = -Infinity
      for (const { positions: p } of build(list))
        for (let i = 0; i < p.length; i += 3) far = Math.max(far, dot(way, [p[i], p[i + 1], p[i + 2]]))
      return far
    }
    for (const way of ways.slice(0, 20)) {
      const over = way.map((v, j) => (j === k ? -v : v)) as Vec3
      near(reach(copy, way), reach(fs, over) + 2 * 3 * way[k], 2e-4, plane)
    }
    // It is attached to the same side of the copy, so nothing jumps with the next edit.
    const d = doc(copy),
      again = change(d, modify(copy, copy[0].id, { h: 21 }))
    near(measure(again.features).volume - m.volume, 40 * 30, 0.05)
    assert.ok(again.features[1].on)
  }
  const ring = circularPattern(fs, { count: 5, center: [0, 0] })
  assert.equal(ring.features.length, 8)
  near(measure(ring.features).volume, 4 * volume, 0.05)
  for (const [i, group] of ring.groups.entries())
    same(extent(group), extent(fs, motionAround([0, 0, 1], (i + 1) * 72)), 1e-4)
})

test('offset, tilted, middle and three-point planes', () => {
  assert.deepEqual(placeAt([1, 2, 3], [0, 0, 5]), { plane: 'xy', level: 3 })
  assert.deepEqual(placeThrough([0, 0, 4], [1, 0, 4], [0, 1, 4]), { plane: 'xy', level: 4 })
  assert.throws(() => placeThrough([0, 0, 0], [1, 1, 1], [2, 2, 2]))
  const tilted = placeTilted({ plane: 'xy', level: 10 }, [20, 0, 10], [0, 1, 0], 30)
  near(toPlane(tilted.plane, [20, 55, 10])[2], tilted.level, 1e-9)
  near(dot(frameOf(tilted.plane).z, [0, 0, 1]), Math.cos(Math.PI / 6), 1e-12)
  assert.deepEqual(placeBetween({ plane: 'yz', level: 20 }, { plane: opposite('yz'), level: 4 }), {
    plane: 'yz',
    level: 8,
  })
  assert.throws(() => placeBetween({ plane: 'yz', level: 20 }, { plane: 'xy', level: 4 }))
  for (let i = 0; i < 300; i++) {
    const [a, b, c] = [0, 1, 2].map((): Vec3 => [rnd(-99, 99), rnd(-99, 99), rnd(-99, 99)]),
      { plane, level } = placeThrough(a, b, c)
    for (const p of [a, b, c]) near(toPlane(plane, p)[2], level, 1e-7)
    const [u, v, w] = [a, b, c].map((p) => toPlane(plane, p))
    assert.ok((v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]) > 0, 'faces the viewer')
  }
})

test('a face seen from a sketch that faces the other way is the same place', () => {
  const box = part('box', {
    shape: 'polygon',
    points: [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.2, 0.5],
      [-0.5, 0.5],
    ],
    rotation: 12,
  })
  for (const key of ['top', 'bottom', 'e0', 'e1', 'e2', 'e3']) {
    const face = faceOf([box], { of: 'box', key })!,
      back = facing(face, opposite(face.plane))!
    assert.equal(back.side, -face.side)
    same(
      frameOf(back.plane).z.map((v) => v * back.side),
      frameOf(face.plane).z.map((v) => v * face.side),
      1e-12,
    )
    for (const [i, c] of back.outline.entries()) {
      const d = face.outline[i]
      assert.ok(c.kind === 'line' && d.kind === 'line')
      same(toWorld(back.plane, [...c.a, back.level]), toWorld(face.plane, [...d.a, face.level]), 1e-9)
    }
    const again = facing(back, face.plane)!
    near(again.level, face.level, 1e-12)
    assert.equal(facing(face, 'xz') === undefined, !along(face.plane, 'xz'))
  }
  assert.ok(isMain('xy') && !isMain('@1,2'))
  assert.ok(follow([box])[0] === box)
})

test('bolt circles and counterbores in a turned and leaning side, with the warning for a lost seat', async () => {
  let d = doc([part('block', { w: 60, d: 24, h: 50 })])
  const side = faceOf(d.features, { of: 'block', key: '-y' })!
  const draft = circleMode(placeCenter(startHoles(d, d.features[0], side), side.center), true)
  const plan = holePlan(d, {
    ...draft,
    diameter: 5,
    circle: { count: 5, diameter: 30, angle: 18 },
    drill: { ...draft.drill, style: 'bore', head: 9, depth: 3 },
  })
  checkHoles(d, plan)
  d = { ...d, features: plan.features }
  const exact = 60 * 24 * 50 - 5 * (Math.PI / 4) * (9 * 9 * 3 + 5 * 5 * 21)
  near(await stepVolume(d.features), exact, 1e-4)
  const shown = measure(d.features)
  const turned = (axis: Vec3, angle: number) => ({
    ...d,
    ...attachedChanges(d, transformBodies(d, [d.features[0]], { by: [4, -7, 11], angle, axis })),
  })
  for (const [axis, angle] of [
    [[0, 0, 1], 30],
    [[1, 0, 0], 25],
    [[1, 2, 3], 77.7],
    [[0, 1, 0], -140],
  ] as [Vec3, number][]) {
    d = readDrawing(JSON.parse(JSON.stringify(turned(axis, angle))))
    const bolt = d.features[1]
    assert.deepEqual(bolt.pattern, { count: 5, diameter: 30 })
    near(measure(d.features).volume, shown.volume, 0.02)
    // The same tool opens again on that side, with the same numbers.
    const again = startHoles(d, bolt)
    assert.equal(again.circle?.count, 5)
    checkHoles(d, holePlan(d, again))
    const deep = holePlan(d, { ...again, drill: { ...again.drill, depth: 24.5 } })
    assert.throws(() => checkHoles(d, deep), RecessWarning)
    checkHoles(d, deep, true)
    const shallow = holePlan(d, { ...again, drill: { ...again.drill, depth: 23.5 } })
    checkHoles(d, shallow)
  }
  near(await stepVolume(d.features), exact, 1e-3)
})

/** Press, pull or hollow a finished part, as the app does it. With existing, change what was done before. */
async function finish(d: Drawing, spec: FaceOperation, existing?: Feature) {
  const file = existing ? sourceBlob(existing) : await exportSTEP(d.features, d.combines),
    source = 'data:application/step;base64,' + encodeBytes(new Uint8Array(await file.arrayBuffer())),
    model = await edgeModel(file, true)
  try {
    const item = place(model.finish(spec), base.color),
      sources = new Set(d.features.filter((f) => !f.hidden).map((f) => f.id))
    return readDrawing(
      JSON.parse(JSON.stringify({ ...d, ...commitEdges(d, { sources, data: source, existing }, spec, item) })),
    )
  } finally {
    model.dispose()
  }
}
test('pressed and hollowed parts turn in space, open again there and can be drawn on', async () => {
  const lean = 12,
    k = Math.tan((lean * Math.PI) / 180),
    d = doc([part('block', { w: 60, d: 40, h: 30, rotation: 20, draft: lean })]),
    slope = faceOf(d.features, { of: 'block', key: '+x' })!,
    out = frameOf(slope.plane).z,
    spot = toWorld(slope.plane, [...slope.center, slope.level])
  const plain = await stepVolume(d.features),
    size =
      Math.abs(
        plain -
          (30 / 3) * (2400 + (60 - 60 * k) * (40 - 60 * k) + Math.sqrt(2400 * (60 - 60 * k) * (40 - 60 * k))),
      ) < 50
  assert.ok(size)
  for (const op of [
    { kind: 'press', size: 5, point: spot, normal: out },
    { kind: 'shell', size: 2, point: spot, normal: out },
  ] as FaceOperation[]) {
    let now = await finish(d, op)
    const made = await stepVolume(now.features),
      again = { ...op, size: op.kind === 'press' ? -4 : 3 },
      other = await stepVolume((await finish(now, again, now.features.at(-1)!)).features)
    assert.ok(op.kind === 'press' ? made > plain + 1000 : made < plain / 2)
    for (const [axis, angle] of [
      [[1, 0, 0], 25],
      [[0, 0, 1], -73.5],
      [[2, -1, 0.5], 111],
    ] as [Vec3, number][]) {
      const root = now.features.at(-1)!
      now = readDrawing(
        JSON.parse(
          JSON.stringify({
            ...now,
            ...attachedChanges(now, transformBodies(now, [root], { by: [3, 8, -5], angle, axis })),
          }),
        ),
      )
      near(await stepVolume(now.features), made, 1e-3, op.kind + ' turned')
      near(measure(now.features).volume, made, 0.05)
    }
    // The size of what was done is changed on the part as it stands now, and it stays there.
    const root = now.features.at(-1)!
    const changed = await finish(now, again, root)
    near(await stepVolume(changed.features), other, 1e-3, op.kind + ' edited after turning')
    assert.equal(changed.features.at(-1)!.plane, root.plane)
    // Its flat sides can be drawn on, wherever they look now.
    const side = click(now.features, [-300, 40, 20], [1, -0.1, -0.05])
    assert.ok(side?.face, 'a flat side')
    const boss = drawOn(now.features, side.face, 6, { w: 3, d: 3 })
    near(measure(boss).volume, measure(now.features).volume + (Math.PI * 9 * 6) / 4, 0.8)
    assert.equal(measure(boss).skins, measure(now.features).skins)
  }
})
