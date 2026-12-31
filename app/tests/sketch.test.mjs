import test from 'node:test'
import assert from 'node:assert/strict'
import * as S from '../src/sketchTools.ts'
import * as C from '../src/constraints.ts'
import * as K from '../src/sketch.ts'
import { extend, trim } from '../src/curveEdit.ts'

const near = (a, b, tol = 1e-6, why = '') => assert.ok(Math.abs(a - b) <= tol, `${why} ${a} should be ${b}`)
const at = (p, q, tol = 1e-6) => assert.ok(p && S.distance(p, q) <= tol, `${p} should be ${q}`)
const seeded = seed => () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
const freeze = v => { if (v && typeof v === 'object' && !Object.isFrozen(v)) { Object.freeze(v); Object.values(v).forEach(freeze) } return v }
const box4 = s => K.areas(s)[0].box.map(n => Math.round(n * 1e4) / 1e4 + 0)
const last = s => Object.keys(s.curves).at(-1)
const pointAt = (s, p) => Object.keys(s.points).find(k => S.distance(s.points[k], p) < 1e-6)
const lineAt = (s, a, b) => Object.keys(s.curves).find(k => { const c = s.curves[k]; return c.kind === 'line' && [[a, b], [b, a]].some(([p, q]) => S.distance(s.points[c.a], p) < 1e-6 && S.distance(s.points[c.b], q) < 1e-6) })
const sizes = s => K.areas(s).map(a => +a.area.toFixed(4))
const taps = (s, tool, ...points) => { let p = K.pen(tool), closed = false; for (const q of points) ({ sketch: s, pen: p, closed } = K.tap(freeze(s), p, q)); return { s, p, closed } }
const box = (w = 30, h = 20) => taps(K.newSketch(), 'line', [0, 0], [w, 0], [w, h], [0, h], [0, 0]).s

/** Everything that must be true of a sketch, whatever was done to it. */
function sound(s, why = '') {
  assert.equal(s.version, 1, why)
  const names = [...Object.keys(s.points), ...Object.keys(s.curves), ...s.constraints.map(c => c.id)]
  assert.equal(new Set(names).size, names.length, `${why}: a name is used twice`)
  assert.ok(s.next > Math.max(0, ...names.map(k => +k.slice(1).replace(/\D.*/, ''))), `${why}: next is too low`)
  const used = new Set()
  for (const [k, c] of Object.entries(s.curves)) {
    for (const p of c.kind === 'line' ? [c.a, c.b] : c.kind === 'circle' ? [c.c] : [c.a, c.b, c.c]) { assert.ok(s.points[p], `${why}: ${k} lost ${p}`); used.add(p) }
    if (c.kind === 'arc') near(S.distance(s.points[c.c], s.points[c.a]), S.distance(s.points[c.c], s.points[c.b]), 1e-4, `${why}: ${k} is no arc`)
    if (c.kind === 'circle') assert.ok(c.r > 0 && Number.isFinite(c.r), why)
  }
  for (const c of s.constraints) for (const [k, v] of Object.entries(c)) if (typeof v === 'string' && k !== 'id' && k !== 'type') { assert.ok(s.points[v] || s.curves[v], `${why}: ${c.type} names ${v}, which is gone`); used.add(v) }
  for (const [k, p] of Object.entries(s.points)) { assert.ok(p.every(Number.isFinite), `${why}: ${k} is ${p}`); assert.ok(used.has(k), `${why}: ${k} belongs to nothing`) }
  // All rules are true: the solver has nothing left to move.
  const r = C.solve(s)
  assert.ok(r.ok, `${why}: ${r.message}`)
  let off = 0
  for (const [k, p] of Object.entries(r.sketch.points)) { const d = S.distance(p, s.points[k]); off = Math.max(off, d); assert.ok(d < .01, `${why}: ${k} would still move ${d}`) }
  for (const c of s.constraints) if (C.isDimension(c)) near(C.measure(s, c), c.value, 1e-4, `${why}: ${c.type}`)
  return off
}

test('four taps and the first point again make a box that stays a box', () => {
  const { s, p, closed } = taps(K.newSketch(), 'line', [0, 0], [30, 0], [30, 20], [0, 20], [0, 0])
  assert.ok(closed)
  assert.deepEqual(p, K.pen('line'))
  assert.equal(Object.keys(s.points).length, 4)
  assert.deepEqual(sizes(s), [600])
  assert.deepEqual(s.constraints.map(c => c.type), ['horizontal', 'vertical', 'horizontal', 'vertical'])
  const t = K.dragPoint(s, pointAt(s, [30, 20]), [42, 31])
  assert.deepEqual(sizes(t), [42 * 31])
  sound(t)
})

test('the pen: preview is what the tap adds, a double tap ends the chain, the tool can change on the way', () => {
  let { s, p } = taps(K.newSketch(), 'line', [0, 0], [20, 0])
  assert.deepEqual(K.preview(s, p, [20, 10]), [S.line([20, 0], [20, 10])])
  at(K.headingAt(s, [20, 0]), [1, 0])
  p = { ...p, tool: 'bend' }
  const shown = K.preview(s, p, [20, 10])
  ;({ sketch: s, pen: p } = K.tap(s, p, [20, 10]))
  assert.equal(s.curves[last(s)].kind, 'arc')
  at(S.pointAt(K.curves(s).at(-1), .5), S.pointAt(shown[0], .5))
  near(S.pointAt(shown[0], .5)[0], 25)
  assert.ok(s.constraints.some(c => c.type === 'tangent'))
  p = { ...p, tool: 'line' }
  ;({ sketch: s, pen: p } = K.tap(s, p, [0, 10]))
  p = { ...p, tool: 'bend' }
  const end = K.tap(s, p, [0, 0])
  assert.ok(end.closed)
  near(K.areas(end.sketch)[0].area, 200 + Math.PI * 25, 1e-9)
  // It was drawn as a slot, so it stays one: both ends keep one size.
  const wide = K.setSize(end.sketch, last(end.sketch), 8)
  assert.ok(wide.ok)
  near(K.areas(wide.sketch)[0].box[3] - K.areas(wide.sketch)[0].box[1], 16, 1e-6)
  sound(wide.sketch)
  const over = K.tap(s, p, [0, 10])
  assert.equal(over.sketch, s)
  assert.deepEqual(over.pen, K.pen('bend'))
})

test('arcs by three points, circles and rectangles by two', () => {
  const { s, p } = taps(K.newSketch(), 'arc', [0, 0], [20, 0], [10, 6], [40, 0], [30, -6])
  assert.equal(Object.keys(s.curves).length, 2)
  for (const q of [[0, 0], [10, 6], [20, 0], [30, -6], [40, 0]]) near(Math.min(...K.curves(s).map(c => S.nearest(c, q).d)), 0)
  at(K.penAt(s, p)[0], [40, 0])
  const c = taps(K.newSketch(), 'circle', [5, 5], [8, 9])
  assert.ok(c.closed)
  near(K.areas(c.s)[0].area, Math.PI * 25, 1e-9)
  const r = taps(c.s, 'rectangle', [20, 0], [50, 30])
  assert.ok(r.closed)
  near(K.areas(r.s)[0].area, 900, 1e-9)
  // Three points in a row are a line, not an arc without end.
  assert.equal(taps(K.newSketch(), 'arc', [0, 0], [20, 0], [10, 0]).s.curves.l3?.kind, 'line')
  // Nothing usable, nothing added.
  const s0 = K.newSketch()
  for (const n of [K.addLine(s0, [1, 1], [1, 1]), K.addCircle(s0, [0, 0], 0), K.addCircle(s0, [0, 0], NaN), K.addLine(s0, [0, 0], [Infinity, 0]), K.add(s0, [])]) assert.equal(n, s0)
  const one = K.addLine(s0, [0, 0], [10, 0])
  assert.equal(K.addLine(one, [10, 0], [0, 0]), one)
})

test('changing the tool in the middle of an arc', () => {
  let { s, p } = taps(K.newSketch(), 'arc', [0, 0], [20, 0])
  p = { ...p, tool: 'line' }
  assert.deepEqual(K.preview(s, p, [5, 9]), [S.line([0, 0], [5, 9])])
  ;({ sketch: s, pen: p } = K.tap(s, p, [5, 9]))
  assert.deepEqual(Object.values(s.curves).map(c => c.kind), ['line'])
  at(K.penAt(s, p)[0], [5, 9])
})

test('a loose end dropped on another end, a middle or a curve stays there', () => {
  let s = K.add(K.newSketch(), [S.line([0, 0], [30, 0]), S.line([30, 0], [30, 20]), S.line([30, 20], [0, 20]), S.line([0, 20], [3, 6])])
  const loose = pointAt(s, [3, 6])
  assert.equal(K.land(s, loose), s)
  s = K.land(freeze(K.dragPoint(s, loose, [0, 0])), loose)
  assert.deepEqual(sizes(s), [600])
  s = K.dragPoint(freeze(s), pointAt(s, [30, 0]), [40, -5])
  assert.deepEqual(sizes(s), [1000])
  sound(s)
  assert.equal(K.land(s, loose), s)
  let t = K.add(K.newSketch(), [S.line([0, 0], [30, 0]), S.line([9, 9], [15, 5]), S.circle([50, 0], 5)])
  const end = pointAt(t, [15, 5]), base = lineAt(t, [0, 0], [30, 0])
  t = K.land(K.dragPoint(t, end, [15, 0]), end)
  t = K.move(freeze(t), [base], [0, 8])
  at(t.points[end], [15, 8]); sound(t)
  const free = pointAt(t, [9, 9]), round = K.land(K.dragPoint(t, free, [50, 5]), free)
  near(S.distance(K.setSize(round, last(round), 14).sketch.points[free], [50, 0]), 7, 1e-6)
})

test('undo and redo, and undo while drawing goes on from the corner before', () => {
  let h = K.history(K.newSketch()), p = K.pen('line')
  const tap = q => { const r = K.tap(h.now, p, q); p = r.pen; h = K.commit(h, r.sketch); return r }
  tap([0, 0]); tap([30, 0]); tap([30, 20])
  assert.equal(h.past.length, 2)
  tap([99, 99])
  h = K.undo(h)
  at(K.penAt(h.now, p)[0], [30, 20])
  tap([0, 20])
  assert.ok(tap([0, 0]).closed)
  assert.deepEqual(sizes(h.now), [600])
  const full = h.now
  for (let i = 0; i < 9; i++) h = K.undo(h)
  assert.deepEqual(h.now, K.newSketch())
  assert.equal(K.undo(h), h)
  for (let i = 0; i < 9; i++) h = K.redo(h)
  assert.equal(h.now, full)
  assert.equal(K.commit(h, h.now), h)
  h = K.undo(h)
  assert.equal(K.commit(h, K.addCircle(h.now, [5, 5], 1)).future.length, 0)
  let long = K.history(K.newSketch())
  for (let i = 1; i < 200; i++) long = K.commit(long, K.addCircle(long.now, [0, 0], i))
  assert.equal(long.past.length, 100)
})

test('type a size while drawing and the chain goes on from the moved corner', () => {
  let { s, p } = taps(K.newSketch(), 'line', [0, 0], [31.4, 0])
  s = K.setSize(s, last(s), 40).sketch
  at(K.penAt(s, p)[0], [40, 0])
  ;({ sketch: s, pen: p } = K.tap(s, p, [40, 11]))
  assert.ok(lineAt(s, [40, 0], [40, 11]))
  s = K.setSize(s, last(s), 25).sketch
  at(K.penAt(s, p)[0], [40, 25])
  sound(s)
})

test('trim keeps the name, the rules that still hold, and what the cut end rests on', () => {
  let s = K.addLine(box(), [-10, 8], [45, 8])
  const cut = last(s)
  assert.deepEqual(sizes(s), [360, 240])
  assert.deepEqual(K.trimPiece(s, [40, 8], 1), S.line([30, 8], [45, 8], cut))
  s = K.trimAt(freeze(s), [40, 8], 1)
  s = K.trimAt(freeze(s), [-5, 8], 1)
  assert.ok(s.curves[cut])
  assert.deepEqual(sizes(s), [360, 240])
  sound(s)
  // The shelf stays attached when the box grows.
  const t = K.dragPoint(s, pointAt(s, [30, 20]), [50, 40])
  assert.deepEqual(sizes(t), [50 * 32, 50 * 8])
  assert.deepEqual(K.areas(t).map(a => a.id).sort(), K.areas(s).map(a => a.id).sort())
  // Taking the middle out leaves two pieces in line.
  let u = K.addLine(K.addLine(K.addLine(K.newSketch(), [0, 0], [30, 0]), [10, -5], [10, 5]), [20, -5], [20, 5])
  const id = Object.keys(u.curves)[0]
  u = K.trimAt(freeze(u), [15, 0], 1)
  assert.equal(Object.keys(u.curves).length, 4)
  assert.ok(lineAt(u, [0, 0], [10, 0]) === id && lineAt(u, [20, 0], [30, 0]))
  sound(u)
  const lifted = K.dragPoint(u, pointAt(u, [0, 0]), [0, 3])
  near(lifted.points[pointAt(u, [30, 0])][1], 3)
  assert.equal(K.trimAt(u, [15, 0], 1), u)
})

test('trim two circles into one outline, and the size rule survives', () => {
  let s = K.addCircle(K.addCircle(K.newSketch(), [0, 0], 10), [12, 0], 10)
  const [a, b] = Object.keys(s.curves)
  s = K.setSize(s, a, 20).sketch
  assert.equal(K.areas(s).length, 3)
  s = K.trimAt(freeze(s), [10, 0], 1)
  s = K.trimAt(freeze(s), [2, 0], 1)
  assert.deepEqual(Object.values(s.curves).map(c => c.kind), ['arc', 'arc'])
  assert.deepEqual(Object.keys(s.curves), [a, b])
  assert.equal(K.areas(s).length, 1)
  assert.ok(s.constraints.some(c => c.type === 'diameter' && c.curve === a))
  sound(s)
})

test('extend, erase, and markers where an outline is still open', () => {
  let s = K.newSketch()
  s = K.add(s, [S.line([0, 0], [30, 0]), S.line([30, 0], [30, 20]), S.line([30, 20], [0, 20]), S.line([0, 20], [0, 6])])
  assert.equal(K.areas(s).length, 0)
  const open = K.gaps(s, 10)
  assert.equal(open.length, 2)
  at(open.find(g => S.distance(g.p, [0, 6]) < 1e-6).to, [0, 0])
  const t = K.extendAt(freeze(s), [0, 7], 1)
  assert.deepEqual(sizes(t), [600])
  assert.equal(Object.keys(t.points).length, 4)
  assert.equal(K.gaps(t, 10).length, 0)
  sound(t)
  const e = K.erase(freeze(t), [lineAt(t, [30, 0], [30, 20])])
  assert.equal(Object.keys(e.curves).length, 3)
  assert.equal(K.areas(e).length, 0)
  sound(e)
  assert.equal(K.erase(e, ['nothing']), e)
  assert.deepEqual(K.erase(e, Object.keys(e.curves)).points, {})
})

test('a rounded box keeps its outside size, whatever is changed afterwards', () => {
  let s = box()
  const [low, right] = Object.keys(s.curves)
  s = K.setSize(K.setSize(s, low, 30).sketch, right, 20).sketch
  const corners = [[30, 20], [0, 20], [0, 0], [30, 0]].map(p => pointAt(s, p))
  near(K.cornerLimit(s, corners[0]), 20, 1e-6)
  for (const p of corners) s = K.roundCorner(freeze(s), p, 4)
  near(K.areas(s)[0].area, 600 - (4 - Math.PI) * 16, 1e-9)
  sound(s)
  const arcs = Object.keys(s.curves).filter(k => s.curves[k].kind === 'arc')
  // One corner gets bigger: nothing else moves.
  let t = K.setSize(freeze(s), arcs[0], 9)
  assert.ok(t.ok, t.message)
  assert.deepEqual(box4(t.sketch), [0, 0, 30, 20])
  sound(t.sketch)
  t = K.setSize(t.sketch, arcs[0], 3)
  near(K.areas(t.sketch)[0].area, 600 - (1 - Math.PI / 4) * (9 + 3 * 16), 1e-6)
  // Tied together, they all change.
  let q = s
  for (const k of arcs.slice(1)) q = K.constrain(q, { type: 'equal', a: arcs[0], b: k }).sketch
  near(K.radiusLimit(q, arcs[1]), 9.99, 1e-6)
  q = K.setRadius(freeze(q), arcs[2], 7)
  near(K.areas(q)[0].area, 600 - (4 - Math.PI) * 49, 1e-6)
  assert.deepEqual(box4(q), [0, 0, 30, 20])
  sound(q)
  // Too much is said plainly and changes nothing.
  const no = K.setSize(q, arcs[0], 12)
  assert.equal(no.ok, false)
  assert.equal(no.message, 'The largest radius that fits here is 9.99 mm.')
  assert.equal(no.sketch, q)
  // The outside size still answers to its number.
  const w = q.constraints.find(c => C.isDimension(c) && Math.abs(c.value - 30) < 1e-6)
  const big = K.setDimension(freeze(q), w.id, 80)
  assert.ok(big.ok, big.message)
  assert.deepEqual(box4(big.sketch).map((n, i, b) => n - b[i % 2]), [0, 0, 80, 20])
  sound(big.sketch)
  // Without its number the hidden corner is not kept.
  const free = K.unconstrain(q, w.id)
  assert.ok(Object.keys(free.points).length < Object.keys(q.points).length)
  sound(free)
})

test('dragging curves: lines move, circles and rounded corners resize, free arcs bend', () => {
  let s = box()
  const right = lineAt(s, [30, 0], [30, 20])
  s = K.dragCurve(freeze(s), right, [30, 10], [44, 10])
  assert.deepEqual(sizes(s), [880])
  // The side of a box never slides along itself, not even when a snapped position follows a raw one.
  for (const [from, to] of [[[44, 9.848], [54, 10]], [[44, 3], [54, 17]]]) assert.deepEqual(box4(K.dragCurve(freeze(s), right, from, to)), [0, 0, 54, 20])
  const alone = K.dragCurve(K.addLine(K.newSketch(), [0, 0], [10, 0]), 'l3', [5, 0], [8, 4])
  at(alone.points.p1, [3, 4]); at(alone.points.p2, [13, 4])
  const c = K.addCircle(s, [10, 10], 3), ring = last(c)
  near(K.dragCurve(freeze(c), ring, [13, 10], [10, 15]).curves[ring].r, 5)
  let r = K.roundCorner(s, pointAt(s, [44, 20]), 5)
  const bend = last(r), hit = S.pointAt(K.curves(r).at(-1), .5), to = S.add(hit, [-1, -1])
  r = K.dragCurve(freeze(r), bend, hit, to)
  near(S.nearest(K.curves(r).at(-1), to).d, 0)
  assert.deepEqual(box4(r), [0, 0, 44, 20])
  sound(r)
  let a = K.addArc(K.newSketch(), [0, 0], [10, 4], [20, 0])
  for (const p of [[10, 9], [8, 2], [11, -3], [10, 6]]) {
    a = K.dragCurve(freeze(a), last(a), [0, 0], p)
    near(S.nearest(K.curves(a)[0], p).d, 0, 1e-6)
    assert.ok(pointAt(a, [0, 0]) && pointAt(a, [20, 0]))
    sound(a)
  }
  // The round end of a slot moves along and takes the sides with it.
  let slot = K.add(K.newSketch(), S.slot([0, 0], [30, 0], 10))
  const end = Object.keys(slot.curves).find(k => slot.curves[k].kind === 'arc' && slot.points[slot.curves[k].c][0] > 20)
  slot = K.dragCurve(freeze(slot), end, [35, 0], [47, 0])
  near(K.areas(slot)[0].area, 420 + Math.PI * 25, 1e-6)
  assert.deepEqual(box4(K.dragCurve(slot, end, [46.7, .3], [50, 0])), [-5, -5, 50, 5])
  sound(slot)
  // What is held by numbers does not give way.
  let fixed = K.setSize(K.setSize(box(), 'l3', 30).sketch, 'l6', 20).sketch
  fixed = K.constrain(fixed, { type: 'fixed', point: 'p1' }).sketch
  const pulled = K.dragCurve(freeze(fixed), 'l6', [30, 10], [44, 10])
  assert.deepEqual(box4(pulled), [0, 0, 30, 20])
  sound(pulled)
})

test('a free arc keeps its bulge when its ends move', () => {
  let s = K.add(K.newSketch(), [S.line([-25, 20], [-25, -10]), S.line([-25, -10], [25, -10]), S.line([25, -10], [25, 20]), S.arcThrough([25, 20], [0, 30], [-25, 20])])
  const [left, floor, right, roof] = Object.keys(s.curves)
  s = K.setSize(freeze(s), floor, 30).sketch
  at(s.points[s.curves[right].b], [5, 20]); at(s.points[s.curves[left].a], [-25, 20])
  near(S.nearest(K.curves(s)[3], [-10, 26]).d, 0)
  sound(s)
  // Its middle can be dragged, its end too, and a size typed for it holds from then on.
  s = K.dragPoint(freeze(s), s.curves[right].b, [5, 40])
  sound(s)
  const wide = K.setSize(freeze(s), roof, 40)
  assert.ok(wide.ok)
  near(K.sizeOf(K.setSize(wide.sketch, floor, 34).sketch, roof).value, 40)
})

test('dragging a side keeps the rounded corners and stops before the shape folds over', () => {
  let s = box(40, 20)
  for (const p of [[40, 20], [0, 20], [0, 0], [40, 0]]) s = K.roundCorner(s, pointAt(s, p), 3)
  const right = Object.keys(s.curves).find(k => s.curves[k].kind === 'line' && s.points[s.curves[k].a][0] === 40)
  for (let x = 40; x < 90; x += 7) s = K.dragCurve(freeze(s), right, [x, 10], [x + 7, 10])
  near(K.areas(s)[0].area, 96 * 20 - (4 - Math.PI) * 9, 1e-6)
  // In one sweep across the left side and beyond.
  const thin = K.dragCurve(freeze(s), right, [96, 10], [-50, 10])
  assert.equal(K.areas(thin).length, 1)
  assert.ok(box4(thin)[2] - box4(thin)[0] < 12 && box4(thin)[3] === 20, String(box4(thin)))
  sound(thin)
  // Numbers too, down to where the corners touch, and below that it says so.
  const wide = K.constrain(s, { type: 'gap', point: s.curves[right].a, line: Object.keys(s.curves).find(k => s.curves[k].kind === 'line' && s.points[s.curves[k].a][0] === 0), value: 96 })
  assert.ok(wide.ok, wide.message)
  const id = wide.sketch.constraints.at(-1).id
  for (const w of [80, 12, 200, 7]) {
    const r = K.setDimension(freeze(wide.sketch), id, w)
    assert.ok(r.ok, `${w}: ${r.message}`)
    near(K.areas(r.sketch)[0].area, w * 20 - (4 - Math.PI) * 9, 1e-6)
    sound(r.sketch)
  }
  // A dimension that needs the height changed changes the height.
  const no = K.constrain(s, { type: 'distance', a: s.curves[right].a, b: s.curves[right].b, value: 40 })
  assert.ok(no.ok && box4(no.sketch)[3] - box4(no.sketch)[1] === 46, no.message)
  const own = K.constrain(box(), { type: 'coincident', a: 'p1', b: 'p2' })
  assert.equal(own.ok, false)
  assert.ok(own.message.length > 10)
  // One end pulled onto the other: it stops short of it.
  const flat = K.dragPoint(box(), 'p5', [0, 20])
  assert.ok(box4(flat)[2] > 0)
  sound(flat)
})

test('a rule that cannot be met is refused, and nothing flies off', () => {
  // Two sides of a triangle can only be parallel infinitely far away.
  const s = K.add(K.newSketch(), S.polygon([[36, 24], [30, 28], [30, 20]])), [a, , c] = Object.keys(s.curves)
  const r = K.constrain(freeze(s), { type: 'parallel', a, b: c })
  if (r.ok) assert.ok(K.areas(r.sketch).length === 0 && Object.values(r.sketch.points).every(p => S.distance(p, [32, 24]) < 30))
  else { assert.equal(r.sketch, s); assert.equal(r.message, 'That does not fit this shape.') }
  // Large numbers that make sense are fine.
  const big = K.setSize(box(), 'l3', 5000)
  assert.ok(big.ok)
  near(K.areas(big.sketch)[0].area, 100000, 1e-3)
})

test('a long drag does not turn an angle over', () => {
  // Found by the random test below: the solver had settled on 7.5 degrees where 172.5 was typed.
  const s = K.readSketch({ version: 1, next: 20, points: { p1: [24.578839660156518, 33], p2: [14.142853, 51.074986], p4: [17.711, 36.965], p6: [37, 3], p8: [24.578839660156518, 33] },
    curves: { l3: { kind: 'line', a: 'p1', b: 'p2' }, l5: { kind: 'line', a: 'p2', b: 'p4' }, l7: { kind: 'line', a: 'p4', b: 'p6' }, l9: { kind: 'line', a: 'p6', b: 'p8' } }, constraints: [{ type: 'coincident', a: 'p1', b: 'p8', id: 'k17' }] })
  const bent = K.constrain(K.setSize(s, 'l3', 20.87).sketch, { type: 'angle', a: 'l3', b: 'l9', value: 172.49 }).sketch
  for (const to of [[55, 37], [-40, 0], [90, -60], [24, -80], [0, 120]]) {
    const t = K.dragPoint(freeze(bent), 'p8', to)
    sound(t)
    near(C.measure(t, bent.constraints.find(c => c.type === 'angle')), 172.49, 1e-3)
  }
})

test('picked areas become one profile, and find themselves again after edits', () => {
  let s = K.addLine(box(), [12, 0], [12, 20])
  const picks = K.areas(s).map(K.pickOf)
  const [one, ...rest] = K.profiles(s, picks)
  assert.equal(rest.length, 0)
  assert.equal(one.outer.shape, 'rect')
  near(one.outer.w * one.outer.d, 600)
  assert.equal(one.picks.length, 2)
  // Only the left part, and it follows when the wall moves.
  const left = [K.pickOf(K.areaAt(s, [5, 5]))]
  near(K.profiles(s, left)[0].outer.w, 12)
  const moved = K.dragCurve(s, last(s), [12, 10], [17, 10])
  near(K.profiles(moved, left)[0].outer.w, 17)
  // Its id changes when a hole is drawn in it. It is still found, now with the hole.
  const holed = K.addCircle(s, [4, 15], 2), again = K.profiles(holed, left)
  assert.equal(again.length, 1)
  assert.equal(again[0].holes.length, 1)
  assert.equal(again[0].holes[0].shape, 'circle')
  assert.notEqual(again[0].picks[0].id, left[0].id)
  assert.equal(again[0].picks[0].id, K.areaAt(holed, [5, 5]).id)
  // Without the wall both picks mean the same area, once.
  const open = K.erase(s, [last(s)])
  assert.equal(K.profiles(open, picks).length, 1)
  assert.equal(K.profiles(open, picks)[0].picks.length, 1)
  assert.deepEqual(K.profiles(K.erase(open, ['l3']), picks), [])
  assert.deepEqual(K.profiles(s, []), [])
  // Two that do not touch stay two.
  const two = K.add(K.add(K.newSketch(), S.rectangle([0, 0], [5, 5])), S.rectangle([10, 0], [15, 5]))
  assert.equal(K.profiles(two, K.areas(two).map(K.pickOf)).length, 2)
})

test('offset draws the wall of a box, and pulling both gives a frame', () => {
  let s = box()
  s = K.offsetArea(freeze(s), K.areas(s)[0].id, -3)
  assert.deepEqual(sizes(s), [336, 264].sort((a, b) => b - a))
  const ring = K.profiles(s, [K.pickOf(K.areaAt(s, [1, 10]))])
  assert.equal(ring[0].holes.length, 1)
  sound(s)
  assert.equal(K.offsetArea(s, 'gone', 2), s)
})

test('what is under the finger', () => {
  const mean = (s, ...p) => { const h = K.under(s, p, 3); return h && h.kind + ' ' + h.id }
  let q = box()
  assert.deepEqual([mean(q, 29, 19), mean(q, 15, .5), mean(q, 24, 0), mean(q, 28.5, .2), mean(q, 15, 10), mean(q, 60, 60)], ['point p5', 'curve l3', 'curve l3', 'point p2', 'area ' + K.areas(q)[0].id, undefined])
  // On a rounded corner the round is meant, not the joints or the hidden center.
  q = K.roundCorner(q, 'p5', 4)
  for (const deg of [10, 30, 45, 60, 80]) assert.equal(mean(q, ...S.polar([26, 16], 4, deg)), 'curve ' + last(q))
  // A short line still has a middle, and a circle a center.
  const tiny = K.addLine(K.newSketch(), [0, 0], [6, 0])
  assert.equal(mean(tiny, 3, 0), 'curve l3')
  assert.equal(mean(K.addCircle(K.newSketch(), [0, 0], 9), .5, .5), 'point p1')
  const s = K.addCircle(box(), [15, 10], 4)
  assert.equal(K.curveAt(s, [15, 14.3], 1), last(s))
  assert.equal(K.curveAt(s, [15, 17], 1), undefined)
  assert.equal(s.points[K.pointNear(s, [29.5, .4], 1)].join(), '30,0')
  assert.equal(s.points[K.pointNear(s, [15.2, 10], 1)].join(), '15,10')
  assert.equal(K.pointNear(s, [8, 8], 1), undefined)
  near(K.areaAt(s, [15, 10]).area, Math.PI * 16, 1e-9)
  // The hidden sharp corner of a rounded one is no handle, though a dimension still reaches to it.
  const r = K.roundCorner(K.setSize(box(), 'l6', 20).sketch, 'p5', 6)
  assert.ok(r.points.p5)
  assert.equal(K.pointNear(r, [30, 20], 1), undefined)
  const gone = K.constrain(K.unconstrain(r, r.constraints.find(c => c.type === 'distance').id), { type: 'distance', a: 'p1', b: 'p5', value: 9 })
  assert.equal(gone.ok, false)
  assert.match(gone.message, /no longer/)
})

test('numbers to show and what is offered for a selection', () => {
  let s = K.setSize(box(), 'l3', 30).sketch
  const [w] = K.labels(s)
  assert.deepEqual([w.id, w.type, w.value, w.reference], [s.constraints.at(-1).id, 'length', 30, false])
  at(w.at, [15, 0]); at(w.out, [0, -1])
  const h = K.sizeOf(s, 'l6')
  assert.deepEqual([h.id, h.value], [undefined, 20])
  at(h.at, [30, 10]); at(h.out, [1, 0])
  s = K.addCircle(s, [10, 10], 4)
  assert.deepEqual([K.sizeOf(s, last(s)).type, K.sizeOf(s, last(s)).value], ['diameter', 8])
  assert.equal(K.sizeOf(s, 'gone'), undefined)
  assert.equal(K.setSize(s, 'gone', 3).ok, false)
  const kinds = (...k) => K.offers(s, k).map(o => o.type)
  assert.deepEqual(kinds('l3'), ['vertical'])
  assert.deepEqual(kinds('l3', 'l6'), ['parallel', 'perpendicular', 'equal', 'collinear', 'angle'])
  assert.deepEqual(kinds('l3', 'l9'), ['parallel', 'perpendicular', 'equal', 'collinear', 'gap'])
  assert.deepEqual(kinds('l3', last(s)), ['tangent'])
  assert.deepEqual(kinds('p1', 'p5'), ['level', 'upright', 'coincident', 'distance', 'distanceX', 'distanceY'])
  assert.deepEqual(kinds('p1', 'l6'), ['on', 'midpoint', 'gap'])
  assert.deepEqual([kinds(), kinds('p1', 'l3'), kinds('p1', 'p2')], [[], [], ['level', 'upright', 'distance', 'distanceX', 'distanceY']])
  // What makes no sense is refused with a reason, never with a crash.
  for (const c of [{ type: 'radius', curve: 'l3', value: 3 }, { type: 'length', line: last(s), value: 3 }, { type: 'length', line: 'l3', value: 0 }, { type: 'length', line: 'l3', value: NaN }, { type: 'angle', a: 'l3', b: 'l9', value: 20 }, { type: 'equal', a: 'l3', b: last(s) }, { type: 'on', point: 'p1', curve: 'gone' }, { type: 'parallel', a: 'l3', b: 'l3' }]) {
    const r = K.constrain(s, c)
    if (!r.ok) { assert.equal(r.sketch, s); assert.ok(r.message.length > 10, c.type) } else sound(r.sketch, c.type)
  }
  assert.equal(K.setDimension(s, 'nothing', 4).ok, false)
  near(K.offers(s, ['l3', 'l9']).at(-1).value, 20)
  near(K.offers(s, ['l3', 'l6']).at(-1).value, 90)
  // Every offer can be taken or is refused with a reason.
  const all = [...Object.keys(s.points), ...Object.keys(s.curves)]
  let taken = 0
  for (const a of all) for (const b of all) for (const o of K.offers(s, a === b ? [a] : [a, b])) {
    const r = K.constrain(freeze(s), o)
    if (r.ok) { taken++; sound(r.sketch, o.type) } else { assert.equal(r.sketch, s); assert.ok(r.message.length > 10, o.type) }
  }
  assert.ok(taken > 60, String(taken))
})

test('labels sit where people expect them for every kind of dimension', () => {
  let s = K.add(K.newSketch(), [S.line([0, 0], [40, 0]), S.line([0, 0], [20, 20]), S.arcThrough([40, 0], [50, 10], [40, 20])])
  const [l, m, a] = Object.keys(s.curves)
  const put = c => { const r = K.constrain(s, c); assert.ok(r.ok, r.message); s = r.sketch }
  put({ type: 'angle', a: l, b: m, value: 45 }); put({ type: 'radius', curve: a, value: 10 })
  put({ type: 'gap', point: pointAt(s, [20, 20]), line: l, value: 20 }); put({ type: 'distanceX', a: pointAt(s, [0, 0]), b: pointAt(s, [20, 20]), value: 20 })
  const by = Object.fromEntries(K.labels(s).map(k => [k.type, k]))
  at(by.angle.at, [0, 0]); near(S.angleOf(by.angle.out), 22.5)
  near(S.distance(by.radius.at, s.points[s.curves[a].c]), 10); near(Math.hypot(...by.radius.out), 1)
  at(by.gap.at, [20, 10]); assert.ok(by.distanceX.reference)
  for (const k of K.labels(s)) { near(Math.hypot(...k.out), 1); assert.ok(k.at.every(Number.isFinite)) }
})

test('a saved sketch comes back exactly as it was', () => {
  let s = K.add(box(), S.slot([5, 10], [25, 10], 6))
  s = K.roundCorner(s, pointAt(s, [30, 20]), 4)
  s = K.setSize(s, 'l3', 47.3).sketch
  s = K.trimAt(K.addLine(s, [-5, 3], [60, 3]), [55, 3], 1)
  const notes = [], back = K.readSketch(JSON.parse(JSON.stringify(s)), notes)
  assert.equal(JSON.stringify(back), JSON.stringify(s))
  assert.deepEqual(notes, [])
  assert.deepEqual(K.areas(back).map(a => a.id), K.areas(s).map(a => a.id))
  // The next curve gets a new name, also when the file has the counter wrong.
  const low = K.readSketch({ ...JSON.parse(JSON.stringify(s)), next: 1 })
  assert.ok(!s.curves[last(K.addCircle(low, [99, 99], 1))])
  sound(K.addCircle(low, [99, 99], 1))
  assert.deepEqual(K.readSketch(K.newSketch()), K.newSketch())
  // Rounded coordinates are pulled straight again.
  const rough = JSON.parse(JSON.stringify(s), (k, v) => typeof v === 'number' && k !== 'value' && k !== 'next' && k !== 'version' ? Math.round(v * 1000) / 1000 : v)
  const mended = K.readSketch(rough, notes)
  assert.deepEqual(notes, [])
  sound(mended)
  assert.equal(mended.constraints.length, s.constraints.length)
})

test('a damaged file is refused in plain words, a doubtful rule is left out', () => {
  const good = () => JSON.parse(JSON.stringify(K.setSize(box(), 'l3', 30).sketch))
  const broken = [
    null, 7, 'text', [], {}, { ...good(), points: null }, { ...good(), curves: [] }, { ...good(), constraints: {} }, { ...good(), version: 2 },
    ...[[NaN, 0], [1], [1, 2, 3], ['1', 2], null, [1e9, 0], [null, null]].map(p => ({ ...good(), points: { ...good().points, p1: p } })),
    ...[{ kind: 'line', a: 'p1', b: 'nope' }, { kind: 'line', a: 'p1', b: 'p1' }, { kind: 'line', a: 'p1', b: 'toString' }, { kind: 'spline' }, null, 5, { kind: 'circle', c: 'p1', r: 0 }, { kind: 'circle', c: 'p1', r: '3' },
      { kind: 'arc', c: 'p1', a: 'p2', b: 'p2' }, { kind: 'arc', c: 'p1', a: 'p2', b: 'p8' }].map(c => ({ ...good(), curves: { ...good().curves, l3: c } })),
    { ...good(), curves: { ...good().curves, p1: { kind: 'line', a: 'p1', b: 'p2' } } },
    { ...good(), curves: { ...good().curves, constructor: { kind: 'line', a: 'p1', b: 'p2' } } },
    JSON.parse('{"version":1,"next":1,"points":{"__proto__":[0,0]},"curves":{},"constraints":[]}'),
    { ...good(), points: { ...good().points, 'a b': [0, 0] } },
    { ...good(), points: Object.fromEntries(Array.from({ length: 12001 }, (_, i) => ['p' + i, [i, 0]])) }
  ]
  for (const b of broken) assert.throws(() => K.readSketch(b), e => /^This sketch cannot be opened: .+\.$/.test(e.message), JSON.stringify(b)?.slice(0, 80))
  assert.equal({}.polluted, undefined)
  const loose = [{ type: 'length', line: 'l3', value: 99, id: 'k90' }, { type: 'horizontal', line: 'gone', id: 'k91' }, { type: 'wish', id: 'k92' }, { type: 'radius', curve: 'l3', value: 3, id: 'k93' }, { type: 'length', line: 'l6', value: 'x', id: 'k94' }, null, { type: 'vertical', line: 'l6', id: 'k4' }, { type: 'parallel', a: 'l3', b: 'l3', id: 'k95' }]
  for (const c of loose) {
    const file = good(), notes = []
    file.constraints.push(c)
    const s = K.readSketch(file, notes)
    assert.equal(notes.length, 1, JSON.stringify(c))
    assert.match(notes[0], /left out/)
    assert.deepEqual(sizes(s), [600])
    sound(s)
  }
  // Extra fields are not carried along.
  assert.equal(JSON.stringify(K.readSketch({ ...good(), evil: 1, points: good().points })).includes('evil'), false)
})

test('editing at random: every sketch stays sound, no input is changed, undo gives back the very same sketch', () => {
  const done = {}
  let steps = 0
  for (let seed = +(process.env.SEED ?? 1), end = seed + +(process.env.RUNS ?? 120); seed < end; seed++) {
    const rnd = seeded(seed), pt = () => [Math.round(rnd() * 60), Math.round(rnd() * 40)], any = a => a[Math.floor(rnd() * a.length)]
    let h = K.history(freeze(K.newSketch())), p = K.pen('line')
    const seen = [h.now]
    for (let i = 0; i < 28; i++) {
      const s = h.now, cs = K.curves(s), ids = Object.keys(s.curves), spot = () => cs.length ? S.pointAt(any(cs), rnd()) : pt()
      const ways = {
        tap() { if (rnd() < .3) p = { ...p, tool: any(['line', 'bend', 'arc', 'circle', 'rectangle']) }; const r = K.tap(s, p, rnd() < .3 && ids.length ? any(Object.values(s.points)) : pt()); p = r.pen; return r.sketch },
        shape: () => K.add(s, any([() => S.rectangle(pt(), pt()), () => S.slot(pt(), pt(), 2 + rnd() * 8), () => S.regularPolygon(pt(), 3 + Math.floor(rnd() * 5), 3 + rnd() * 9), () => [S.circle(pt(), 1 + rnd() * 9)]])()),
        trim() {
          const q = spot(), piece = K.trimPiece(s, q, 1), t = K.trimAt(s, q, 1)
          // A rest that lies on a curve that is already there is not doubled.
          if (piece && Object.keys(t.curves).length === trim(cs, q, 1).curves.length) near([...K.curves(t)].reduce((n, c) => n + S.lengthOf(c), 0), cs.reduce((n, c) => n + S.lengthOf(c), 0) - S.lengthOf(piece), 1e-3, 'trim length')
          return t
        },
        extend() {
          const q = spot(), piece = K.extendPiece(s, q, 1), t = K.extendAt(s, q, 1)
          if (piece && Object.keys(t.curves).length === extend(cs, q, 1).curves.length) near(K.curves(t).reduce((n, c) => n + S.lengthOf(c), 0), cs.reduce((n, c) => n + S.lengthOf(c), 0) + S.lengthOf(piece), 1e-3, 'extend length')
          return t
        },
        erase: () => ids.length > 4 ? K.erase(s, [any(ids)]) : s,
        drag: () => ids.length ? K.dragPoint(s, any(Object.keys(s.points)), pt()) : s,
        drop() { const k = any(Object.keys(s.points)); return ids.length > 1 ? K.land(K.dragPoint(s, k, any(Object.values(s.points))), k) : s },
        curve: () => { const q = spot(), k = K.curveAt(s, q, 1); return k ? K.dragCurve(s, k, q, S.add(q, [rnd() * 10 - 5, rnd() * 10 - 5])) : s },
        round: () => ids.length ? K.roundCorner(s, any(Object.keys(s.points)), .5 + rnd() * 5) : s,
        offset: () => K.areas(s).length ? K.offsetArea(s, any(K.areas(s)).id, rnd() * 6 - 3) : s,
        size: () => ids.length ? K.setSize(s, any(ids), 1 + rnd() * 30).sketch : s,
        rule() { const all = [...ids, ...Object.keys(s.points)], o = ids.length ? K.offers(s, [any(all), any(all)].filter((k, i, a) => a.indexOf(k) === i)) : []; return o.length ? K.constrain(s, any(o)).sketch : s },
        unrule: () => s.constraints.length ? K.unconstrain(s, any(s.constraints).id) : s
      }
      const way = any(Object.keys(ways))
      let next
      try { next = ways[way]() } catch (e) { throw new Error(`seed ${seed} step ${i} ${way}: ${e.message}`, { cause: e }) }
      if (next === s) continue
      const off = sound(next, `seed ${seed} step ${i} ${way}`)
      if (off < 1e-4) assert.equal(JSON.stringify(K.readSketch(JSON.parse(JSON.stringify(next)))), JSON.stringify(next), `seed ${seed} step ${i} ${way}: not the same after saving`)
      done[way] = (done[way] ?? 0) + 1
      steps++
      h = K.commit(h, freeze(next)); seen.push(next)
    }
    while (h.past.length) { assert.equal(h.now, seen.pop()); h = K.undo(h) }
  }
  if (process.env.RUNS) return
  assert.ok(steps > 1500, String(steps))
  for (const way of ['tap', 'shape', 'trim', 'extend', 'erase', 'drag', 'drop', 'curve', 'round', 'offset', 'size', 'rule', 'unrule']) assert.ok(done[way] > 25, `${way} ${done[way]}`)
})
