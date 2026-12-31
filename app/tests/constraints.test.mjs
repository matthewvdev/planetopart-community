import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as S from '../src/sketchTools.ts'
import * as K from '../src/constraints.ts'
import { findRegions } from '../src/regions.ts'

const dice = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const close = (a, b, tol = 1e-6, why = '') => assert.ok(Math.abs(a - b) <= tol, `${why} ${a} is not ${b}`)
const same = (a, b, tol = 1e-6, why = '') => assert.ok(S.distance(a, b) <= tol, `${why} [${a}] is not [${b}]`)
const good = r => { assert.ok(r.ok, r.message); return r.sketch }
const line = (s, id) => { const c = s.curves[id]; return [s.points[c.a], s.points[c.b]] }
const dir = (s, id) => { const [a, b] = line(s, id); return S.sub(b, a) }
const angle = (u, v) => Math.atan2(S.cross(u, v), S.dot(u, v)) * 180 / Math.PI
const radius = (s, id) => K.measure(s, { type: 'radius', curve: id, value: 0 })
/** Independent check of one constraint, written without the solver's own equations. */
function holds(s, c, tol = 1e-5) {
  if (c.reference) return
  const p = id => s.points[id], off = (q, l) => { const [a, b] = line(s, l), u = S.sub(b, a); return Math.abs(S.cross(u, S.sub(q, a))) / Math.hypot(...u) }
  switch (c.type) {
    case 'fixed': return
    case 'coincident': return same(p(c.a), p(c.b), tol)
    case 'horizontal': return close(line(s, c.line)[0][1], line(s, c.line)[1][1], tol)
    case 'vertical': return close(line(s, c.line)[0][0], line(s, c.line)[1][0], tol)
    case 'level': return close(p(c.a)[1], p(c.b)[1], tol)
    case 'upright': return close(p(c.a)[0], p(c.b)[0], tol)
    case 'parallel': return close(Math.sin(angle(dir(s, c.a), dir(s, c.b)) * Math.PI / 180), 0, tol, 'parallel')
    case 'perpendicular': return close(Math.cos(angle(dir(s, c.a), dir(s, c.b)) * Math.PI / 180), 0, tol, 'square')
    case 'collinear': return line(s, c.b).forEach(q => close(off(q, c.a), 0, tol))
    case 'equal': return s.curves[c.a].kind === 'line' ? close(Math.hypot(...dir(s, c.a)), Math.hypot(...dir(s, c.b)), tol) : close(radius(s, c.a), radius(s, c.b), tol)
    case 'concentric': return same(p(s.curves[c.a].c), p(s.curves[c.b].c), tol)
    case 'midpoint': return same(p(c.point), S.between(...line(s, c.line)), tol)
    case 'on': return s.curves[c.curve].kind === 'line' ? close(off(p(c.point), c.curve), 0, tol) : close(S.distance(p(c.point), p(s.curves[c.curve].c)), radius(s, c.curve), tol)
    case 'symmetric': { const m = S.between(p(c.a), p(c.b)); close(off(m, c.line), 0, tol); return close(S.dot(S.sub(p(c.b), p(c.a)), dir(s, c.line)) / Math.hypot(...dir(s, c.line)), 0, tol) }
    case 'tangent': {
      const [a, b] = [c.a, c.b].sort((x, y) => (s.curves[x].kind === 'line' ? 0 : 1) - (s.curves[y].kind === 'line' ? 0 : 1))
      const o = p(s.curves[b].c), r = radius(s, b)
      if (s.curves[a].kind === 'line') return close(off(o, a), r, tol, 'tangent')
      const d = S.distance(o, p(s.curves[a].c)), q = radius(s, a)
      return close(Math.min(Math.abs(d - r - q), Math.abs(d - Math.abs(r - q))), 0, tol, 'tangent circles')
    }
    default: return close(K.measure(s, c), c.value, c.type === 'angle' ? tol * 10 : tol, c.type)
  }
}
const sound = s => {
  s.constraints.forEach(c => holds(s, c))
  for (const c of Object.values(s.curves)) if (c.kind === 'arc') close(S.distance(s.points[c.c], s.points[c.a]), S.distance(s.points[c.c], s.points[c.b]), 1e-6, 'arc')
  return s
}
/** Free floating test pieces: three lines, two circles, an arc and two loose points. */
function pieces(r, spread = 60) {
  const p = () => [r() * spread, r() * spread], s = K.emptySketch(), at = {}
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'o', 'q', 'x', 'y', 'z']) s.points[id] = p()
  Object.assign(s.curves, { L1: { kind: 'line', a: 'a', b: 'b' }, L2: { kind: 'line', a: 'c', b: 'd' }, L3: { kind: 'line', a: 'b', b: 'e' },
    C1: { kind: 'circle', c: 'o', r: 4 + r() * 10 }, C2: { kind: 'circle', c: 'q', r: 4 + r() * 10 } })
  s.points.A0 = [10, 10]; s.points.A1 = S.polar([10, 10], 8, r() * 360); s.points.A2 = S.polar([10, 10], 8, r() * 360)
  s.curves.A = { kind: 'arc', c: 'A0', a: 'A1', b: 'A2' }
  return s
}
const KINDS = [
  { type: 'coincident', a: 'x', b: 'c' }, { type: 'horizontal', line: 'L1' }, { type: 'vertical', line: 'L2' }, { type: 'level', a: 'x', b: 'y' }, { type: 'upright', a: 'x', b: 'z' },
  { type: 'parallel', a: 'L1', b: 'L2' }, { type: 'perpendicular', a: 'L1', b: 'L3' }, { type: 'perpendicular', a: 'L1', b: 'L2' }, { type: 'collinear', a: 'L1', b: 'L2' },
  { type: 'equal', a: 'L1', b: 'L2' }, { type: 'equal', a: 'C1', b: 'C2' }, { type: 'equal', a: 'C1', b: 'A' }, { type: 'tangent', a: 'L1', b: 'C1' }, { type: 'tangent', a: 'C1', b: 'C2' },
  { type: 'tangent', a: 'A', b: 'L2' }, { type: 'concentric', a: 'C1', b: 'A' }, { type: 'midpoint', point: 'x', line: 'L1' }, { type: 'on', point: 'y', curve: 'L2' }, { type: 'on', point: 'y', curve: 'C2' },
  { type: 'on', point: 'z', curve: 'A' }, { type: 'symmetric', a: 'x', b: 'y', line: 'L2' }, { type: 'length', line: 'L1', value: 25 }, { type: 'distance', a: 'x', b: 'y', value: 18 },
  { type: 'distanceX', a: 'x', b: 'y', value: 7 }, { type: 'distanceY', a: 'x', b: 'z', value: 9 }, { type: 'gap', point: 'x', line: 'L1', value: 6 }, { type: 'radius', curve: 'C1', value: 5 },
  { type: 'radius', curve: 'A', value: 12 }, { type: 'diameter', curve: 'C2', value: 9 }, { type: 'angle', a: 'L1', b: 'L3', value: 50 }, { type: 'angle', a: 'L1', b: 'L2', value: 120 }
]

test('reported slopes match numeric ones for every kind', () => {
  const r = dice(1)
  for (const c of KINDS) for (let i = 0; i < 40; i++) {
    const s = pieces(r); s.constraints.push({ ...c, id: 'k' })
    const e = K.slopeError(s)
    assert.ok(e < 1e-3, `${c.type}: ${e}`)
  }
})

test('each kind comes true from any starting position', () => {
  const r = dice(2)
  for (const c of KINDS) for (let i = 0; i < 60; i++) {
    const got = K.add(pieces(r), c)
    assert.ok(got.ok, `${c.type}: ${got.message}`)
    sound(got.sketch)
  }
})

test('nothing moves that does not have to', () => {
  const s = pieces(dice(3)), n = good(K.add(s, { type: 'length', line: 'L1', value: 25 }))
  for (const id of ['c', 'd', 'o', 'q', 'x', 'y', 'z', 'A0', 'A1', 'A2']) assert.deepEqual(n.points[id], s.points[id])
  assert.deepEqual(n.points.a, s.points.a, 'the first end of a dimension stays put')
  assert.equal(JSON.stringify(s), JSON.stringify(pieces(dice(3))), 'the input is not touched')
})

test('several at once: shaken sketches settle back onto all their constraints', () => {
  const r = dice(4)
  let tried = 0
  for (let i = 0; i < 1500; i++) {
    // Start from a sketch where a handful of constraints are true, by adding them one by one.
    let s = pieces(r)
    for (let k = 0; k < 7; k++) { const got = K.add(s, KINDS[Math.floor(r() * KINDS.length)]); if (got.ok) s = got.sketch }
    sound(s)
    const shaken = { ...s, points: Object.fromEntries(Object.entries(s.points).map(([id, p]) => [id, [p[0] + r() * 6 - 3, p[1] + r() * 6 - 3]])) }
    const got = K.solve(shaken)
    assert.ok(got.ok, got.message + ' ' + s.constraints.map(c => c.type)); sound(got.sketch); tried++
  }
  assert.equal(tried, 1500)
})

const box = () => K.fromCurves(S.rectangle([0, 0], [20, 10]).map((l, i) => ({ ...l, id: ['bottom', 'right', 'top', 'left'][i] })))

test('getting unstuck in one place leaves the rest alone', () => {
  const r = dice(14)
  for (let i = 0; i < 400; i++) {
    let s = pieces(r)
    for (const c of [KINDS[0], KINDS[8], KINDS[5], KINDS[20]]) { const got = K.add(s, c); if (got.ok) s = got.sketch }
    const far = K.add(s, { type: 'radius', curve: 'C2', value: 5 + r() })
    for (const id of ['a', 'b', 'c', 'd', 'e', 'x', 'y', 'z', 'A0', 'A1', 'A2']) same(far.sketch.points[id], s.points[id], 1e-6, id)
  }
})

test('a rectangle: freedom counts down to nothing', () => {
  let s = box()
  assert.deepEqual(s.constraints.map(c => c.type), ['horizontal', 'vertical', 'horizontal', 'vertical'])
  assert.equal(K.status(s).freedom, 4)
  s = good(K.add(s, { type: 'length', line: 'bottom', value: 30, id: 'w' })); assert.equal(K.status(s).freedom, 3)
  s = good(K.add(s, { type: 'length', line: 'left', value: 12, id: 'h' })); assert.equal(K.status(s).freedom, 2); assert.equal(K.status(s).free.length, 4)
  s = good(K.add(s, { type: 'fixed', point: 'p1' })); assert.deepEqual(K.status(s), { freedom: 0, free: [] })
  assert.deepEqual(Object.values(s.points).map(p => p.map(v => +v.toFixed(9))), [[0, 0], [30, 0], [30, 12], [0, 12]])
  s = good(K.edit(s, 'w', 45)); assert.deepEqual(s.points.p1, [0, 0]); same(s.points.p3, [45, 12])
  const [region] = findRegions(K.toCurves(s)); close(region.area, 540, 1e-6)
})

test('freedom of familiar shapes', () => {
  const f = s => K.status(s).freedom, only = c => K.fromCurves(c, { rules: false })
  assert.equal(f(only([S.line([0, 0], [10, 3])])), 4); assert.equal(f(only([S.circle([0, 0], 5)])), 3); assert.equal(f(only([S.arc([0, 0], 5, 20, 100)])), 5)
  let t = only(S.polygon([[0, 0], [10, 0], [3, 8]])); assert.equal(f(t), 6)
  ;['l1', 'l2', 'l3'].forEach((id, i) => { t = good(K.add(t, { type: 'length', line: id, value: 10 + i })) }); assert.equal(f(t), 3, 'a triangle with three sides can only move and turn')
  // A slot: two ends and a width. Its round ends share one radius.
  assert.equal(f(K.fromCurves(S.slot([0, 0], [20, 7], 6))), 5)
})

test('what cannot be is refused, named, and changes nothing', () => {
  let s = good(K.add(box(), { type: 'length', line: 'bottom', value: 30, id: 'w' }))
  const no = K.add(s, { type: 'length', line: 'top', value: 40 })
  assert.equal(no.ok, false); assert.equal(no.sketch, s); assert.ok(no.conflicts.includes('w')); assert.equal(no.message, 'That does not fit with length 30 mm.')
  const already = K.add(s, { type: 'length', line: 'top', value: 30 })
  assert.ok(already.ok && already.sketch.constraints.at(-1).reference); assert.match(already.message, /reference/)
  // The reference follows when the real one changes, and cannot be typed into.
  const wider = good(K.edit(already.sketch, 'w', 33)); close(wider.constraints.at(-1).value, 33)
  assert.equal(K.edit(already.sketch, already.sketch.constraints.at(-1).id, 50).ok, false)
  assert.equal(K.add(s, { type: 'vertical', line: 'bottom' }).ok, false, 'level and upright at once would shrink it to nothing')
  const tri = K.fromCurves(S.polygon([[0, 0], [10, 0], [5, 8]]))
  let q = good(K.add(tri, { type: 'length', line: 'l1', value: 10 })); q = good(K.add(q, { type: 'length', line: 'l2', value: 4 }))
  const far = K.add(q, { type: 'length', line: 'l3', value: 20 }); assert.equal(far.ok, false); assert.match(far.message, /length 10 mm, length 4 mm/)
  for (const v of [0, -5, NaN, Infinity]) assert.equal(K.add(s, { type: 'length', line: 'left', value: v }).ok, false)
  assert.equal(K.add(s, { type: 'length', line: 'nope', value: 3 }).ok, false); assert.equal(K.add(s, { type: 'tangent', a: 'top', b: 'left' }).ok, false)
})

test('a short side is never shrunk away to make things fit', () => {
  const s = { points: { a: [41.5, 7.5], b: [45.5, 41.6], c: [46.4, 29], d: [48.6, 31.5] }, curves: { long: { kind: 'line', a: 'a', b: 'b' }, short: { kind: 'line', a: 'c', b: 'd' } }, constraints: [] }
  const got = sound(good(K.add(good(K.add(s, { type: 'vertical', line: 'short' })), { type: 'collinear', a: 'long', b: 'short' })))
  assert.ok(Math.hypot(...dir(got, 'short')) > 1); assert.ok(Math.hypot(...dir(got, 'long')) > 20)
})

test('already true rules are accepted quietly', () => {
  const got = K.add(box(), { type: 'parallel', a: 'top', b: 'bottom' })
  assert.ok(got.ok); assert.equal(K.status(got.sketch).freedom, 4); assert.equal(got.message, 'That was already true.')
  sound(good(K.solve(got.sketch)))
})

test('dragging a corner: the hand is followed exactly, the opposite corner stays', () => {
  let s = box()
  for (const to of [[25, 14], [31.5, 9.25], [12, 30]]) {
    s = sound(K.drag(s, 'p3', to)); same(s.points.p3, to, 1e-9); same(s.points.p1, [0, 0], 1e-9)
  }
  const pinned = good(K.add(good(K.add(good(K.add(box(), { type: 'fixed', point: 'p1' })), { type: 'length', line: 'bottom', value: 20 })), { type: 'length', line: 'left', value: 10 }))
  same(K.drag(pinned, 'p3', [90, 90]).points.p3, [20, 10], 1e-6, 'fully defined does not move')
  const slides = K.drag(good(K.add(good(K.add(box(), { type: 'fixed', point: 'p1' })), { type: 'length', line: 'bottom', value: 20 })), 'p3', [90, 33])
  same(slides.points.p3, [20, 33], .3, 'the width is set, the height follows')
})

test('a four-bar linkage swings all the way round without jumping', () => {
  let s = K.fromCurves([S.line([0, 0], [0, 10], 'crank'), S.line([0, 10], [40, 25], 'rod'), S.line([40, 25], [40, 0], 'rocker')], { rules: false })
  s = good(K.add(s, { type: 'fixed', point: 'p1' })); s = good(K.add(s, { type: 'fixed', point: 'p4' }))
  for (const l of ['crank', 'rod', 'rocker']) s = good(K.add(s, { type: 'length', line: l, value: Math.hypot(...dir(s, l)) }))
  assert.equal(K.status(s).freedom, 1)
  let largest = 0
  for (let a = 90; a <= 90 + 720; a += 5) {
    const next = sound(K.drag(s, 'p2', S.polar([0, 0], 10, a)))
    largest = Math.max(largest, S.distance(next.points.p3, s.points.p3)); s = next
    same(s.points.p2, S.polar([0, 0], 10, a), 1e-3)
    assert.ok(S.cross(dir(s, 'rod'), dir(s, 'rocker')) < 0, 'elbow stays on its side')
  }
  assert.ok(largest < 2, `rocker jumped ${largest}`)
})

test('typing very different sizes keeps the shape the right way up', () => {
  const r = dice(5)
  for (let i = 0; i < 150; i++) {
    const p = [[0, 0], [20 + r() * 10, r() * 6], [25 + r() * 5, 20 + r() * 9], [2 + r() * 5, 15 + r() * 9]]
    let s = K.fromCurves(S.polygon(p), { rules: false })
    s = good(K.add(s, { type: 'fixed', point: 'p1' })); s = good(K.add(s, { type: 'horizontal', line: 'l1' }))
    s = good(K.add(s, { type: 'angle', a: 'l1', b: 'l4', value: 90 })); s = good(K.add(s, { type: 'length', line: 'l1', value: 25, id: 'w' }))
    s = good(K.add(s, { type: 'length', line: 'l4', value: 18, id: 'h' }))
    for (const [id, v] of [['w', 2 + r() * 120], ['h', 2 + r() * 120], ['w', 25]]) {
      const got = K.edit(s, id, v)
      assert.ok(got.ok, got.message); s = sound(got.sketch)
      assert.ok(S.dot(dir(s, 'l1'), [1, 0]) > 0 && S.cross(dir(s, 'l1'), S.sub(s.points.p4, s.points.p1)) > 0, 'flipped')
    }
  }
})

test('smooth joins survive changes: slot, rounded box, belt', () => {
  let s = K.fromCurves(S.slot([0, 0], [30, 0], 10))
  assert.equal(s.constraints.filter(c => c.type === 'tangent').length, 4)
  const arcs = Object.keys(s.curves).filter(id => s.curves[id].kind === 'arc')
  s = sound(good(K.add(s, { type: 'radius', curve: arcs[0], value: 8, id: 'r' })))
  arcs.forEach(id => close(radius(s, id), 8))
  s = sound(good(K.edit(s, 'r', 3))); close(findRegions(K.toCurves(s))[0].outer.length, 4)
  // A line that touches two circles stays touching both while one grows.
  let belt = K.fromCurves([S.circle([0, 0], 10, 'big'), S.circle([50, 0], 6, 'small'), S.line([0, 11], [50, 7], 'top')])
  belt = good(K.add(belt, { type: 'tangent', a: 'top', b: 'big' })); belt = good(K.add(belt, { type: 'tangent', a: 'top', b: 'small' }))
  belt = good(K.add(belt, { type: 'radius', curve: 'big', value: 15 })); sound(belt)
})

test('resize pulls a circle or an arc and respects what is set', () => {
  let s = K.fromCurves([S.circle([0, 0], 5, 'c'), S.circle([30, 0], 8, 'd')]); s = good(K.add(s, { type: 'equal', a: 'c', b: 'd' }))
  s = K.resize(s, 'c', 12); close(radius(s, 'c'), radius(s, 'd')); assert.ok(radius(s, 'c') > 7)
  const set = good(K.add(s, { type: 'diameter', curve: 'c', value: 9 })); close(radius(K.resize(set, 'c', 40), 'c'), 4.5)
  close(radius(K.resize(K.fromCurves([S.arc([0, 0], 5, 0, 90, 'a')]), 'a', 9), 'a'), 9, 1e-6)
})

test('curves go in and come back the same, and share corners', () => {
  const r = dice(6)
  for (let i = 0; i < 300; i++) {
    const loop = [() => S.slot([r() * 40, r() * 40], [r() * 40, r() * 40], 4 + r() * 9), () => S.regularPolygon([r() * 9, r() * 9], 3 + i % 6, 5 + r() * 20, { rotation: r() * 90 }),
      () => S.arcSlot(S.arc([0, 0], 20 + r() * 9, r() * 360, 30 + r() * 200), 6), () => S.rectangle([0, 0], [5 + r() * 30, 5 + r() * 30])][i % 4]()
    const s = K.fromCurves(loop), back = K.toCurves(s)
    assert.equal(Object.keys(s.points).length, loop.length + loop.filter(c => c.kind === 'arc').length - (i % 4 === 2 ? 1 : 0))
    assert.deepEqual(JSON.parse(JSON.stringify(s)), s)
    const area = c => findRegions(c).reduce((t, q) => t + q.area, 0)
    close(area(back), area(loop), 1e-6); sound(s); assert.ok(K.solve(s).ok)
  }
  assert.equal(new Set(Object.keys(K.fromCurves([{ ...S.line([0, 0], [1, 0]), id: 'x' }, { ...S.line([2, 0], [3, 0]), id: 'x' }]).curves)).size, 2, 'repeated ids are renamed')
})

test('quick enough to follow a finger', () => {
  // A comb of 40 teeth: 160 lines, all level or upright, equal widths, a few numbers.
  const pts = [[0, 0]]
  for (let i = 0; i < 40; i++) { const x = i * 10; pts.push([x, 20], [x + 5, 20], [x + 5, 5], [x + 10, 5]) }
  let s = K.fromCurves(pts.slice(1).map((p, i) => S.line(pts[i], p)))
  const wide = Object.keys(s.curves).filter((_, i) => i % 4 === 1)
  s = { ...s, constraints: [...s.constraints, ...wide.slice(1).map((b, i) => ({ type: 'equal', a: wide[0], b, id: 'e' + i }))] }
  let t = performance.now(); const moves = 30
  for (let i = 0; i < moves; i++) s = K.drag(s, 'p3', [5 + i * .1, 20 + i * .1])
  const each = (performance.now() - t) / moves
  t = performance.now(); const st = K.status(s); const look = performance.now() - t
  sound(s)
  let small = box(); t = performance.now(); for (let i = 0; i < 200; i++) small = K.drag(small, 'p3', [20 + i * .1, 10]); const tiny = (performance.now() - t) / 200
  console.log(`   rectangle: ${tiny.toFixed(2)} ms a move.  ${Object.keys(s.curves).length} lines, ${s.constraints.length} constraints: ${each.toFixed(1)} ms a move, status ${look.toFixed(0)} ms, freedom ${st.freedom}`)
  assert.ok(each < 60, String(each))
})
