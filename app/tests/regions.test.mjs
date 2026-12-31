import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as S from '../src/sketchTools.ts'
import * as R from '../src/regions.ts'
import { constrain, readDrawing, validLoop, base, uid } from '../src/model.ts'

const dice = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const { line: L, circle: C, rectangle: B } = S
const close = (a, b, tol = 1e-9, why = '') => assert.ok(Math.abs(a - b) <= tol, `${why} ${a} is not ${b}`)
const total = rs => rs.reduce((s, r) => s + r.area, 0)
/** Everything a region promises: closed, simple, right way round, points inside. */
function sound(r) {
  for (const [loop, sign] of [[r.outer, 1], ...r.holes.map(h => [h, -1])]) {
    loop.forEach((c, i) => assert.ok(S.distance(S.endOf(c), S.startOf(loop[(i + 1) % loop.length])) < 2e-6, 'gap'))
    if (loop[0].kind !== 'circle') assert.ok(S.loopArea(loop) * sign > 0, 'direction')
  }
  close(S.loopArea(r.outer) - r.holes.reduce((s, h) => s + Math.abs(S.loopArea(h)), 0), r.area, 1e-7 * (1 + r.area))
  assert.equal(R.regionAt([r], r.inside), r, 'inside point')
}
const find = (...curves) => { const rs = R.findRegions(curves.flat()); rs.forEach(sound); return rs }

test('simple shapes, exact areas', () => {
  close(find(B([0, 0], [10, 10]))[0].area, 100)
  const [c] = find(C([3, 4], 5)); close(c.area, 25 * Math.PI, 1e-12); assert.equal(c.outer[0].kind, 'circle')
  assert.deepEqual(c.centroid.map(v => +v.toFixed(9)), [3, 4])
  assert.equal(find(S.slot([0, 0], [20, 5], 8))[0].outer.length, 4)
  assert.equal(find(L([0, 0], [10, 0]), L([10, 0], [10, 10])).length, 0)
  assert.deepEqual(R.findRegions([]), [])
})

test('two circles make a lens and two crescents', () => {
  const rs = find(C([0, 0], 5), C([5, 0], 5)), lens = 2 * 25 * Math.PI / 3 - 25 * Math.sqrt(3) / 2
  assert.equal(rs.length, 3)
  close(rs[2].area, lens, 1e-9); close(rs[0].area, 25 * Math.PI - lens, 1e-9); close(rs[1].area, rs[0].area, 1e-9)
  assert.ok(R.regionAt(rs, [2.5, 0]) === rs[2])
})

test('overshooting lines still close a shape', () => {
  const rs = find(L([-5, 0], [15, 0]), L([10, -5], [10, 15]), L([15, 10], [-5, 10]), L([0, 15], [0, -5]))
  assert.equal(rs.length, 1); close(rs[0].area, 100); assert.equal(rs[0].outer.length, 4)
})

test('a grid of lines gives every cell', () => {
  const lines = [...Array(12)].flatMap((_, i) => [L([-1, i], [12, i]), L([i, -1], [i, 12])])
  const rs = find(lines)
  assert.equal(rs.length, 121); rs.forEach(r => close(r.area, 1, 1e-9)); assert.equal(new Set(rs.map(r => r.id)).size, 121)
})

test('holes: nested, side by side, touching a side, touching a corner', () => {
  const rings = find(C([0, 0], 30), C([0, 0], 20), C([0, 0], 10))
  assert.deepEqual(rings.map(r => [Math.round(r.area / Math.PI), r.holes.length]), [[500, 1], [300, 1], [100, 0]])
  assert.ok(S.distance(rings[0].inside, [0, 0]) > 20)
  const plate = find(B([0, 0], [40, 40]), C([10, 10], 3), C([30, 10], 3), C([10, 30], 3), C([30, 30], 3))
  assert.equal(plate[0].holes.length, 4); close(plate[0].area, 1600 - 36 * Math.PI, 1e-9)
  // Tangent to all four sides: the square falls apart into four corners.
  const tight = find(B([0, 0], [10, 10]), C([5, 5], 5))
  assert.equal(tight.length, 5); close(tight[4].area, 25 - 25 * Math.PI / 4, 1e-9)
  const nook = find(B([0, 0], [10, 10]), S.polygon([[0, 0], [4, 1], [1, 4]]))
  assert.equal(nook.length, 2); close(nook[0].area, 92.5, 1e-9); assert.equal(nook[0].holes.length, 1)
  const pair = find(B([0, 0], [30, 30]), B([5, 5], [15, 15]), B([15, 15], [25, 25]))
  close(pair[0].area, 700, 1e-9); assert.equal(pair[0].holes.length, 2, 'two holes that share a corner')
})

test('links and strays do not count as walls', () => {
  assert.deepEqual(find(B([0, 0], [10, 10]), B([20, 0], [30, 10]), L([10, 5], [20, 5])).map(r => Math.round(r.area)), [100, 100])
  const linked = find(B([0, 0], [30, 30]), B([10, 10], [20, 20]), L([0, 0], [10, 10]))
  close(linked[0].area, 800, 1e-9); assert.equal(linked[0].holes.length, 1)
  assert.equal(find(B([0, 0], [10, 10]), L([3, 3], [6, 6]), L([5, 5], [5, 20]), L([-4, 5], [2, 5])).length, 1)
})

test('shared and doubled sides', () => {
  assert.deepEqual(find(B([0, 0], [10, 10]), B([10, 2], [20, 8])).map(r => Math.round(r.area)), [100, 60])
  assert.equal(find(B([0, 0], [10, 10]), B([0, 0], [10, 10]), B([0, 0], [10, 10])).length, 1)
  assert.equal(find(C([0, 0], 5), C([0, 0], 5), L([-9, 0], [9, 0])).length, 2)
  assert.equal(find(C([0, 0], 5), S.arc([0, 0], 5, 20, 100), S.arc([0, 0], 5, 80, -200)).length, 1)
  // One long line laid over three sides of three boxes.
  assert.equal(find([0, 10, 20].flatMap(x => B([x, 0], [x + 10, 10])), L([-5, 0], [35, 0])).length, 3)
})

test('a line that flows into an arc is told apart from the arc it leaves', () => {
  // Slot, center line and two round ends completed to full circles: everything is tangent.
  const rs = find(S.slot([0, 0], [30, 0], 10), C([0, 0], 5), C([30, 0], 5))
  assert.deepEqual(rs.map(r => r.area.toFixed(4)), [(300 - 25 * Math.PI).toFixed(4), (25 * Math.PI).toFixed(4), (25 * Math.PI).toFixed(4)])
  // Circles of every size on one common tangent point.
  const fan = find([1, 2, 3, 5, 8, 13].map(r => C([0, r], r)), L([-20, 0], [20, 0]))
  assert.equal(fan.length, 6); close(total(fan), 169 * Math.PI, 1e-8)
})

test('random sketches match a pixel count made without any of this code', () => {
  const r = dice(21), N = 700, size = 100
  for (let round = 0; round < 40; round++) {
    const curves = Array.from({ length: 4 + round % 9 }, () => [
      () => L([r() * size, r() * size], [r() * size, r() * size]), () => C([20 + r() * 60, 20 + r() * 60], 5 + r() * 18),
      () => S.arc([20 + r() * 60, 20 + r() * 60], 8 + r() * 25, r() * 360, r() * 600 - 300), () => B([r() * 60, r() * 60], [40 + r() * 60, 40 + r() * 60])
    ][Math.floor(r() * 4)]()).flat()
    const rs = find(curves)
    // Paint the curves on a grid, flood the background, and count each patch that is left.
    const px = size * 1.4 / N, wall = new Uint8Array(N * N), at = ([x, y]) => [Math.floor((x + 20) / px), Math.floor((y + 20) / px)]
    for (const c of curves) {
      const n = Math.ceil(S.lengthOf(c) / px * 3)
      for (let i = 0; i <= n; i++) { const [x, y] = at(S.pointAt(c, i / n)); if (x >= 0 && y >= 0 && x < N && y < N) wall[y * N + x] = 1 }
    }
    const label = new Int32Array(N * N), sizes = [0]
    for (let s = 0; s < N * N; s++) {
      if (wall[s] || label[s]) continue
      const id = sizes.length, todo = [s]
      let count = 0; label[s] = id
      while (todo.length) {
        const k = todo.pop(), x = k % N
        count++
        for (const m of [x ? k - 1 : -1, x < N - 1 ? k + 1 : -1, k - N, k + N]) if (m >= 0 && m < N * N && !wall[m] && !label[m]) { label[m] = id; todo.push(m) }
      }
      sizes.push(count)
    }
    const patches = sizes.map((n, id) => ({ id, area: n * px * px })).filter(p => p.id && p.id !== label[0])
    // Every patch big enough to see must be one region, and the other way round.
    const big = rs.filter(q => Math.min(...R.regionCurves(q).map(c => S.nearest(c, q.inside).d)) > 3 * px)
    const seen = new Set()
    for (const q of big) {
      // A stray line may run right through the inside point, so look around it for paper.
      const [x, y] = at(q.inside), id = [0, 1, -1, 2, -2].flatMap(i => [0, 1, -1, 2, -2].map(j => label[(y + j) * N + x + i])).find(v => v)
      const patch = patches.find(p => p.id === id)
      assert.ok(patch, `round ${round}: a region where the picture shows none`)
      assert.ok(!seen.has(patch.id), `round ${round}: two regions in one patch`); seen.add(patch.id)
      // Narrow tips close up in the picture and stray lines cover some paper, so it can only show less.
      const edge = R.regionCurves(q).reduce((s, c) => s + S.lengthOf(c), 0) * px
      let stray = 0
      for (let i = Math.floor((q.box[0] + 20) / px); i <= (q.box[2] + 20) / px; i++) for (let j = Math.floor((q.box[1] + 20) / px); j <= (q.box[3] + 20) / px; j++)
        if (wall[j * N + i] && R.regionAt([q], [(i + .5) * px - 20, (j + .5) * px - 20])) stray += px * px
      assert.ok(patch.area < q.area + 1e-6 && patch.area > q.area - 1.2 * edge - stray, `round ${round}: ${patch.area} against ${q.area}`)
    }
    for (const p of patches.filter(p => p.area > 12 * px)) {
      const k = label.indexOf(p.id)
      assert.ok(R.regionAt(rs, [((k % N) + .5) * px - 20, (Math.floor(k / N) + .5) * px - 20]), `round ${round}: missed a patch of ${p.area}`)
    }
  }
})

test('random points are in at most one region, and areas never overlap', () => {
  const r = dice(22)
  for (let round = 0; round < 30; round++) {
    const curves = Array.from({ length: 25 }, () => r() < .5 ? C([r() * 100, r() * 100], 3 + r() * 25) : L([r() * 100, r() * 100], [r() * 100, r() * 100]))
    const rs = find(curves)
    for (let i = 0; i < 400; i++) {
      const p = [r() * 100, r() * 100]
      assert.ok(rs.filter(q => R.regionAt([q], p)).length <= 1)
      // Inside any circle means inside some region: a circle always encloses.
      if (curves.some(c => c.kind === 'circle' && S.distance(c.c, p) < c.r - .01)) assert.ok(R.regionAt(rs, p))
    }
  }
})

test('picking several areas joins them without seams', () => {
  const rs = find(C([0, 0], 5), C([5, 0], 5)), all = R.unite(rs)
  assert.equal(all.length, 1); close(all[0].area, total(rs), 1e-9); assert.equal(all[0].outer.length, 2); sound(all[0])
  const cells = find([0, 1, 2, 3].flatMap(i => [L([0, i], [3, i]), L([i, 0], [i, 3])]))
  const ring = R.unite(cells.filter(c => S.distance(c.inside, [1.5, 1.5]) > .7))
  assert.equal(ring.length, 1); assert.equal(ring[0].holes.length, 1); close(ring[0].area, 8, 1e-9); sound(ring[0])
  assert.equal(R.unite(cells.filter(c => Math.abs(c.inside[0] - 1.5) > .7)).length, 2, 'two that do not touch stay two')
})

test('join, cut and intersect add up, for random shapes', () => {
  const r = dice(23)
  const shape = () => [() => [C([30 + r() * 40, 30 + r() * 40], 8 + r() * 20)], () => B([r() * 40, r() * 40], [50 + r() * 40, 50 + r() * 40]),
    () => S.slot([20 + r() * 60, 20 + r() * 60], [20 + r() * 60, 20 + r() * 60], 5 + r() * 15), () => S.regularPolygon([50, 50], 3 + Math.floor(r() * 5), 15 + r() * 25, { rotation: r() * 360 })][Math.floor(r() * 4)]()
  for (let i = 0; i < 300; i++) {
    const a = find(shape()), b = find(shape()), [join, cut, both] = ['join', 'cut', 'intersect'].map(op => { const q = R.combine(a, b, op); q.forEach(sound); return total(q) })
    close(join, total(a) + total(b) - both, 1e-6, 'join'); close(cut, total(a) - both, 1e-6, 'cut')
  }
})

test('ids hold while a sketch is dragged around, and change when the walls do', () => {
  const draw = (x, r) => [...B([0, 0], [40, 40], 'box').map((l, i) => ({ ...l, id: 'side' + i })), C([x, 20], r, 'hole'), L([-5, 30], [45, 32], 'cut')]
  const names = curves => find(curves).map(q => q.id).sort().join()
  const first = names(draw(20, 5))
  for (const [x, r] of [[21, 5], [18.4, 6.2], [15, 3]]) assert.equal(names(draw(x, r)), first)
  assert.notEqual(names(draw(20, 14)), first, 'the hole now crosses the line')
})

test('loose ends explain why nothing fills', () => {
  const gap = [L([0, 0], [10, 0], 'a'), L([10, 0], [10, 10], 'b'), L([10, 10], [0, 10], 'c'), L([0, 10], [0, .4], 'd')]
  assert.equal(find(gap).length, 0)
  const ends = R.looseEnds(gap, 2)
  assert.deepEqual(ends.map(e => e.id).sort(), ['a', 'd']); assert.deepEqual(ends.find(e => e.id === 'd').to, [0, 0]); close(ends[0].gap, .4)
  assert.deepEqual(R.looseEnds(B([0, 0], [5, 5])), [])
  assert.equal(R.looseEnds([L([0, 0], [10, 0], 'a')], 1)[0].to, undefined)
})

test('corners that miss by a hair still join, a visible gap stays open', () => {
  const r = dice(24)
  for (let i = 0; i < 200; i++) {
    const shape = S.regularPolygon([0, 0], 3 + i % 6, 20), off = p => S.polar(p, .0009, r() * 360)
    assert.equal(find(shape.map(l => L(off(l.a), off(l.b)))).length, 1)
    assert.equal(find(shape.map((l, k) => k ? l : L(S.pointAt(l, .003), l.b))).length, 0)
  }
})

test('thin tips stay clean when curves become segments', () => {
  // Circles that touch from inside leave a crescent that runs out to nothing.
  for (const [a, b] of [[5, 3], [5, 4.9], [50, 1], [20, 19]]) for (const turn of [0, 33, 90]) {
    const rs = find(C([0, 0], a), C(S.polar([0, 0], a - b, turn), b), L([0, 0], S.polar([0, 0], a * 1.5, turn)))
    for (const q of rs) { const p = R.regionPoints(q); assert.ok(validLoop(p.outer), `${a} ${b} ${turn}`); assert.ok(p.outer.length < 200) }
  }
  // Two circles that just overlap, down to a sliver.
  for (const d of [9.9, 9.99, 5, 1, .2, .05]) for (const q of find(C([0, 0], 5), C([d, 0], 5))) if (q.area > .01) assert.ok(validLoop(R.regionPoints(q).outer), `overlap ${d}`)
})

test('regions become features the model accepts', () => {
  const load = s => readDrawing({ id: 'a', name: 'a', modified: 1, selected: '', features: [constrain({ ...base, ...s, id: 'f', body: 'f' })] })
  const plate = R.regionShapes(find(B([0, 0], [40, 30]), C([10, 10], 3), S.slot([25, 8], [25, 22], 6))[0])
  assert.deepEqual([plate.outer.shape, plate.holes.map(h => h.shape).sort()], ['rect', ['circle', 'rect']])
  ;[plate.outer, ...plate.holes].forEach(load)
  const r = dice(25)
  let made = 0
  for (let i = 0; i < 60; i++) {
    const curves = Array.from({ length: 10 }, () => r() < .5 ? C([r() * 100, r() * 100], 5 + r() * 25) : L([r() * 100, r() * 100], [r() * 100, r() * 100]))
    for (const q of find(curves)) {
      if (q.area < 1) continue
      const s = R.regionShapes(q), p = R.regionPoints(q)
      if (Math.min(s.outer.w, s.outer.d) < .5) continue
      load(s.outer); made++
      assert.ok(validLoop(p.outer) && p.holes.every(validLoop))
      const flat = v => v.reduce((t, a, k) => t + S.cross(a, v[(k + 1) % v.length]), 0) / 2
      const length = R.regionCurves(q).reduce((t, c) => t + S.lengthOf(c), 0)
      close(flat(p.outer) - p.holes.reduce((t, h) => t + flat(h), 0), q.area, .02 * length)
    }
  }
  assert.ok(made > 300, String(made))
})

test('far from the origin, very large and very small', () => {
  for (const [x, k] of [[0, 1], [5000, 1], [-9000, .1], [0, 100], [900, .02]]) {
    const at = (p) => [x + p[0] * k, x + p[1] * k], rs = find(B(at([0, 0]), at([10, 10])), C(at([5, 5]), 3 * k), L(at([-5, 5]), at([15, 5])))
    assert.equal(rs.length, 4); close(total(rs) / k / k, 100, 1e-5)
  }
})

test('fast enough to run on every move of a finger', () => {
  const r = dice(26), curves = Array.from({ length: 300 }, () => r() < .5 ? C([r() * 400, r() * 400], 3 + r() * 20) : L([r() * 400, r() * 400], [r() * 400, r() * 400]))
  R.findRegions(curves.slice(0, 40))
  let t = performance.now(); const small = R.findRegions(curves.slice(0, 40)); const a = performance.now() - t
  t = performance.now(); const large = R.findRegions(curves); const b = performance.now() - t
  console.log(`   40 curves, ${small.length} areas: ${a.toFixed(1)} ms.  300 curves, ${large.length} areas: ${b.toFixed(0)} ms`)
  assert.ok(a < 60)
})

test('the middle of an area with straight and round sides', () => {
  // Half a disc: 4 r / 3 pi from its straight side.
  const [half] = R.findRegions([L([0, -10], [0, 10]), S.arc([0, 0], 10, -90, 180)])
  assert.ok(Math.abs(half.centroid[0] - 40 / (3 * Math.PI)) < 1e-9 && Math.abs(half.centroid[1]) < 1e-9)
  // With a round hole in it, far from the origin.
  const [cut] = R.findRegions([L([500, 90], [500, 110]), S.arc([500, 100], 10, -90, 180), C([504, 101], 2)])
  const a = 50 * Math.PI, b = 4 * Math.PI, x = (a * 40 / (3 * Math.PI) - b * 4) / (a - b), y = -b / (a - b)
  assert.ok(Math.abs(cut.centroid[0] - 500 - x) < 1e-9 && Math.abs(cut.centroid[1] - 100 - y) < 1e-9)
})
