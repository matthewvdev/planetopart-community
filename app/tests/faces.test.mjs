import test from 'node:test'
import assert from 'node:assert/strict'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { expand, modify, constrain } from '../src/model.ts'
import {
  faceAt,
  faceName,
  faceOf,
  faceSize,
  onFace,
  pullFrom,
  pulled,
  follow,
  resize,
  sizeAfter,
  validFace,
} from '../src/faces.ts'

await initKernel()
const near = (a, b, tol, why = '') => assert.ok(Math.abs(a - b) <= tol, `${why} ${a} should be ${b}`)
const part = (id, p = {}) =>
  constrain({
    id,
    body: id,
    name: id,
    op: 'new',
    shape: 'rect',
    x: 0,
    y: 0,
    z: 0,
    w: 30,
    d: 20,
    h: 10,
    rotation: 0,
    radius: 0,
    finish: 'chamfer',
    size: 0,
    rim: 'top',
    hidden: false,
    color: '#aabbcc',
    ...p,
  })
const build = (features) => buildSolids(expand(features)).map((m) => ({ ...m }))

/** Volume in mm³ and the number of separate pieces. */
function measure(features) {
  let volume = 0
  const root = new Map(),
    find = (k) => {
      while (root.get(k) !== k) k = root.get(k)
      return k
    }
  for (const { positions: p } of build(features))
    for (let i = 0; i < p.length; i += 9) {
      const [a, b, c] = [0, 3, 6].map((j) => [p[i + j], p[i + j + 1], p[i + j + 2]])
      volume +=
        (a[0] * (b[1] * c[2] - b[2] * c[1]) -
          a[1] * (b[0] * c[2] - b[2] * c[0]) +
          a[2] * (b[0] * c[1] - b[1] * c[0])) /
        6
      const keys = [a, b, c].map((v) => v.map((n) => Math.round(n * 1e4)).join())
      for (const k of keys) if (!root.has(k)) root.set(k, k)
      for (const k of keys) root.set(find(k), find(keys[0]))
    }
  return { volume, pieces: [...root.keys()].filter((k) => find(k) === k).length }
}
/** What a click sees: the first triangle on a ray. */
function click(features, from, dir) {
  let best
  for (const { positions: p, owners } of build(features))
    for (let i = 0; i < p.length; i += 9) {
      const at = (j) => [p[i + j], p[i + j + 1], p[i + j + 2]],
        sub = (a, b) => a.map((v, k) => v - b[k]),
        dot = (a, b) => a.reduce((s, v, k) => s + v * b[k], 0)
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
      const [a, b, c] = [at(0), at(3), at(6)],
        e = sub(b, a),
        g = sub(c, a),
        h = cross(dir, g),
        k = dot(e, h)
      if (Math.abs(k) < 1e-12) continue
      const s = sub(from, a),
        u = dot(s, h) / k,
        q = cross(s, e),
        v = dot(dir, q) / k,
        t = dot(g, q) / k
      if (u < 0 || v < 0 || u + v > 1 || t < 1e-6 || (best && best.t <= t)) continue
      const n = cross(e, g),
        l = Math.hypot(...n)
      best = { t, point: from.map((f, m) => f + dir[m] * t), normal: n.map((m) => m / l), owner: owners[i / 9] }
    }
  return best && { ...best, face: faceAt(features, best.owner, best.point, best.normal) }
}
/** Draw a circle on a face and pull it. */
const drawOn = (features, face, amount, p = {}, id = 'new') => {
  const own = features.find((f) => f.id === face.of.split('~')[0])
  return [
    ...features,
    constrain({
      ...part(id),
      shape: 'circle',
      w: 10,
      d: 10,
      x: face.center[0],
      y: face.center[1],
      ...onFace(face),
      body: own.body,
      ...pullFrom(face, amount),
      ...p,
    }),
  ]
}
const box = (p) => [part('box', { w: 80, d: 50, h: 30, radius: 6, shell: { wall: 2, open: 'top' }, ...p })]
const looks = {
  // from, direction, key, plane, side, level
  front: [[0, -200, 15], [0, 1, 0], '-y', 'xz', 1, 25],
  back: [[0, 200, 15], [0, -1, 0], '+y', 'xz', -1, -25],
  right: [[200, 0, 15], [-1, 0, 0], '+x', 'yz', 1, 40],
  left: [[-200, 0, 15], [1, 0, 0], '-x', 'yz', -1, -40],
  under: [[0, 0, -200], [0, 0, 1], 'bottom', 'xy', -1, 0],
  rim: [[0, -24, 200], [0, 0, -1], 'top', 'xy', 1, 30],
  floor: [[0, 0, 200], [0, 0, -1], 'bottom', 'xy', 1, 2],
  'inside back': [[0, 0, 15], [0, 1, 0], '+y', 'xz', 1, -23],
  'inside left': [[0, 0, 15], [-1, 0, 0], '-x', 'yz', 1, -38],
}

test('a click finds the right face of an open box, outside and inside', () => {
  const b = box()
  for (const [name, [from, dir, key, plane, side, level]] of Object.entries(looks)) {
    const { face, owner } = click(b, from, dir)
    assert.ok(face, name)
    assert.deepEqual([face.key, face.plane, face.side], [key, plane, side], name)
    near(face.level, level, 1e-9, name)
    assert.equal(face.of, owner)
    assert.equal(owner, ['floor', 'inside back', 'inside left'].includes(name) ? 'box~wall' : 'box', name)
    assert.deepEqual(faceOf(b, { of: face.of, key: face.key }), face)
  }
  const front = click(b, ...looks.front).face
  assert.deepEqual(front.center, [0, 15])
  assert.deepEqual(
    front.outline.map((c) => c.a.map((n) => Math.round(n * 1e6) / 1e6 + 0)),
    [
      [-34, 0],
      [34, 0],
      [34, 30],
      [-34, 30],
    ],
  )
  // Inside, the wall ends at the rim and not where the cutter does.
  assert.deepEqual(click(b, ...looks['inside back']).face.center, [0, 16])
  // The round corner is no face to draw on.
  assert.equal(click(b, [200, (200 * 25) / 40, 15], [-0.848, -0.53, 0]).face, undefined)
})

test('pulling adds and pushing cuts, on every side, and nothing hangs in the air', () => {
  const b = box(),
    { volume } = measure(b),
    disc = Math.PI * 25
  for (const [name, look] of Object.entries(looks)) {
    if (name === 'rim') continue
    const { face } = click(b, ...look)
    for (const amount of [8, 3.5, -1, -2, -7]) {
      const m = measure(drawOn(b, face, amount))
      // The wall is 2 mm thick, so pushing further only cuts air.
      near(
        m.volume - volume,
        amount > 0 ? disc * amount : -disc * Math.min(2, -amount),
        Math.abs(amount) * 0.3,
        `${name} ${amount}`,
      )
      assert.equal(m.pieces, 1, `${name} ${amount}: ${m.pieces} pieces`)
    }
  }
})

test('drawings follow their face when the box changes', () => {
  let list = box()
  list = drawOn(list, click(list, ...looks.floor).face, 12, { x: 25, y: 12 }, 'post')
  list = drawOn(list, faceOf(list, { of: 'post', key: 'top' }), -8, { x: 25, y: 12, w: 4, d: 4 }, 'screw')
  list = drawOn(list, click(list, ...looks.front).face, -2, {}, 'cable')
  list = drawOn(list, click(list, ...looks.back).face, 5, {}, 'lug')
  list = drawOn(list, click(list, ...looks.left).face, -2, {}, 'vent')
  list = drawOn(list, click(list, ...looks.under).face, 4, { x: -20, y: 0 }, 'foot')
  const parts = { post: 12, screw: -8, cable: -2, lug: 5, vent: -2, foot: 4 },
    area = (f) => (Math.PI * f.w * f.w) / 4
  const extra = (list, wall) =>
    list.reduce(
      (s, f) =>
        s +
        (parts[f.id]
          ? Math.sign(parts[f.id]) *
            area(f) *
            (f.id === 'cable' || f.id === 'vent' ? Math.min(wall, 2) : Math.abs(parts[f.id]))
          : 0),
      0,
    )
  const check = (list, why) => {
    const m = measure(list),
      bare = measure([list[0]]),
      wall = list[0].shell.wall
    near(m.volume - bare.volume, extra(list, wall), 4, why)
    assert.equal(m.pieces, 1, why)
    for (const f of list.slice(1)) assert.equal(pulled(f), parts[f.id], why + ' ' + f.id)
  }
  check(list, 'as drawn')
  assert.equal(follow(list), list)
  let grown = list
  for (const change of [
    { w: 100 },
    { d: 64 },
    { h: 41 },
    { shell: { wall: 3.5, open: 'top' } },
    { x: 7, y: -3, z: 5 },
    { w: 70, d: 45, h: 22, shell: { wall: 2, open: 'top' } },
  ]) {
    grown = follow(modify(grown, 'box', change))
    check(grown, JSON.stringify(change))
  }
  const at = (id) => grown.find((f) => f.id === id)
  near(at('post').z, 5 + 2, 1e-9)
  near(at('screw').z, 5 + 2 + 12 - 8, 1e-9)
  // Taller posts take their screw holes along.
  const tall = follow(modify(grown, 'post', { h: 15 }))
  near(tall.find((f) => f.id === 'screw').z, 5 + 2 + 15 - 8, 1e-9)
  // An older sketch knows only its support. It comes along as well, and nothing is counted twice.
  const old = [
    ...grown,
    constrain({
      ...part('pin', { shape: 'circle', w: 3, d: 3, x: 32, y: 9 }),
      op: 'join',
      body: 'box',
      support: 'post',
      z: at('post').z + at('post').h,
      h: 2,
    }),
  ]
  for (const change of [
    { shell: { wall: 5, open: 'top' } },
    { z: -4 },
    { h: 60 },
    { z: 3, h: 25, shell: { wall: 1, open: 'top' } },
  ]) {
    const next = follow(modify(old, 'box', change)),
      [post, pin] = ['post', 'pin'].map((id) => next.find((f) => f.id === id))
    near(post.z, next[0].z + next[0].shell.wall, 1e-9, JSON.stringify(change))
    near(pin.z, post.z + post.h, 1e-9, JSON.stringify(change))
    assert.equal(follow(next), next)
  }
  // Closing the shell takes the floor away. What stood on it stays where it was.
  const solid = follow(modify(grown, 'box', { shell: undefined }))
  assert.equal(solid.find((f) => f.id === 'post').z, at('post').z)
})

/** Outer box of the finished solid. */
function reach(features) {
  const r = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
  for (const { positions: p } of build(features))
    for (let i = 0; i < p.length; i++) {
      r[i % 3] = Math.min(r[i % 3], p[i])
      r[3 + (i % 3)] = Math.max(r[3 + (i % 3)], p[i])
    }
  return r.map((n) => Math.round(n * 1000) / 1000 + 0)
}
test('pulling a face itself moves only that face, and what is on it', () => {
  let list = box()
  list = drawOn(list, click(list, ...looks.floor).face, 12, { x: 25, y: 12 }, 'post')
  list = drawOn(list, click(list, ...looks.right).face, 6, {}, 'knob')
  list = drawOn(list, click(list, ...looks.front).face, -2, {}, 'cable')
  const was = reach(list),
    sides = { right: [3, 1], left: [0, -1], back: [4, 1], front: [1, -1], under: [2, -1] }
  for (const [name, [i, way]] of Object.entries(sides)) {
    const { face } = click(
      list,
      ...looks[name === 'right' ? 'right' : name].map((v, k) =>
        name === 'right' && !k ? [200, 12, 25] : name === 'front' && !k ? [20, -200, 15] : v,
      ),
    )
    assert.equal(face.of, 'box', name)
    for (const by of [15, -6]) {
      const next = resize(list, face, sizeAfter(list, face, by)),
        now = reach(next)
      near(now[i], was[i] + way * by, 1e-6, name)
      now.forEach((n, k) => {
        if (k !== i) near(n, was[k], 1e-6, `${name} moved side ${k}`)
      })
      assert.equal(measure(next).pieces, 1, name)
      const [before, after] = [list, next].map((l) => l.find((f) => f.id === 'post'))
      assert.deepEqual([after.x, after.y], [before.x, before.y])
    }
  }
  near(faceSize(list, { of: 'box', key: '+x' }), 80, 0)
  near(faceSize(list, { of: 'box', key: '-y' }), 50, 0)
  assert.equal(resize(list, { of: 'box', key: '+x' }, 80), list)
  // The top takes along what stands on it, an inner face changes the wall.
  const lid = drawOn(
    [part('block', { h: 20 })],
    { ...faceOf([part('block', { h: 20 })], { of: 'block', key: 'top' }) },
    4,
    { w: 6, d: 6 },
    'pin',
  )
  assert.deepEqual(reach(resize(lid, { of: 'block', key: 'top' }, 33)).slice(5), [37])
  const inner = click(list, ...looks['inside back']).face,
    thick = resize(list, inner, sizeAfter(list, inner, 1.5))
  assert.equal(thick[0].shell.wall, 3.5)
  near(thick.find((f) => f.id === 'post').z, 3.5, 1e-9)
  assert.deepEqual(reach(thick), was)
  // A pocket gets smaller when its wall is pulled in, and deeper when its floor is pushed down.
  const pocket = [
    part('block', { w: 60, d: 40, h: 20 }),
    constrain({ ...part('hole', { w: 30, d: 20 }), op: 'cut', body: 'block', support: 'block', z: 12, h: 8 }),
  ]
  const wall = click(pocket, [0, 0, 16], [1, 0, 0]).face,
    floor = click(pocket, [0, 0, 100], [0, 0, -1]).face,
    { volume } = measure(pocket)
  near(measure(resize(pocket, wall, sizeAfter(pocket, wall, 5))).volume - volume, 5 * 20 * 8, 1e-3)
  near(measure(resize(pocket, floor, sizeAfter(pocket, floor, -4))).volume - volume, -30 * 20 * 4, 1e-3)
  // Parts on the back stick out against their plane. Their ends can be pulled and pushed all the same.
  const back = click(list, ...looks.back).face
  for (const [amount, from, dir, by, change] of [
    [5, [0, 200, 15], [0, -1, 0], 3, 3],
    [-1, [0, 200, 15], [0, -1, 0], -0.5, -0.5],
  ]) {
    const on = drawOn(list, back, amount, {}, 'lug'),
      end = click(on, from, dir).face,
      v = measure(on).volume
    assert.equal(end.of, 'lug')
    const next = resize(on, end, sizeAfter(on, end, by)),
      lug = next.find((f) => f.id === 'lug')
    near(measure(next).volume - v, Math.PI * 25 * change, 0.6)
    near(pulled(lug), amount + by, 1e-9)
    assert.equal(measure(next).pieces, 1)
  }
  // Turned parts, a square that stops being one, and what cannot be pulled.
  const turned = [part('turned', { w: 30, d: 20, rotation: 90, x: 4, y: 7 })],
    side = click(turned, [200, 7, 5], [-1, 0, 0]).face,
    r = reach(turned)
  assert.deepEqual(reach(resize(turned, side, sizeAfter(turned, side, 9))), [
    r[0],
    r[1],
    r[2],
    r[3] + 9,
    r[4],
    r[5],
  ])
  const slanted = [part('slanted', { w: 30, d: 20, rotation: 30 })],
    grown = resize(slanted, { of: 'slanted', key: '+x' }, 50)[0]
  near(grown.x, 10 * Math.cos(Math.PI / 6), 0.001)
  near(grown.y, 5, 0.001)
  const square = [part('square', { w: 20, d: 20, equalSides: true })]
  assert.deepEqual(
    [resize(square, { of: 'square', key: '+x' }, 35)[0]].map((f) => [f.w, f.d]),
    [[35, 20]],
  )
  assert.equal(
    faceSize(
      [
        part('p', {
          shape: 'polygon',
          points: [
            [-0.5, -0.5],
            [0.5, -0.5],
            [0, 0.5],
          ],
        }),
      ],
      { of: 'p', key: 'e0' },
    ),
    undefined,
  )
  assert.equal(faceSize([], { of: 'p', key: 'top' }), undefined)
  // Never thinner than nothing.
  assert.equal(resize(list, { of: 'box', key: '+x' }, -30)[0].w, 0.1)
})

test('names people understand', () => {
  const list = [
    ...box(),
    constrain({ ...part('pocket', { w: 10, d: 10 }), op: 'cut', body: 'box', support: 'box', z: 20, h: 10 }),
  ]
  const name = (of, key) => faceName(list, faceOf(list, { of, key }))
  assert.deepEqual(
    [
      name('box', '-y'),
      name('box', '+y'),
      name('box', '-x'),
      name('box', '+x'),
      name('box', 'top'),
      name('box', 'bottom'),
      name('box~wall', 'bottom'),
      name('box~wall', '+y'),
      name('pocket', 'bottom'),
    ],
    [
      'Front of box',
      'Back of box',
      'Left side of box',
      'Right side of box',
      'Top of box',
      'Underside of box',
      'Floor of box',
      'Inside wall of box',
      'Floor of pocket',
    ],
  )
})

test('the floor and walls of a pocket, a stack of parts, and a pattern', () => {
  let list = [part('block', { w: 60, d: 40, h: 20 })]
  list = [
    ...list,
    constrain({ ...part('pocket', { w: 30, d: 20 }), op: 'cut', body: 'block', support: 'block', z: 12, h: 8 }),
  ]
  const floor = click(list, [0, 0, 100], [0, 0, -1]).face
  assert.deepEqual([floor.of, floor.key, floor.side, floor.level], ['pocket', 'bottom', 1, 12])
  const wall = click(list, [0, 0, 16], [1, 0, 0]).face
  assert.deepEqual([wall.of, wall.key, wall.plane, wall.side, wall.level], ['pocket', '+x', 'yz', -1, 15])
  const { volume } = measure(list)
  near(measure(drawOn(list, floor, 5)).volume - volume, Math.PI * 125, 1)
  near(measure(drawOn(list, wall, -6, { w: 4, d: 4 })).volume - volume, -Math.PI * 24, 0.5)
  // Pushing on from the pocket wall reaches the outside: 15 mm away.
  near(measure(drawOn(list, wall, -40, { w: 4, d: 4 })).volume - volume, -Math.PI * 60, 1)
  list = [part('plate', { w: 80, d: 60, h: 5 })]
  list = [
    ...list,
    constrain({
      ...part('posts', { shape: 'rect', w: 8, d: 8 }),
      op: 'join',
      body: 'plate',
      support: 'plate',
      z: 5,
      h: 12,
      pattern: { dx: 50, dy: 30 },
    }),
  ]
  const post = click(list, [25, 15, 100], [0, 0, -1]).face,
    side = click(list, [100, 15, 11], [-1, 0, 0]).face
  assert.deepEqual([post.of, post.key, post.level, post.center], ['posts~2', 'top', 17, [25, 15]])
  assert.deepEqual([side.of, side.key, side.level], ['posts~2', '+x', 29])
})

test('polygons, turned parts, finished rims and parts on other planes', () => {
  // An L bracket, drawn either way round.
  const L = [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, -0.3],
    [-0.3, -0.3],
    [-0.3, 0.5],
    [-0.5, 0.5],
  ]
  for (const points of [L, [...L].reverse()]) {
    const list = [part('ell', { shape: 'polygon', w: 50, d: 50, h: 10, points })]
    const shelf = click(list, [5, 100, 5], [0, -1, 0]).face,
      upright = click(list, [100, 5, 5], [-1, 0, 0]).face
    near(shelf.level, 15, 1e-9)
    assert.equal(shelf.side, -1)
    near(shelf.center[0], 5, 1e-9)
    near(upright.level, -15, 1e-9)
    assert.equal(upright.side, 1)
    const { volume } = measure(list),
      m = measure(drawOn(list, shelf, 6, { w: 4, d: 4 }))
    near(m.volume - volume, Math.PI * 24, 0.5)
    assert.equal(m.pieces, 1)
  }
  for (const [rotation, key] of [
    [90, '-x'],
    [180, '+y'],
    [270, '+x'],
    [-90, '+x'],
  ]) {
    const list = [part('turned', { w: 30, d: 20, rotation })],
      { face } = click(list, [0, -100, 5], [0, 1, 0])
    assert.equal(face.key, key, String(rotation))
    near(face.level, rotation % 180 ? 15 : 10, 1e-9)
  }
  const slanted = [part('slanted', { rotation: 30 })]
  assert.equal(click(slanted, [0, -100, 5], [0, 1, 0]).face.plane, '@-60,90')
  assert.equal(click(slanted, [0, 0, 100], [0, 0, -1]).face.key, 'top')
  // A chamfered rim leaves a smaller top and a lower wall.
  const cut = [part('soft', { size: 2, rim: 'both' })],
    top = click(cut, [0, 0, 100], [0, 0, -1]).face,
    side = click(cut, [0, -100, 5], [0, 1, 0]).face
  assert.deepEqual(top.outline[0].a.map(Math.round), [-13, -8])
  assert.deepEqual(
    side.outline.map((c) => c.a[1]),
    [2, 2, 8, 8],
  )
  assert.equal(click(cut, [0, -100, 9], [0, 1, 0]).face.key, '-yt')
  // The same six clicks work for a part drawn on the front or the right plane.
  for (const plane of ['xz', 'yz']) {
    const list = [part('up', { plane, w: 30, d: 20, h: 12, x: 3, y: 5, z: -4 })],
      { volume } = measure(list)
    for (const [from, dir] of [
      [
        [-4, 0, 200],
        [0, 0, -1],
      ],
      [
        [-4, 0, -200],
        [0, 0, 1],
      ],
      [
        [-4, 200, 1],
        [0, -1, 0],
      ],
      [
        [-4, -200, 1],
        [0, 1, 0],
      ],
      [
        [200, 0, 1],
        [-1, 0, 0],
      ],
      [
        [-200, 0, 1],
        [1, 0, 0],
      ],
    ]) {
      const hit = click(
        list,
        from.map((v, i) => (Math.abs(v) === 200 ? v : [plane === 'xz' ? 3 : 2, plane === 'xz' ? -2 : 3, 5][i])),
        dir,
      )
      assert.ok(hit?.face, plane + from)
      for (const amount of [3, -3]) {
        const m = measure(drawOn(list, hit.face, amount, { w: 4, d: 4 }))
        near(m.volume - volume, Math.sign(amount) * Math.PI * 12, 0.3, plane + ' ' + from + ' ' + amount)
        assert.equal(m.pieces, 1)
      }
    }
  }
})

test('round, imported and revolved parts, and references from a file', () => {
  const pipe = [part('pipe', { shape: 'circle', w: 20, d: 20 })]
  for (const a of [0, 0.3, 1.2, Math.PI / 2])
    assert.equal(
      click(pipe, [100 * Math.cos(a), 100 * Math.sin(a), 5], [-Math.cos(a), -Math.sin(a), 0]).face,
      undefined,
    )
  assert.equal(click(pipe, [1, 1, 100], [0, 0, -1]).face.outline[0].kind, 'circle')
  assert.equal(faceAt(pipe, 'gone', [0, 0, 10], [0, 0, 1]), undefined)
  assert.equal(faceOf(pipe, { of: 'pipe', key: '+x' }), undefined)
  assert.equal(faceOf(pipe, undefined), undefined)
  assert.equal(
    faceOf([{ ...pipe[0], revolve: { angle: 360, offset: 5 } }], { of: 'pipe', key: 'top' }),
    undefined,
  )
  const known = new Set(['a', 'b-1'])
  for (const good of [
    { of: 'a', key: 'top' },
    { of: 'a~wall', key: '-x' },
    { of: 'b-1~3', key: 'e12' },
  ])
    assert.ok(validFace(good, known))
  for (const bad of [
    null,
    'a',
    {},
    { of: 'c', key: 'top' },
    { of: 'a', key: 'up' },
    { of: 'a~x', key: 'top' },
    { of: 'a', key: 3 },
    { of: ['a'], key: 'top' },
    { of: 'a', key: 'e99999' },
  ])
    assert.equal(validFace(bad, known), false, JSON.stringify(bad))
})
