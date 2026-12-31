import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as S from '../src/sketchTools.ts'
import * as E from '../src/curveEdit.ts'
import { findRegions, regionAt } from '../src/regions.ts'

const dice = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const { line: L, circle: C, rectangle: B } = S
const close = (a, b, tol = 1e-6, why = '') => assert.ok(Math.abs(a - b) <= tol, `${why} ${a} is not ${b}`)
const closed = loop => loop.forEach((c, i) => assert.ok(S.distance(S.endOf(c), S.startOf(loop[(i + 1) % loop.length])) < 2e-6, 'gap'))
const areas = loops => { loops.forEach(closed); return loops.map(l => S.loopArea(l)) }
const kind = loop => S.toShape(loop)?.shape
const box = (w, d, r, rotation = 0) => S.featureCurves({ id: 'f', shape: 'rect', x: 3, y: 4, w, d, radius: r, rotation })

test('circles, slots and rounded rectangles stay what they are', () => {
  for (const d of [-3, -.5, .5, 4]) {
    const [c] = E.offsetLoop([C([1, 2], 5)], d); assert.equal(c[0].kind, 'circle'); close(c[0].r, 5 + d)
    const [s] = E.offsetLoop(S.slot([0, 0], [20, 9], 10), d), f = S.toShape(s); assert.equal(f.shape, 'rect'); close(Math.min(f.w, f.d), 10 + 2 * d); close(f.radius, 5 + d)
    for (const turn of [0, 27]) {
      const [q] = E.offsetLoop(box(30, 20, 4, turn), d), g = S.toShape(q); assert.equal(g.shape, 'rect')
      close(g.w, 30 + 2 * d); close(g.d, 20 + 2 * d); close(g.radius, Math.max(0, 4 + d)); close(g.x, 3); close(g.y, 4)
    }
  }
  // Moving in further than the corner radius leaves square corners.
  const [q] = E.offsetLoop(box(30, 20, 4), -6); assert.equal(q.length, 4); close(S.loopArea(q), 18 * 8)
})

test('nothing is left when it should be gone', () => {
  assert.deepEqual(E.offsetLoop([C([0, 0], 5)], -5), []); assert.deepEqual(E.offsetLoop([C([0, 0], 5)], -9), [])
  for (const d of [-5, -5.001, -30]) assert.deepEqual(E.offsetLoop(B([0, 0], [20, 10]), d), [])
  assert.deepEqual(E.offsetLoop(S.slot([0, 0], [20, 0], 10), -5), []); assert.deepEqual(E.offsetLoop([], 3), []); assert.deepEqual(E.offsetLoop(B([0, 0], [1, 1]), NaN), [])
  close(areas(E.offsetLoop(B([0, 0], [20, 10]), -4.95))[0], 10.1 * .1, 1e-6)
})

test('corners: sharp by default, round on request, needles are cut short', () => {
  close(areas(E.offsetLoop(B([0, 0], [20, 10]), 2))[0], 24 * 14); close(areas(E.offsetLoop(B([0, 0], [20, 10]), 2, { corners: 'round' }))[0], 200 + 120 + Math.PI * 4)
  const hex = S.regularPolygon([0, 0], 6, 10, { flats: true }), [big] = E.offsetLoop(hex, 1.5); assert.equal(big.length, 6)
  for (const l of big) close(S.nearest(l, [0, 0]).d, 11.5, 1e-9, 'a nut with clearance keeps its flats')
  const thorn = S.polygon([[0, 0], [60, 0], [0, 3]]), [t] = E.offsetLoop(thorn, 1); assert.ok(S.boundsOf(t)[2] < 75); closed(t)
})

test('concave outlines, clockwise input, same answer', () => {
  const ell = S.polygon([[0, 0], [20, 0], [20, 8], [8, 8], [8, 20], [0, 20]])
  for (const loop of [ell, [...ell].reverse().map(c => S.reverse(c))]) {
    close(areas(E.offsetLoop(loop, 2))[0], 24 * 24 - 12 * 12); close(areas(E.offsetLoop(loop, -2))[0], 16 * 16 - 12 * 12); assert.deepEqual(E.offsetLoop(loop, -4), [])
  }
})

test('a narrow neck splits, a narrow gap closes', () => {
  const bell = S.polygon([[0, 0], [10, 0], [10, 4], [20, 4], [20, 0], [30, 0], [30, 10], [20, 10], [20, 6], [10, 6], [10, 10], [0, 10]])
  assert.equal(E.offsetLoop(bell, -.9).length, 1); const two = E.offsetLoop(bell, -1.5); assert.equal(two.length, 2); areas(two).forEach(a => close(a, 49)); assert.ok(two.every(l => kind(l) === 'rect'))
  // A keyhole: the slit closes, the room behind it stays as a hole.
  const key = S.polygon([[0, 0], [40, 0], [40, 40], [0, 40], [0, 21], [10, 21], [10, 30], [30, 30], [30, 10], [10, 10], [10, 19], [0, 19]])
  const [outer, hole] = E.offsetLoop(key, 2); close(S.loopArea(outer), 44 * 44); close(S.loopArea(hole), -(16 * 16)); assert.equal(E.offsetLoop(key, 2).length, 2)
  assert.equal(E.offsetLoop(key, 11).length, 1, 'and is gone when filled')
})

test('areas with holes: walls of even thickness', () => {
  const [plate] = findRegions([...B([0, 0], [40, 30]), C([12, 15], 6), ...S.slot([28, 10], [28, 20], 6)])
  const [thin] = E.offsetRegion(plate, -1); assert.equal(thin.holes.length, 2); close(thin.area, 38 * 28 - Math.PI * 49 - (80 + 16 * Math.PI), 1e-6)
  const [thick] = E.offsetRegion(plate, 2); close(thick.area, 44 * 34 - Math.PI * 16 - (20 + Math.PI), 1e-6)
  assert.equal(E.offsetRegion(plate, 3.5)[0].holes.length, 1); assert.equal(E.offsetRegion(plate, 7)[0].holes.length, 0)
})

/** Random simple outline: points around a center, some sides bent into arcs. */
function blob(r, bends = true) {
  const n = 5 + Math.floor(r() * 9), pts = Array.from({ length: n }, (_, i) => S.polar([50, 50], 12 + r() * 32, 360 * (i + r() * .7) / n))
  for (let tries = 0; tries < 20; tries++) {
    const loop = pts.map((p, i) => { const q = pts[(i + 1) % n]; return bends && r() < .5 ? S.arcBulge(p, q, (r() - .5) * .9) : L(p, q) })
    let ok = true
    for (let i = 0; i < n && ok; i++) for (let j = i + 1; j < n && ok; j++) for (const h of S.intersect(loop[i], loop[j])) if (![S.startOf(loop[i]), S.endOf(loop[i])].some(e => S.distance(e, h.p) < 1e-6)) ok = false
    if (ok) return loop
  }
}
// Written apart from the module: distance to fine segments, and an even-odd count for inside.
const fine = loop => { const p = loop.flatMap(c => c.kind === 'line' ? [c.a] : Array.from({ length: 160 }, (_, i) => S.pointAt(c, i / 160))); return p.map((a, i) => [a, p[(i + 1) % p.length]]) }
const gapTo = (segs, [x, y]) => { let m = Infinity; for (const [[ax, ay], [bx, by]] of segs) { const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); m = Math.min(m, Math.hypot(ax + dx * t - x, ay + dy * t - y)) } return m }
const within = (segs, [x, y]) => { let odd = false; for (const [[ax, ay], [bx, by]] of segs) if (ay > y !== by > y && x < ax + (bx - ax) * (y - ay) / (by - ay)) odd = !odd; return odd }

test('random outlines, in and out: every sampled point is on the right side', () => {
  const r = dice(31)
  let looked = 0, split = 0, gone = 0
  for (let i = 0; i < 500; i++) {
    const loop = blob(r)
    if (!loop) continue
    const d = i % 2 ? .2 + r() * 12 : -.2 - r() * 24, out = E.offsetLoop(loop, d, { corners: 'round' }), segs = fine(loop)
    out.forEach(closed)
    if (out.length > 1) split++
    if (!out.length) gone++
    const result = findRegions(out.flat())
    const covered = p => out.filter(l => within(fine(l), p)).length % 2 === 1
    for (let k = 0; k < 60; k++) {
      const p = [r() * 120 - 10, r() * 120 - 10], gap = gapTo(segs, p), side = within(segs, p)
      if (Math.abs(gap - Math.abs(d)) < .03) continue
      assert.equal(covered(p), d > 0 ? side || gap < d : side && gap > -d, `outline ${i}, ${d.toFixed(2)} mm at ${p}`); looked++
    }
    assert.ok(result.length >= out.length - 1 || out.length > 1)
  }
  assert.ok(looked > 20000 && split > 2 && gone > 20, `${looked} points, ${split} split, ${gone} gone`)
})

test('sharp corners keep the distance along every side and never cut in', () => {
  const r = dice(32)
  for (let i = 0; i < 400; i++) {
    const loop = blob(r)
    if (!loop) continue
    const d = (r() < .5 ? -1 : 1) * (.2 + r() * 8), out = E.offsetLoop(loop, d), round = E.offsetLoop(loop, d, { corners: 'round' }), segs = fine(loop)
    for (const l of out) { closed(l); for (const c of l) for (const t of [.02, .5, .98]) assert.ok(gapTo(segs, S.pointAt(c, t)) > Math.abs(d) - .02, `outline ${i}`) }
    // Sharp corners reach further than round ones: more outside, less inside.
    const sum = v => v.reduce((t, l) => t + S.loopArea(l), 0)
    assert.ok(d > 0 ? sum(out) >= sum(round) - 1e-6 : sum(out) <= sum(round) + 1e-6)
  }
})

test('out and back in returns a convex shape to where it was', () => {
  const r = dice(33)
  for (let i = 0; i < 200; i++) {
    const loop = [() => S.regularPolygon([0, 0], 3 + i % 8, 10 + r() * 20, { rotation: r() * 90 }), () => box(10 + r() * 30, 10 + r() * 30, r() * 5, r() * 90), () => S.slot([0, 0], [r() * 30, r() * 30], 5 + r() * 10)][i % 3](), d = .5 + r() * 5
    const [back] = E.offsetLoop(E.offsetLoop(loop, d)[0], -d); close(S.loopArea(back), S.loopArea(loop), 1e-5); assert.equal(back.length, loop.length)
  }
})

test('rounded corners: smooth, inner ones too, never more than fits', () => {
  const ell = S.polygon([[0, 0], [20, 0], [20, 8], [8, 8], [8, 20], [0, 20]]), soft = E.roundLoop(ell, 2)
  closed(soft); assert.equal(soft.filter(c => c.kind === 'arc').length, 6); close(S.loopArea(soft), 256 - 4 * (4 - Math.PI), 1e-9)
  soft.forEach((c, i) => { const n = soft[(i + 1) % soft.length]; close(S.cross(S.tangentAt(c, 1), S.tangentAt(n, 0)), 0, 1e-9, 'smooth') })
  const full = E.roundLoop(B([0, 0], [20, 10]), 5); assert.equal(kind(full), 'rect'); close(S.toShape(full).radius, 5)
  const most = S.toShape(E.roundLoop(B([0, 0], [20, 10]), 50)); assert.equal(most.shape, 'rect'); close(most.radius, 5, 1e-5); close(E.roundLimit(B([0, 0], [20, 10])), 5, 1e-6)
  assert.equal(E.roundLoop(B([0, 0], [20, 10]), 2, [0]).length, 5, 'just one corner')
  assert.equal(E.roundLimit([C([0, 0], 5)]), 0); assert.deepEqual(E.roundLoop([C([0, 0], 5)], 2), [C([0, 0], 5)]); close(E.roundLimit(S.slot([0, 0], [9, 0], 4)), 0)
  const r = dice(34)
  let made = 0
  for (let i = 0; i < 300; i++) {
    const loop = blob(r)
    if (!loop) continue
    const k = .3 + r() * 4, got = E.roundLoop(loop, k); closed(got); made++
    for (let j = 0; j < got.length; j++) { const a = got[j], b = got[(j + 1) % got.length]; close(S.cross(S.tangentAt(a, 1), S.tangentAt(b, 0)), 0, 1e-5, `outline ${i}`) }
  }
  assert.ok(made > 200)
})

test('trim takes the stretch under the finger', () => {
  const lines = [L([0, 0], [30, 0], 'a'), L([10, -5], [10, 5], 'b'), L([20, -5], [20, 5], 'c')]
  const mid = E.trim(lines, [14, .4], 1); assert.deepEqual(mid.curves.map(c => c.id), ['a', 'a.2', 'b', 'c']); assert.deepEqual([mid.piece.a, mid.piece.b], [[10, 0], [20, 0]]); assert.equal(mid.index, 0)
  assert.deepEqual(E.trim(lines, [3, 0], 1).curves[0].a, [10, 0]); assert.equal(E.trim(lines, [3, 0], 1).curves[0].id, 'a')
  assert.equal(E.trim(lines, [10, 4], 1).curves.length, 3); assert.equal(E.trim(lines, [5, 9], 1), undefined)
  assert.equal(E.trim([L([0, 0], [5, 0])], [2, 0], 1).curves.length, 0, 'with nothing in the way all of it goes')
  // Circle and line: the cap goes, the rest stays one arc.
  const cap = E.trim([C([0, 0], 10, 'o'), L([-20, 6], [20, 6], 'l')], [0, 10], 1); assert.equal(cap.curves.length, 2)
  const arc = cap.curves[0]; assert.equal(arc.kind, 'arc'); assert.equal(arc.id, 'o'); close(Math.abs(arc.sweep) + Math.abs(cap.piece.sweep), 360); assert.ok(S.nearest(arc, [0, 10]).d > 1)
  close(findRegions(cap.curves)[0].area, 100 * (Math.PI - Math.acos(.6)) + 6 * 8, 1e-6)
  const across = E.trim([C([0, 0], 10), L([-20, 6], [20, 6])], [0, -10], 1); assert.ok(across.piece.sweep > 180, 'the part through the start point is one stretch')
})

test('trimming leaves everything else and never invents length', () => {
  const r = dice(35)
  for (let i = 0; i < 600; i++) {
    const cs = Array.from({ length: 6 }, (_, k) => [() => L([r() * 60, r() * 60], [r() * 60, r() * 60], 'c' + k), () => C([r() * 60, r() * 60], 4 + r() * 20, 'c' + k), () => S.arc([r() * 60, r() * 60], 4 + r() * 20, r() * 360, r() * 600 - 300, 'c' + k)][Math.floor(r() * 3)]())
    const on = cs[Math.floor(r() * 6)], got = E.trim(cs, S.pointAt(on, r()), .5), sum = v => v.reduce((t, c) => t + S.lengthOf(c), 0)
    close(sum(got.curves) + S.lengthOf(got.piece), sum(cs), 1e-6); assert.equal(new Set(got.curves.map(c => c.id)).size, got.curves.length)
    const rest = got.curves.filter(c => c.id.split('.')[0] === cs[got.index].id)
    for (let k = 1; k < 20; k++) { const p = S.pointAt(got.piece, k / 20); assert.ok(rest.every(c => S.nearest(c, p).d > 1e-9)) }
  }
})

test('extend goes on to the next curve, straight or round', () => {
  const wall = L([30, -9], [30, 9], 'w'), e = E.extend([L([0, 0], [10, 0], 'a'), wall], [9, 0], 2)
  assert.deepEqual([e.curves[0].a, e.curves[0].b], [[0, 0], [30, 0]]); assert.equal(e.curves[0].id, 'a')
  assert.equal(E.extend([L([0, 0], [10, 0]), wall], [1, 0], 2), undefined, 'nothing on that side')
  const start = E.extend([L([10, 0], [0, 0], 'a'), wall], [9, 0], 2); assert.deepEqual([start.curves[0].a, start.curves[0].b], [[30, 0], [0, 0]], 'direction is kept')
  const bow = E.extend([S.arc([0, 0], 10, 0, 60, 'a'), L([-20, 0], [-5, 0])], S.polar([0, 0], 10, 58), 1); close(bow.curves[0].sweep, 180); close(bow.piece.sweep, 120)
  assert.equal(E.extend([C([0, 0], 5), wall], [5, 0], 1), undefined)
  const line = E.extend([L([0, 0], [10, 0]), L([14, 0], [20, 0])], [9, 0], 1); assert.deepEqual(line.curves[0].b, [14, 0], 'two lines in line join end to end')
})

test('two lines meet in a corner, longer or shorter as needed', () => {
  const [a, b] = E.meet(L([0, 0], [10, 0], 'a'), L([15, 5], [15, 20], 'b')); assert.deepEqual([a.b, b.a], [[15, 0], [15, 0]])
  const [c, d] = E.meet(L([0, 0], [20, 0]), L([15, -5], [15, 20])); assert.deepEqual([c.b, d.a], [[15, 0], [15, 0]])
  assert.equal(E.meet(L([0, 0], [10, 0]), L([0, 5], [10, 5])), undefined)
})

test('fast enough to follow a finger', () => {
  const r = dice(36), shapes = Array.from({ length: 50 }, () => blob(r)).filter(Boolean)
  shapes.forEach(l => E.offsetLoop(l, 2))
  let t = performance.now(); shapes.forEach(l => E.offsetLoop(l, -2)); const each = (performance.now() - t) / shapes.length
  const ring = S.polygon(Array.from({ length: 1000 }, (_, i) => S.polar([0, 0], 50 + 5 * Math.sin(i / 9), i * .36)))
  t = performance.now(); const big = E.offsetLoop(ring, 2); const slow = performance.now() - t
  console.log(`   ordinary outline: ${each.toFixed(1)} ms.  1000 sides: ${slow.toFixed(0)} ms`)
  assert.equal(big.length, 1); assert.ok(each < 30)
})
