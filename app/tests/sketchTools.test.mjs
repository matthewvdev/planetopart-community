// Run from app with node --test tests/sketchTools.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as S from '../src/sketchTools.ts'
import { constrain, readDrawing, validLoop, base, uid } from '../src/model.ts'

// Repeatable random numbers, so a failure can be run again.
export function dice(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const near = (a, b, tol = 1e-9, why = '') => {
  if (Array.isArray(a)) return assert.ok(S.distance(a, b) <= tol, `${why} [${a}] is not [${b}] (off by ${S.distance(a, b)})`)
  assert.ok(Math.abs(a - b) <= tol, `${why} ${a} is not ${b}`)
}
const closedLoop = (loop, tol = 1e-9) => loop.forEach((c, i) =>
  near(S.endOf(c), S.startOf(loop[(i + 1) % loop.length]), tol, `gap after curve ${i}:`))
const polygonArea = pts => pts.reduce((s, p, i) => s + S.cross(p, pts[(i + 1) % pts.length]), 0) / 2

test('three point arc passes through all three points, both ways round', () => {
  const r = dice(1)
  for (let i = 0; i < 4000; i++) {
    const [a, m, b] = Array.from({ length: 3 }, () => [r() * 200 - 100, r() * 200 - 100])
    const c = S.arcThrough(a, m, b)
    if (c.kind === 'line') continue
    const tol = 1e-9 * (1 + c.r * c.r)
    near(S.startOf(c), a, tol); near(S.endOf(c), b, tol)
    assert.ok(S.nearest(c, m).d < tol, 'middle point is off the arc')
    assert.ok(Math.abs(c.sweep) < 360)
  }
  assert.equal(S.arcThrough([0, 0], [5, 0], [10, 0]).kind, 'line')
  assert.equal(S.arcThrough([0, 0], [0, 0], [10, 0]).kind, 'line')
})

test('flowing arc leaves in the given direction and lands on the end point', () => {
  const r = dice(2)
  for (let i = 0; i < 4000; i++) {
    const a = [r() * 100, r() * 100], b = [r() * 100, r() * 100], dir = S.heading(r() * 360)
    const c = S.arcFrom(a, dir, b)
    near(S.startOf(c), a, 1e-6); near(S.endOf(c), b, 1e-6)
    if (c.kind === 'arc') near(S.tangentAt(c, 0), dir, 1e-6, 'direction')
  }
})

test('DXF bulges and arcs convert both ways', () => {
  const r = dice(3)
  for (let i = 0; i < 2000; i++) {
    const a = [r() * 50, r() * 50], b = [r() * 50 + 60, r() * 50], k = r() * 6 - 3
    const c = S.arcBulge(a, b, k)
    near(S.startOf(c), a, 1e-9); near(S.endOf(c), b, 1e-9)
    if (c.kind === 'arc') near(S.bulgeOf(c), k, 1e-9)
  }
})

test('regular polygons: corners, flats, exact squares', () => {
  for (let n = 3; n <= 40; n++) {
    const p = S.regularPolygon([3, 4], n, 10, { rotation: 17 })
    closedLoop(p); assert.equal(p.length, n)
    near(S.loopArea(p), n / 2 * 100 * Math.sin(2 * Math.PI / n), 1e-9)
    for (const l of p) near(S.distance(l.a, [3, 4]), 10, 1e-9)
    const f = S.regularPolygon([3, 4], n, 10, { flats: true })
    for (const l of f) near(S.nearest(l, [3, 4]).d, 10, 1e-9, 'flat')
  }
  // A 5.5 mm M3 nut: 5.5 across the flats, one flat square on to X.
  const nut = S.regularPolygon([0, 0], 6, 5.5 / 2, { flats: true })
  assert.ok(nut.some(l => Math.abs(l.a[0] - 2.75) < 1e-12 && Math.abs(l.b[0] - 2.75) < 1e-12))
  for (const bad of [[2, 10], [0, 1], [6, 0], [6, -3], [NaN, 5], [6, NaN], [Infinity, 5]]) assert.deepEqual(S.regularPolygon([0, 0], ...bad), [])
})

test('slots are closed, counterclockwise and the right size at every angle', () => {
  const r = dice(4)
  for (let i = 0; i < 2000; i++) {
    const a = [r() * 80 - 40, r() * 80 - 40], b = [r() * 80 - 40, r() * 80 - 40], w = .2 + r() * 20
    const s = S.slot(a, b, w)
    closedLoop(s, 1e-9)
    near(S.loopArea(s), S.distance(a, b) * w + Math.PI * w * w / 4, 1e-7)
    for (const l of s.filter(c => c.kind === 'line')) near(S.nearest(l, a).d, w / 2, 1e-9)
  }
  assert.equal(S.slot([1, 1], [1, 1], 4)[0].kind, 'circle')
  assert.deepEqual(S.slot([0, 0], [5, 0], 0), [])
})

test('curved slots, and [] when they cannot exist', () => {
  for (const sweep of [10, 90, 180, 270, -45, -200]) {
    const s = S.arcSlot(S.arc([5, 5], 20, 30, sweep), 6)
    closedLoop(s, 1e-9)
    near(S.loopArea(s), Math.abs(sweep) / 360 * Math.PI * (23 * 23 - 17 * 17) + Math.PI * 9, 1e-7)
  }
  assert.deepEqual(S.arcSlot(S.arc([0, 0], 3, 0, 90), 6), [])
  assert.deepEqual(S.arcSlot(S.arc([0, 0], 20, 0, 355), 6), [])
})

test('rounded and cut corners meet the lines and flow out of them', () => {
  const r = dice(5)
  let done = 0
  for (let i = 0; i < 4000; i++) {
    const p = [r() * 40, r() * 40], a = S.line(S.polar(p, 30, r() * 360), p), b = S.line(p, S.polar(p, 30, r() * 360))
    const k = S.roundCorner(a, b, .5 + r() * 8)
    if (!k) continue
    done++
    near(S.endOf(k[0]), S.startOf(k[1]), 1e-8); near(S.endOf(k[1]), S.startOf(k[2]), 1e-8)
    near(S.tangentAt(k[0], 1), S.tangentAt(k[1], 0), 1e-8, 'in'); near(S.tangentAt(k[1], 1), S.tangentAt(k[2], 0), 1e-8, 'out')
    assert.ok(Math.abs(k[1].sweep) < 180)
  }
  assert.ok(done > 2500)
  const a = S.line([0, 0], [10, 0]), b = S.line([10, 0], [10, 10])
  assert.equal(S.roundCorner(a, b, 11), undefined)
  assert.equal(S.roundCorner(a, S.line([10, 0], [20, 0]), 2), undefined)
  const c = S.cutCorner(a, b, 3)
  assert.deepEqual([c[1].a, c[1].b], [[7, 0], [10, 3]])
})

test('nearest point agrees with a brute force search', () => {
  const r = dice(6)
  for (let i = 0; i < 1500; i++) {
    const c = [S.line([r() * 20, r() * 20], [r() * 20, r() * 20]), S.circle([r() * 20, r() * 20], 1 + r() * 9),
      S.arc([r() * 20, r() * 20], 1 + r() * 9, r() * 360, r() * 700 - 350)][i % 3]
    const p = [r() * 40 - 10, r() * 40 - 10], got = S.nearest(c, p)
    near(S.pointAt(c, got.t), got.p, 1e-9)
    let best = Infinity
    for (let k = 0; k <= 720; k++) best = Math.min(best, S.distance(p, S.pointAt(c, k / 720)))
    assert.ok(got.d <= best + 1e-9 && got.d > best - .06, `${got.d} against ${best}`)
  }
})

test('crossings: right place, right count, same answer either way round', () => {
  const r = dice(7)
  const any = i => [() => S.line([r() * 30, r() * 30], [r() * 30, r() * 30]), () => S.circle([r() * 30, r() * 30], 1 + r() * 14),
    () => S.arc([r() * 30, r() * 30], 1 + r() * 14, r() * 360, r() * 700 - 350)][i % 3]()
  let seen = 0
  for (let i = 0; i < 9000; i++) {
    const a = any(i), b = any(Math.floor(i / 3)), hits = S.intersect(a, b)
    seen += hits.length
    for (const h of hits) { near(S.pointAt(a, h.ta), h.p, 1e-6); near(S.pointAt(b, h.tb), h.p, 1e-6) }
    assert.equal(S.intersect(b, a).length, hits.length)
    // Walk along a and count how often it changes side of b, away from b's own ends.
    if (b.kind === 'circle') {
      let flips = 0, was
      for (let k = 0; k <= 4000; k++) {
        const now = S.distance(S.pointAt(a, k / 4000), b.c) > b.r
        if (was !== undefined && now !== was) flips++
        was = now
      }
      assert.ok(Math.abs(flips - hits.length) <= 0 || hits.some(h => h.ta < 1e-3 || h.ta > .999) || hits.length - flips === 2, `${flips} flips, ${hits.length} hits`)
    }
  }
  assert.ok(seen > 2500, `only ${seen} crossings were tried`)
})

test('touching counts once', () => {
  assert.equal(S.intersect(S.line([-10, 5], [10, 5]), S.circle([0, 0], 5)).length, 1)
  assert.equal(S.intersect(S.circle([0, 0], 5), S.circle([8, 0], 3)).length, 1)
  assert.equal(S.intersect(S.circle([0, 0], 5), S.circle([2, 0], 3)).length, 1)
  assert.equal(S.intersect(S.circle([2, 0], 3), S.circle([0, 0], 5)).length, 1)
  near(S.intersect(S.circle([2, 0], 3), S.circle([0, 0], 5))[0].p, [5, 0], 1e-9)
  assert.equal(S.intersect(S.circle([0, 0], 5), S.circle([0, 0], 5)).length, 0)
  const l = S.line([0, 0], [10, 0]), m = S.line([10, 0], [10, 10])
  assert.deepEqual(S.intersect(l, m), [{ p: [10, 0], ta: 1, tb: 0 }])
})

test('snaps: each kind is found, with exact coordinates', () => {
  const l = S.line([0, 0], [40, 0], 'l'), up = S.line([20, -15], [20, 15], 'u'), o = S.circle([80, 30], 10, 'o')
  const all = [l, up, o], at = (p, more) => S.snap(p, all, { radius: 2, ...more })
  assert.deepEqual([at([.7, .9]).kind, at([.7, .9]).p], ['endpoint', [0, 0]])
  assert.deepEqual([at([19.2, .8]).kind, at([19.2, .8]).refs.sort()], ['intersection', ['l', 'u']])
  assert.deepEqual([at([80.5, 29.4]).kind, at([80.5, 29.4]).p], ['center', [80, 30]])
  assert.equal(at([70.4, 30.3]).kind, 'quadrant')
  assert.equal(at([33.3, .6]).kind, 'on'); assert.deepEqual(at([33.3, .6]).p, [33.3, 0])
  assert.deepEqual(at([33.3, .6], { grid: 5 }).p, [35, 0], 'whole steps along an edge')
  assert.deepEqual(at([32.6, .6], { grid: 5 }).p, [35, 0]); assert.deepEqual(at([32.4, .6], { grid: 5 }).p, [30, 0])
  assert.deepEqual([at([50.9, 22.2], { grid: 5 }).kind, at([50.9, 22.2], { grid: 5 }).p], ['grid', [50, 20]])
  assert.deepEqual([at([50.9, 22.2]).kind, at([50.9, 22.2]).p], ['free', [50.9, 22.2]])
  assert.equal(S.snap([10.2, 5.1], [S.line([0, 0], [20, 10])], { radius: 2 }).kind, 'midpoint')
  assert.equal(at([.4, .3], { marks: [{ p: [0, 0], kind: 'origin' }] }).kind, 'origin')
})

test('snaps while drawing: level, upright, square, tangent, close', () => {
  const at = (p, more, curves = []) => S.snap(p, curves, { radius: 2, ...more })
  const flat = at([30, 6], { chain: [[3, 5]] })
  assert.deepEqual([flat.kind, flat.p], ['horizontal', [30, 5]]); assert.equal(flat.guides.length, 1)
  assert.deepEqual(at([30, 6], { chain: [[3, 5]], grid: 5 }).p, [28, 5], 'length in whole steps')
  assert.deepEqual(at([31, 6], { chain: [[3, 5]], grid: 25 }).p, [28, 5], 'a coarse grid keeps the direction')
  assert.deepEqual(at([9, 6], { chain: [[3, 5]], grid: 25 }).p, [28, 5], 'never a line without length')
  assert.equal(at([4, 40], { chain: [[3, 5]] }).kind, 'vertical')
  const h = S.heading(30), past = S.polar([0, 0], 25, 30.8), side = S.polar([0, 0], 25, 120.8)
  assert.equal(at(past, { chain: [[-10, 0], [0, 0]], heading: h }).kind, 'extension')
  assert.equal(at(side, { chain: [[-10, 0], [0, 0]], heading: h }).kind, 'square')
  assert.equal(at([.5, .5], { chain: [[0, 0], [20, 0], [20, 20]] }).kind, 'close')
  // Above the first point and level with the last one: both at once.
  const both = at([.6, 20.7], { chain: [[0, 0], [30, 0], [30, 20]] })
  near(both.p, [0, 20], 1e-12); assert.equal(both.guides.length, 2)
  const o = S.circle([30, 0], 8, 'o'), t = S.tangentPoints([0, 0], o)[0]
  const tan = at(S.add(t, [.5, .5]), { chain: [[0, 0]] }, [o])
  assert.equal(tan.kind, 'tangent'); near(S.dot(S.sub(tan.p, [30, 0]), tan.p), 0, 1e-9)
  const foot = at([12.4, 11.7], { chain: [[0, 24]] }, [S.line([0, 0], [40, 40])])
  assert.equal(foot.kind, 'perpendicular'); near(foot.p, [12, 12], 1e-9)
  const shift = at([20, 13], { chain: [[0, 0]], angleStep: 15 })
  assert.equal(shift.label, '30°'); near(S.angleOf(shift.p), 30, 1e-9)
  const wall = at([21, 0.2], { chain: [[0, 0]], angleStep: 15 }, [S.line([20, -9], [20, 9], 'wall')])
  near(wall.p, [20, 0], 1e-12); assert.deepEqual(wall.refs, ['wall'])
})

test('a snap never moves the cursor further than asked, and holds still', () => {
  const r = dice(8)
  const curves = Array.from({ length: 60 }, (_, i) => i % 2 ? S.line([r() * 100, r() * 100], [r() * 100, r() * 100], 'l' + i) : S.circle([r() * 100, r() * 100], 2 + r() * 20, 'c' + i))
  for (let i = 0; i < 6000; i++) {
    const p = [r() * 100, r() * 100], chain = i % 3 ? [[r() * 100, r() * 100], [r() * 100, r() * 100]] : undefined
    const s = S.snap(p, curves, { radius: 1.5, chain })
    assert.ok(S.distance(s.p, p) <= 1.5 + 1e-9, s.kind)
    if (s.kind === 'on') assert.ok(curves.some(c => S.nearest(c, s.p).d < 1e-9))
    // Landing on the result again must give the same point back.
    if (['endpoint', 'center', 'intersection', 'midpoint'].includes(s.kind)) near(S.snap(s.p, curves, { radius: 1.5, chain, last: s }).p, s.p, 1e-7)
  }
})

test('the previous snap is kept while the hand trembles', () => {
  const curves = [S.line([0, 0], [10, 0], 'a'), S.line([2.4, 1], [2.4, 20], 'b')]
  const first = S.snap([1.1, .45], curves, { radius: 3 })
  let flips = 0, last = first
  for (const dx of [0, .06, -.04, .08, -.02, .05]) {
    const s = S.snap([1.1 + dx, .45], curves, { radius: 3, last })
    if (s.kind !== last.kind) flips++
    last = s
  }
  assert.equal(flips, 0)
})

const shaky = (pts, r, amount) => pts.map(p => [p[0] + (r() - .5) * amount, p[1] + (r() - .5) * amount])
const trace = (curves, n = 40, turns = 1) => curves.flatMap(c => Array.from({ length: n }, (_, i) => S.pointAt(c, i / n * turns)))

test('freehand: shaky strokes become what was meant', () => {
  const r = dice(9)
  const tally = {}
  const check = (name, make, ok) => {
    let good = 0
    for (let i = 0; i < 300; i++) { const got = S.recognize(shaky(make(), r, 1.6), 1.5); if (got && ok(got)) good++ }
    tally[name] = good / 3
    assert.ok(good >= 285, `${name}: ${good} of 300`)
  }
  check('line', () => trace([S.line([0, 0], S.polar([0, 0], 40 + r() * 40, r() * 360))]), g => g.kind === 'line')
  check('almost level line', () => trace([S.line([0, 0], S.polar([0, 0], 60, r() * 6 - 3))]), g => g.kind === 'line' && g.curves[0].a[1] === g.curves[0].b[1])
  check('arc', () => trace([S.arc([0, 0], 30, r() * 360, 80 + r() * 140)]), g => g.kind === 'arc' && Math.abs(g.curves[0].r - 30) < 4)
  check('circle', () => trace([S.arc([5, 5], 10 + r() * 30, r() * 360, 350 + r() * 25)]), g => g.kind === 'circle')
  check('rectangle', () => {
    const w = 25 + r() * 50, d = 25 + r() * 50, t = r() * 8 - 4, p = trace(S.rectangleFrom([0, 0], S.polar([0, 0], w, t), S.polar([0, 0], d, 90 + t))), k = Math.floor(r() * p.length)
    return [...p.slice(k), ...p.slice(0, k)]
  }, g => g.kind === 'rectangle' && g.curves.every(l => l.a[0] === l.b[0] || l.a[1] === l.b[1]))
  check('triangle', () => trace(S.regularPolygon([0, 0], 3, 40, { rotation: r() * 360 })), g => g.kind === 'polygon' && g.curves.length === 3)
  check('small square', () => trace(S.rectangle([0, 0], [14, 14])), g => g.kind === 'rectangle')
  check('small circle', () => trace([S.arc([0, 0], 7, r() * 360, 358)]), g => g.kind === 'circle')
  const kinds = g => g.curves.map(c => c.kind).join(' ')
  check('L shape', () => trace([S.line([0, 0], [50, 0]), S.line([50, 0], [50, 40])]), g => kinds(g) === 'line line' && g.curves[1].a[0] === g.curves[1].b[0])
  check('line into bend', () => trace([S.line([0, 0], [50, 0]), S.arc([50, 25], 25, -90, 180)]), g => kinds(g) === 'line arc')
  check('U shape', () => trace([S.line([0, 40], [0, 0]), S.line([0, 0], [30, 0]), S.line([30, 0], [30, 40])]), g => kinds(g) === 'line line line')
  check('zigzag', () => trace([S.line([0, 0], [30, 30]), S.line([30, 30], [60, 0]), S.line([60, 0], [90, 30])]), g => kinds(g) === 'line line line')
  console.log('   recognised out of 100:', JSON.stringify(tally))
  assert.equal(S.recognize([[0, 0]], 1), undefined); assert.equal(S.recognize([[0, 0], [.5, 0]], 1), undefined)
  assert.equal(S.recognize([], 1), undefined)
})

const feature = shape => constrain({ ...base, id: uid(), ...shape })
const accepted = f => readDrawing({ id: 'a', name: 'a', modified: 1, selected: '', features: [{ ...f, body: f.id }] })

test('loops become features: true shapes stay true, everything loads', () => {
  const r = dice(10)
  for (let i = 0; i < 1500; i++) {
    const a = [r() * 100, r() * 100], t = r() * 360, w = 5 + r() * 40, d = 5 + r() * 40
    const cases = [
      ['rect', S.rectangle(a, S.add(a, [w, d])), w * d], ['rect', S.rectangleFrom(a, S.polar(a, w, t), S.polar(a, d, t + 90)), w * d],
      ['rect', S.slot(a, S.polar(a, w, t), d), w * d + Math.PI * d * d / 4], ['circle', [S.circle(a, d)], Math.PI * d * d],
      ['circle', [S.arc(a, d, t, 200), S.arc(a, d, t + 200, 160)], Math.PI * d * d],
      ['polygon', S.regularPolygon(a, 5 + i % 7, d, { rotation: t }), undefined], ['polygon', S.arcSlot(S.arc(a, d + 20, t, 120), d / 2), undefined]
    ]
    for (const [want, loop, size] of cases) {
      const shape = S.toShape(loop)
      assert.equal(shape.shape, want)
      const f = feature(shape); accepted(f)
      // The feature drawn back out covers the same ground.
      const back = S.featureCurves(f)
      closedLoop(back, 1e-6)
      if (size !== undefined) near(S.loopArea(back), size, .001 * (w + d + 10) * 2)
      const [p, q] = [S.boundsOf(back), S.boundsOf(loop)]
      for (let k = 0; k < 4; k++) near(p[k], q[k], .021)
    }
  }
})

test('polygon corners survive the model rounding exactly', () => {
  const r = dice(11)
  for (let i = 0; i < 1000; i++) {
    const loop = S.regularPolygon([r() * 500 - 250, r() * 500 - 250], 3 + i % 9, .4 + r() * 80, { rotation: r() * 360 })
    const f = feature(S.toShape(loop))
    if (f.shape === 'rect') { assert.equal(loop.length, 4); continue } // a regular 4-gon is a square
    assert.ok(f.points.every(p => Math.abs(p[0]) <= .5 && Math.abs(p[1]) <= .5))
    S.featureCurves(f).forEach((l, k) => near(l.a, loop[k].a, 1e-9))
  }
})

test('axis aligned shapes are not reported as rotated', () => {
  for (const [p, q] of [[[0, 0], [10, 40]], [[0, 0], [40, 10]], [[-5, -5], [5, 5]]]) {
    const s = S.toShape(S.rectangle(p, q))
    assert.deepEqual([s.rotation, s.w, s.d], [0, q[0] - p[0], q[1] - p[1]])
  }
  const tall = S.toShape(S.slot([0, 0], [0, 30], 10))
  assert.deepEqual([tall.rotation, tall.w, tall.d, tall.radius], [0, 10, 40, 5])
  // Shapes that only look like rectangles must not pass as one.
  assert.equal(S.toShape(S.polygon([[0, 0], [10, 0], [10, 10], [5, 10], [5, 5], [0, 5]])).shape, 'polygon')
  assert.equal(S.toShape(S.polygon([[0, 0], [10, 0], [12, 10], [0, 10]])).shape, 'polygon')
  assert.equal(S.toShape([S.line([0, 0], [10, 0]), S.arc([10, 5], 5, -90, 180), S.line([10, 10], [0, 10]), S.line([0, 10], [0, 0])]).shape, 'polygon')
})

test('outlines of existing features: every kind, rotation and pattern', () => {
  const area = f => S.featureCurves(f).length && S.loopArea(S.featureCurves(f))
  near(area(feature({ shape: 'rect', w: 30, d: 20, radius: 0 })), 600, 1e-9)
  near(area(feature({ shape: 'rect', w: 30, d: 20, radius: 4, rotation: 33 })), 600 - (4 - Math.PI) * 16, 1e-6)
  for (const [w, d] of [[30, 20], [20, 30], [20, 20]]) for (const rotation of [0, 90, 47]) {
    const c = S.featureCurves(feature({ shape: 'rect', w, d, radius: 10, rotation }))
    closedLoop(c, 1e-9); assert.equal(c.length, w === d ? 1 : 4); near(S.loopArea(c), w === d ? Math.PI * 100 : 200 + Math.PI * 100, 1e-6)
  }
  const holes = S.featureCurves(feature({ shape: 'circle', w: 9, d: 9, x: 1, y: 2, pattern: { dx: 88, dy: 52 }, id: 'holes' }))
  assert.equal(holes.length, 4); assert.ok(holes.every(h => h.id === 'holes')); assert.deepEqual(holes.map(h => h.c).sort()[0], [-43, -24])
})

test('segments stay within 0.02 mm of the true curve', () => {
  for (const r of [.3, 1, 5, 40, 300]) {
    const c = S.circle([0, 0], r), pts = S.toPoints([c])
    for (let i = 0; i < pts.length; i++) assert.ok(r - Math.hypot(...S.between(pts[i], pts[(i + 1) % pts.length])) <= .0200001)
    assert.ok(polygonArea(pts) > 0 && pts.length >= 72)
  }
  assert.ok(validLoop(S.toPoints(S.slot([0, 0], [20, 9], 6))))
})
