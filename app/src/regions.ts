/**
 * Closed-shape detection. Lines, arcs and circles may cross, touch, overlap or
 * overshoot in any order; findRegions() returns every area they close off, so a
 * tap can pick one and pull it into a solid.
 *
 *   findRegions(curves)          all enclosed areas, each with its holes
 *   regionAt(regions, p)         the one under a finger
 *   unite(regions)               several picked together, without the seams between them
 *   combine(a, b, 'cut')         join, cut or intersect two sets of areas
 *   looseEnds(curves, reach)     why a shape does not fill: ends that meet nothing
 *   regionShapes(region)         Feature fields for the outline and for each hole
 *   regionPoints(region)         the same as plain points, arcs turned into short segments
 *
 * Pure geometry, millimetres, no state. Arcs stay exact throughout.
 */
import {
  add, angleOf, arcThrough, boundsOf, cross, distance, dot, endOf, heading, intersect, lengthOf, line,
  nearest, pointAt, reverse, startOf, sub, tangentAt, toPoints, toShape, turn,
  type Arc, type Box, type Curve, type Line, type Pt, type Shape
} from './sketchTools.ts'
import { inChain, ownerOf } from './smooth.ts'

export interface Region {
  /** Same id while the same curves enclose it, so a feature can stay attached while the sketch is edited. */
  id: string
  /** Outline, counterclockwise. */
  outer: Curve[]
  /** Holes, clockwise. A round hole is one circle, which has no direction. */
  holes: Curve[][]
  /** mm², holes left out. */
  area: number
  centroid: Pt
  /** A point well inside, for a label or a handle. The centroid of a ring is not inside it. */
  inside: Pt
  box: Box
}
export interface RegionOptions {
  /** Ends that miss each other, or a curve they should rest on, by up to this many mm still count as joined. */
  tolerance?: number
}
/** The model keeps 0.001 mm, so two neighbours can disagree by a little more than that. */
const TOLERANCE = .002
/** Once the misses are healed the rest is exact, give or take rounding. */
const EXACT = 1e-6
/** A corner this close to a curve is on it. A little more than places are off. */
const ON = 2e-6
/** Thinner than this is where two outlines nearly coincide, not an area anyone drew. */
const SLIVER = .005
const RAD = Math.PI / 180

/** Curves worth looking at, with small misses closed. Nothing that already meets is touched. */
function heal(input: Curve[], tol: number): Curve[] {
  const usable = (c: Curve) => c.kind === 'line' ? distance(c.a, c.b) > 1e-9 && [...c.a, ...c.b].every(Number.isFinite)
    : [c.c[0], c.c[1], c.r].every(Number.isFinite) && (c.kind === 'circle' ? c.r > tol : lengthOf(c) > 1e-9)
  const curves = input.map((c, i): Curve => ({ ...c, id: c.id ?? '#' + i })).filter(usable)
  const { at, node } = places(tol)
  const ends = curves.map(c => c.kind === 'circle' ? undefined : [node(startOf(c)), node(endOf(c))])
  const using: number[][] = at.map(() => [])
  ends.forEach((e, i) => e?.forEach(n => using[n].push(i)))
  const refit = (i: number) => {
    const c = curves[i], [s, e] = ends[i]!.map(n => at[n])
    if (distance(startOf(c), s) + distance(endOf(c), e) < 1e-9) return
    // The bend of a very short arc says nothing any more once its ends have moved.
    curves[i] = c.kind === 'line' || lengthOf(c) < 8 * tol ? line(s, e, c.id) : arcThrough(s, pointAt(c, .5), e, c.id)
  }
  ends.forEach((e, i) => e && refit(i))
  // An end that stops just short of a curve, or just past it, moves onto it. A move can upset
  // an earlier one, so go round until nothing changes. Nothing moves further than twice tol.
  let box = curves.map(c => boundsOf(c))
  const near = nearby(box, 4 * tol), was = at.slice()
  /** The curves that pass an end within tol without beginning or ending there. */
  const passing = (n: number) => near(at[n]).flatMap(i => {
    const p = at[n], b = box[i]
    if (p[0] < b[0] - tol || p[0] > b[2] + tol || p[1] < b[1] - tol || p[1] > b[3] + tol || ends[i]?.includes(n)) return []
    const hit = nearest(curves[i], p)
    return hit.d <= tol ? [{ ...hit, i }] : []
  })
  for (let round = 0, moved = true; moved && round < 8; round++) {
    moved = false
    for (let n = 0; n < at.length; n++) {
      const best = passing(n).reduce<{ d: number; p: Pt } | undefined>((a, b) => a && a.d < b.d ? a : b, undefined)
      if (!best || best.d < 1e-9 || distance(best.p, was[n]) > 2 * tol) continue
      at[n] = best.p; moved = true
      for (const i of using[n]) { refit(i); box[i] = boundsOf(curves[i]) }
    }
  }
  // Where short pieces turn back on themselves the ends chase each other. There the curve gets a corner at the end instead.
  const corners = new Map<number, { t: number; p: Pt }[]>()
  for (let n = 0; n < at.length; n++) for (const { i, t, d } of passing(n)) if (d > EXACT / 2 && ends[i]) corners.set(i, [...corners.get(i) ?? [], { t, p: at[n] }])
  return curves.flatMap((c, i): Curve[] => {
    // A speck has both of its ends in one place now, so whatever it lay between is joined.
    if (!usable(c) || ends[i] && ends[i]![0] === ends[i]![1] && lengthOf(c) < 3 * tol) return []
    const list = corners.get(i)?.sort((a, b) => a.t - b.t)
    if (!list || c.kind === 'circle') return [c]
    let from = startOf(c), s = 0
    return [...list, { t: 1, p: endOf(c) }].map(({ t, p }) => {
      const piece = c.kind === 'line' || lengthOf(c) * (t - s) < 8 * tol ? line(from, p, c.id) : arcThrough(from, pointAt(c, (s + t) / 2), p, c.id)
      from = p; s = t
      return piece
    }).filter(k => lengthOf(k) > 1e-9)
  })
}
/** The curves that come near a place, without looking at all of them. A drawing from a file can have thousands. */
function nearby(box: Box[], margin: number): (p: Pt) => number[] {
  const x0 = Math.min(...box.map(b => b[0])), y0 = Math.min(...box.map(b => b[1])), n = Math.min(64, Math.ceil(Math.sqrt(box.length)))
  const w = Math.max(...box.map(b => b[2] - x0), 1e-9) / n, h = Math.max(...box.map(b => b[3] - y0), 1e-9) / n
  const at = (v: number) => Math.max(0, Math.min(n - 1, Math.floor(v))), cells: number[][] = Array.from({ length: n * n }, () => [])
  box.forEach((b, i) => {
    for (let y = at((b[1] - margin - y0) / h); y <= at((b[3] + margin - y0) / h); y++)
      for (let x = at((b[0] - margin - x0) / w); x <= at((b[2] + margin - x0) / w); x++) cells[y * n + x].push(i)
  })
  return p => cells[at((p[1] - y0) / h) * n + at((p[0] - x0) / w)] ?? []
}
/** Numbered points. Anything within tol of a known point gets that point's number. */
function places(tol: number) {
  const at: Pt[] = [], bins = new Map<string, number[]>(), cell = 2 * tol
  function node(p: Pt): number {
    const x = Math.floor(p[0] / cell), y = Math.floor(p[1] / cell)
    let best = -1, gap = tol * 1.000001
    for (let i = x - 1; i <= x + 1; i++) for (let j = y - 1; j <= y + 1; j++)
      for (const k of bins.get(i + ',' + j) ?? []) {
        const d = distance(at[k], p)
        if (d <= gap) { gap = d; best = k }
      }
    if (best >= 0) return best
    const key = x + ',' + y
    if (!bins.has(key)) bins.set(key, [])
    bins.get(key)!.push(at.length)
    return at.push(p) - 1
  }
  return { at, node }
}

// ------------------------------------------------- cutting curves at every meeting point

type Edge = { c: Line | Arc; u: number; v: number; ref: string }
type Graph = { at: Pt[]; edges: Edge[] }

function arrange(input: Curve[], tolerance: number): Graph {
  const curves = heal(input, tolerance), tol = EXACT
  const { at, node } = places(tol)
  // Real ends first, so a drawn corner keeps its exact place and crossings settle on it.
  const ends = curves.map(c => c.kind === 'circle' ? undefined : [node(startOf(c)), node(endOf(c))])
  const cuts: { t: number; n: number }[][] = curves.map((_, i) => ends[i] ? [{ t: 0, n: ends[i]![0] }, { t: 1, n: ends[i]![1] }] : [])
  const given = at.length, found: { i: number; j: number; p: Pt; ta: number; tb: number }[] = []

  const box = curves.map(c => boundsOf(c))
  const order = curves.map((_, i) => i).sort((i, j) => box[i][0] - box[j][0])
  let open: number[] = []
  for (const i of order) {
    open = open.filter(j => box[j][2] >= box[i][0] - tol)
    for (const j of open) if (box[j][3] >= box[i][1] - tol && box[j][1] <= box[i][3] + tol) meet(i, j)
    open.push(i)
  }
  function meet(i: number, j: number) {
    const a = curves[i], b = curves[j]
    // An end resting on the other curve. This also cuts curves that lie on top of each other.
    const rest = (k: number, on: number) => ends[k]?.forEach(n => {
      const hit = nearest(curves[on], at[n])
      if (hit.d <= ON) cuts[on].push({ t: hit.t, n })
    })
    rest(i, j); rest(j, i)
    if (!alongside(a, b, tol)) for (const hit of intersect(a, b, tol)) found.push({ i, j, ...hit })
  }
  // Curves that meet at a shallow angle cross somewhere close by. Where an end lies on both of them, that is the place.
  const bins = new Map<string, number[]>(), key = (x: number, y: number) => Math.floor(x / SLIVER) + ',' + Math.floor(y / SLIVER)
  at.forEach((p, n) => bins.set(key(...p), [...bins.get(key(...p)) ?? [], n]))
  const settled = (i: number, j: number, p: Pt) => {
    let best: { n: number; ta: number; tb: number } | undefined, gap = SLIVER
    for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const n of bins.get(key(p[0] + x * SLIVER, p[1] + y * SLIVER)) ?? []) {
      const d = distance(p, at[n])
      if (d > gap) continue
      const [a, b] = [nearest(curves[i], at[n]), nearest(curves[j], at[n])]
      if (Math.max(a.d, b.d) <= ON) { best = { n, ta: a.t, tb: b.t }; gap = d }
    }
    return best
  }
  for (const { i, j, p, ta, tb } of found) {
    const own = ends[i] && (ta === 0 || ta === 1) ? ends[i]![ta] : ends[j] && (tb === 0 || tb === 1) ? ends[j]![tb] : undefined
    const at = own !== undefined ? { n: own, ta, tb } : settled(i, j, p) ?? { n: node(p), ta, tb }
    cuts[i].push({ t: at.ta, n: at.n }); cuts[j].push({ t: at.tb, n: at.n })
  }
  // Where two curves cross, a third one can run through that lies on one of them. It needs a corner there too.
  const crossings = at.slice(given).map((p, k) => ({ p, n: given + k })).sort((a, b) => a.p[0] - b.p[0])
  curves.forEach((c, i) => {
    let lo = 0, hi = crossings.length
    while (lo < hi) { const m = (lo + hi) >> 1; if (crossings[m].p[0] < box[i][0] - tol) lo = m + 1; else hi = m }
    for (; lo < crossings.length && crossings[lo].p[0] <= box[i][2] + tol; lo++) {
      const { p, n } = crossings[lo]
      if (p[1] < box[i][1] - tol || p[1] > box[i][3] + tol || cuts[i].some(k => k.n === n)) continue
      const hit = nearest(c, p)
      if (hit.d <= ON) cuts[i].push({ t: hit.t, n })
    }
  })

  const edges: Edge[] = [], known = new Map<string, Edge[]>()
  function put(c: Line | Arc, u: number, v: number, ref: string) {
    if (u === v) {
      if (lengthOf(c) <= 6 * tol) return
      const [p, q] = [part(c, 0, .5), part(c, .5, 1)], m = node(pointAt(c, .5))
      if (m === u) return
      put(p, u, m, ref); put(q, m, v, ref)
      return
    }
    // Lines end exactly on their nodes. An arc keeps its center and radius, whatever is left of it:
    // bending a short piece to fit would send its center anywhere.
    if (c.kind === 'line') c = { ...c, a: at[u], b: at[v] }
    const key = u < v ? u + '_' + v : v + '_' + u, mid = pointAt(c, .5)
    const same = known.get(key) ?? []
    // Two ways from corner to corner this close to each other enclose nothing. One is enough.
    if (same.some(o => distance(pointAt(o.c, .5), mid) <= SLIVER)) return
    const edge = { c, u, v, ref }
    same.push(edge); known.set(key, same); edges.push(edge)
  }
  curves.forEach((c, i) => {
    const ref = c.id!, list = cuts[i].sort((p, q) => p.t - q.t)
    if (c.kind !== 'circle') {
      for (let k = 1; k < list.length; k++) if (list[k].t > list[k - 1].t || list[k].n !== list[k - 1].n)
        put(part(c, list[k - 1].t, list[k].t), list[k - 1].n, list[k].n, ref)
      return
    }
    if (!list.length) list.push({ t: 0, n: node(pointAt(c, 0)) })
    const distinct = list.filter((p, k) => !k || p.n !== list[k - 1].n)
    if (distinct.length > 1 && distinct[0].n === distinct.at(-1)!.n) distinct.pop()
    distinct.forEach((p, k) => {
      const next = distinct[k + 1] ?? { t: distinct[0].t + 1, n: distinct[0].n }
      put({ kind: 'arc', c: c.c, r: c.r, start: turn(360 * p.t), sweep: 360 * (next.t - p.t), id: c.id }, p.n, next.n, ref)
    })
  })
  return { at, edges }
}
function part(c: Line | Arc, s: number, t: number): Line | Arc {
  if (c.kind === 'line') return line(pointAt(c, s), pointAt(c, t), c.id)
  return { ...c, start: turn(c.start + c.sweep * s), sweep: c.sweep * (t - s) }
}
/** Two curves on the same track. They share a stretch, not a crossing. */
function alongside(a: Curve, b: Curve, tol: number): boolean {
  if (a.kind === 'line' && b.kind === 'line') {
    // Compare over the stretch they have in common, however short it is next to the lines.
    const [l, s] = lengthOf(a) >= lengthOf(b) ? [a, b] : [b, a]
    const u = tangentAt(l, 0), p = [s.a, s.b].map(q => dot(sub(q, l.a), u)), n = lengthOf(l)
    const lo = Math.max(0, Math.min(...p)), hi = Math.min(n, Math.max(...p))
    if (hi - lo <= tol) return false
    return [lo, hi].every(k => nearest(s, add(l.a, u, k)).d <= tol)
  }
  return a.kind !== 'line' && b.kind !== 'line' && distance(a.c, b.c) <= tol && Math.abs(a.r - b.r) <= tol
}

// ------------------------------------------------- walking around each area

type Face = { outer: number[]; holes: number[][]; area: number }
/** Half edge 2e runs along edge e, 2e + 1 runs back. The area it borders is on its left. */
type Faces = { faces: Face[]; of: Int32Array }

function walk({ at, edges }: Graph, alive: Uint8Array): Faces {
  const from = (h: number) => h & 1 ? edges[h >> 1].v : edges[h >> 1].u
  const curve = (h: number) => h & 1 ? reverse(edges[h >> 1].c) : edges[h >> 1].c
  const degree = new Int32Array(at.length), touching: number[][] = at.map(() => [])
  edges.forEach((e, i) => { if (alive[i]) { degree[e.u]++; degree[e.v]++; touching[e.u].push(i); touching[e.v].push(i) } })
  const drop = (i: number) => {
    // Cutting one stray end can expose the next, all the way back to a real corner.
    const work = [i]
    while (work.length) {
      const k = work.pop()!
      if (!alive[k]) continue
      alive[k] = 0
      for (const n of [edges[k].u, edges[k].v]) if (--degree[n] === 1) work.push(touching[n].find(j => alive[j])!)
    }
  }
  edges.forEach((e, i) => { if (alive[i] && (degree[e.u] === 1 || degree[e.v] === 1)) drop(i) })

  /** How far from its corner an edge can be followed. */
  const span = (h: number) => {
    const { c, u, v } = edges[h >> 1]
    return c.kind === 'arc' && Math.abs(c.sweep) > 180 ? 2 * c.r : distance(at[u], at[v])
  }
  /** Which way the edge is at that distance from its corner. An arc can miss its corners by a hair, and that is shared out along it. */
  const look = (h: number, far: number): Pt => {
    const c = curve(h) as Line | Arc, [p, q] = [at[from(h)], at[from(h ^ 1)]]
    if (c.kind === 'line') return sub(q, p)
    const s = Math.min(1, 2 * Math.asin(Math.min(1, far / (2 * c.r))) / RAD / Math.abs(c.sweep)), [m, a, b] = [pointAt(c, s), startOf(c), endOf(c)]
    return [0, 1].map(k => m[k] + (p[k] - a[k]) * (1 - s) + (q[k] - b[k]) * s - p[k]) as Pt
  }
  const next = new Int32Array(edges.length * 2).fill(-1), loop = new Int32Array(edges.length * 2)
  let cycles: number[][] = []
  for (;;) {
    for (let n = 0; n < at.length; n++) {
      if (degree[n] < 2) continue
      const live = touching[n].filter(i => alive[i]).flatMap(i => [2 * i, 2 * i + 1].filter(h => from(h) === n))
      // Order the edges by where they cross a small circle around the corner. Unlike the bare
      // direction, that also tells apart a line and an arc that leave in the same direction.
      const reach = .5 * Math.min(...live.map(span)), out = live.map(h => ({ h, a: angleOf(look(h, reach)) })).sort((p, q) => p.a - q.a)
      // Two that run side by side show at the end of the shorter one which is on which side. Begin where no two are close.
      const close = (k: number) => turn(out[(k + 1) % out.length].a - out[k].a) < .05
      const start = out.findIndex((_, k) => !close((k || out.length) - 1))
      if (start > 0) out.push(...out.splice(0, start))
      for (let round = 0, moved = out.some((_, k) => close(k)); moved && round < out.length; round++) {
        moved = false
        for (let k = 0; k + 1 < out.length; k++) {
          const [p, q] = [out[k], out[k + 1]], far = .999 * Math.min(span(p.h), span(q.h))
          if (turn(q.a - p.a + .05) < .1 && cross(look(p.h, far), look(q.h, far)) < 0) { out[k] = q; out[k + 1] = p; moved = true }
        }
      }
      out.forEach(({ h }, k) => { next[h ^ 1] = out[(k || out.length) - 1].h })
    }
    cycles = []; loop.fill(-1)
    for (let h = 0; h < loop.length; h++) {
      if (!alive[h >> 1] || loop[h] >= 0) continue
      const cycle: number[] = []
      for (let k = h; loop[k] < 0; k = next[k]) { loop[k] = cycles.length; cycle.push(k) }
      cycles.push(cycle)
    }
    // The same area on both sides means a line that joins two shapes without enclosing anything.
    const bridges = edges.map((_, i) => i).filter(i => alive[i] && loop[2 * i] === loop[2 * i + 1])
    if (!bridges.length) break
    bridges.forEach(drop)
  }

  // Shapes that are linked by shared corners form one island.
  const island = at.map((_, i) => i)
  const find = (i: number): number => { while (island[i] !== i) i = island[i] = island[island[i]]; return i }
  edges.forEach((e, i) => { if (alive[i]) island[find(e.u)] = find(e.v) })

  const faces: Face[] = [], owner = cycles.map(() => -1), outside: { cycle: number; loops: number[][] }[] = []
  cycles.forEach((cycle, k) => {
    const loops = simple(cycle, from).map(l => ({ l, a: signedArea(l.map(curve)) }))
    // All of it together tells an area from a way around the outside. That one can have a speck that turns the other way.
    const area = loops.reduce((s, l) => s + l.a, 0), outer = area > 0 && loops.filter(l => l.a > 0).sort((p, q) => q.a - p.a)[0]
    if (outer) owner[k] = faces.push({ outer: outer.l, holes: loops.filter(l => l !== outer).map(l => l.l), area }) - 1
    else outside.push({ cycle: k, loops: loops.filter(l => l.a < 0).map(l => l.l) })
  })
  // An island inside an area of another island is a hole in it. The tightest area around it wins.
  const around = faces.map(f => {
    const c = f.outer.map(curve)
    return { c, box: boundsOf(c), size: signedArea(c), home: find(from(f.outer[0])) }
  })
  for (const { cycle, loops } of outside) {
    if (!loops.length) continue
    const p = at[from(loops[0][0])], home = find(from(loops[0][0]))
    let best = -1
    around.forEach((o, i) => {
      if (o.home === home || p[0] < o.box[0] || p[0] > o.box[2] || p[1] < o.box[1] || p[1] > o.box[3]) return
      if ((best < 0 || o.size < around[best].size) && contains(o.c, p)) best = i
    })
    if (best < 0) continue
    owner[cycle] = best
    faces[best].holes.push(...loops)
    faces[best].area += loops.reduce((s, l) => s + signedArea(l.map(curve)), 0)
  }
  return { faces, of: loop.map(k => k < 0 ? -1 : owner[k]) }
}
/** Split a walk that passes a corner twice into loops that do not. */
function simple(cycle: number[], from: (h: number) => number): number[][] {
  const loops: number[][] = [], stack: number[] = [], seen = new Map<number, number>()
  for (const h of cycle) {
    const n = from(h), k = seen.get(n)
    if (k !== undefined) {
      const l = stack.splice(k)
      for (const x of l) seen.delete(from(x))
      loops.push(l)
    }
    seen.set(n, stack.length); stack.push(h)
  }
  loops.push(stack)
  return loops
}

// ------------------------------------------------- results

/** Every area enclosed by the curves, largest first. */
export function findRegions(curves: Curve[], { tolerance = TOLERANCE }: RegionOptions = {}): Region[] {
  const graph = arrange(curves, tolerance)
  return describe(graph, walk(graph, new Uint8Array(graph.edges.length).fill(1)))
}

/** Mean width of an area. */
const width = (area: number, around: Curve[]) => 2 * area / around.reduce((s, c) => s + lengthOf(c), 0)

function describe({ edges }: Graph, { faces }: Faces): Region[] {
  const curve = (h: number) => h & 1 ? reverse(edges[h >> 1].c) : edges[h >> 1].c
  const found: (Region & { key: string })[] = []
  for (const f of faces) {
    const outer = tidy(f.outer.map(curve)), holes = f.holes.map(h => tidy(h.map(curve)))
    if (width(f.area, [outer, ...holes].flat()) < SLIVER) continue
    // A spline is many arcs, and how many changes with every edit. Its name stands for all of them.
    const sides = [...f.outer, ...f.holes.flat()].map(h => ownerOf(edges[h >> 1].ref) + (h & 1 ? '-' : '+'))
    found.push({ id: '', key: [...new Set(sides)].sort().join(' '), outer, holes, area: f.area, centroid: centroid(outer, holes, f.area), inside: innerPoint(outer, holes), box: boundsOf(outer) })
  }
  found.sort((a, b) => b.area - a.area)
  // The same curves can enclose several areas. Number those from left to right, then bottom up.
  const groups = new Map<string, typeof found>()
  for (const r of found) groups.set(r.key, [...groups.get(r.key) ?? [], r])
  for (const [key, list] of groups) list.sort((a, b) => a.inside[0] - b.inside[0] || a.inside[1] - b.inside[1])
    .forEach((r, i) => { r.id = 'r' + hash(key) + (i ? '-' + i : '') })
  return found.map(({ key: _, ...r }) => r)
}
/** Rejoin pieces that were only cut because something else touched them there. */
function tidy(loop: Curve[]): Curve[] {
  // Two arcs of a spline can lie on one circle. They stay two, because their names say where the spline really is.
  const joins = (a: Curve, b: Curve) => a.id !== b.id && (inChain(a.id) || inChain(b.id)) ? false : a.kind === 'line' && b.kind === 'line'
    ? Math.abs(cross(tangentAt(a, 0), tangentAt(b, 0))) < 1e-7 && dot(tangentAt(a, 0), tangentAt(b, 0)) > 0
    : a.kind === 'arc' && b.kind === 'arc' && distance(a.c, b.c) < 1e-6 && Math.abs(a.r - b.r) < 1e-6 && a.sweep * b.sweep > 0
  const start = loop.findIndex((c, i) => !joins(loop.at(i - 1)!, c))
  if (start < 0) {
    const a = loop[0] as Arc
    return [{ kind: 'circle', c: a.c, r: a.r, id: a.id }]
  }
  const out: Curve[] = []
  for (let i = 0; i < loop.length; i++) {
    const c = loop[(start + i) % loop.length], last = out.at(-1)
    if (!last || !joins(last, c)) out.push({ ...c })
    else if (last.kind === 'line') last.b = (c as Line).b
    else (last as Arc).sweep += (c as Arc).sweep
  }
  return out
}
function hash(s: string) {
  let a = 0x811c9dc5, b = 0x1000193
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 0x01000193)
    b = Math.imul(b ^ s.charCodeAt(i), 0x5bd1e995) ^ (b >>> 13)
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}

const covers = (r: Region, p: Pt) => p[0] >= r.box[0] && p[0] <= r.box[2] && p[1] >= r.box[1] && p[1] <= r.box[3]
  && contains(r.outer, p) && !r.holes.some(h => contains(h, p))
/** The area under a point, if any. */
export const regionAt = (regions: Region[], p: Pt) => regions.find(r => covers(r, p))
export const regionCurves = (r: Region): Curve[] => [...r.outer, ...r.holes.flat()]

/** Areas picked together, as if the lines between them were never drawn. */
export const unite = (regions: Region[], options?: RegionOptions) =>
  regionsWhere(regions.flatMap(regionCurves), p => regions.some(r => covers(r, p)), options)

/** Join, cut or intersect two sets of areas. They may come from different sketches. */
export function combine(a: Region[], b: Region[], op: 'join' | 'cut' | 'intersect', options?: RegionOptions) {
  const inA = (p: Pt) => a.some(r => covers(r, p)), inB = (p: Pt) => b.some(r => covers(r, p))
  return regionsWhere([...a, ...b].flatMap(regionCurves), p => op === 'join' ? inA(p) || inB(p) : op === 'cut' ? inA(p) && !inB(p) : inA(p) && inB(p), options)
}
/**
 * The parts of the plane where keep is true, given curves that include every place where the
 * answer changes. keep is only asked well inside each part, never on a border.
 */
export function regionsWhere(curves: Curve[], keep: (p: Pt) => boolean, { tolerance = TOLERANCE }: RegionOptions = {}): Region[] {
  const graph = arrange(curves, tolerance)
  const { faces, of } = walk(graph, new Uint8Array(graph.edges.length).fill(1))
  const curve = (h: number) => h & 1 ? reverse(graph.edges[h >> 1].c) : graph.edges[h >> 1].c
  const thin = faces.map(f => width(f.area, [f.outer, ...f.holes].flat().map(curve)) < SLIVER)
  const kept = faces.map((f, i) => !thin[i] && keep(innerPoint(f.outer.map(curve), f.holes.map(h => h.map(curve)))))
  // A sliver between two outlines goes with whatever it has more of around it.
  faces.forEach((f, i) => {
    if (!thin[i]) return
    let vote = 0
    for (const h of [f.outer, ...f.holes].flat()) vote += lengthOf(curve(h)) * (kept[of[h ^ 1]] ? 1 : -1)
    kept[i] = vote > 0
  })
  // Only an edge with a kept area on exactly one side is still an edge of the result.
  const alive = Uint8Array.from(graph.edges, (_, i) => +((kept[of[2 * i]] ?? false) !== (kept[of[2 * i + 1]] ?? false)))
  return describe(graph, walk(graph, alive)).filter(r => keep(r.inside))
}

export interface LooseEnd { p: Pt; id?: string; to?: Pt; gap?: number }
/**
 * Ends that meet nothing, which is why an outline does not fill. With reach, to
 * and gap give the nearest place it could have been meant to join.
 */
export function looseEnds(curves: Curve[], reach = 0, { tolerance = TOLERANCE }: RegionOptions = {}): LooseEnd[] {
  const { at, edges } = arrange(curves, tolerance), degree = new Int32Array(at.length)
  for (const e of edges) { degree[e.u]++; degree[e.v]++ }
  const ends = edges.flatMap(e => [e.u, e.v].filter(n => degree[n] === 1).map(n => ({ n, e })))
  return ends.map(({ n, e }) => {
    const p = at[n], result: LooseEnd = { p, id: e.ref }
    let best = reach
    const offer = (q: Pt, bias = 1) => {
      const d = distance(p, q)
      if (d * bias < best && d > tolerance) { best = d * bias; result.to = q; result.gap = d }
    }
    // Another loose end is the likelier partner, so it wins over a slightly nearer edge.
    for (const o of ends) if (o.n !== n) offer(at[o.n], .6)
    for (const o of edges) if (o !== e) offer(nearest(o.c, p).p)
    return result
  })
}

/** Feature fields for a region: the outline, and each hole as a shape of its own to cut out. */
export function regionShapes(region: Region): { outer: Shape; holes: Shape[] } | undefined {
  const outer = toShape(region.outer)
  const holes = region.holes.map(h => toShape([...h].reverse().map(c => reverse(c))))
  return outer && holes.every(h => h) ? { outer, holes: holes as Shape[] } : undefined
}

/** Outline and holes as points, all counterclockwise, ready for a triangulator or a polygon feature. */
export function regionPoints(region: Region, tolerance?: number): { outer: Pt[]; holes: Pt[][] } {
  const points = (h: Curve[]) => h[0].kind === 'circle' ? toPoints(h, tolerance) : toPoints(h, tolerance).reverse()
  return { outer: toPoints(region.outer, tolerance), holes: region.holes.map(points) }
}

// ------------------------------------------------- exact measures

const signedArea = (loop: Curve[]) => moments(loop)[0]
/** Area and first moments of a loop, arcs exact. Clockwise loops count negative. */
function moments(loop: Curve[]): [area: number, mx: number, my: number] {
  // Measured from a nearby origin, so a small shape far from zero keeps its digits.
  const o = startOf(loop[0])
  let area = 0, mx = 0, my = 0
  for (const c of loop) {
    if (c.kind === 'line') {
      // Under the line, as for arcs: a sum over triangles would only be right if all sides were summed that way.
      const a = sub(c.a, o), b = sub(c.b, o)
      area += cross(a, b) / 2
      mx += (b[1] - a[1]) * (a[0] * a[0] + a[0] * b[0] + b[0] * b[0]) / 6
      my += (a[0] - b[0]) * (a[1] * a[1] + a[1] * b[1] + b[1] * b[1]) / 6
      continue
    }
    const { r } = c, [x, y] = sub(c.c, o)
    if (c.kind === 'circle') { const k = Math.PI * r * r; area += k; mx += k * x; my += k * y; continue }
    const [ca, sa] = heading(c.start), [cb, sb] = heading(c.start + c.sweep), w = c.sweep * RAD
    area += r / 2 * (r * w + x * (sb - sa) - y * (cb - ca))
    mx += r / 2 * (x * x * (sb - sa) + x * r * (w + sb * cb - sa * ca) + r * r * (sb - sa - (sb ** 3 - sa ** 3) / 3))
    my += r / 2 * (y * y * (ca - cb) + y * r * (w - sb * cb + sa * ca) + r * r * (ca - cb + (cb ** 3 - ca ** 3) / 3))
  }
  return [area, mx + area * o[0], my + area * o[1]]
}
function centroid(outer: Curve[], holes: Curve[][], area: number): Pt {
  let [, x, y] = moments(outer)
  for (const h of holes) {
    const [a, mx, my] = moments(h), k = a > 0 ? -1 : 1
    x += mx * k; y += my * k
  }
  return [x / area, y / area]
}

/** Whether a point is inside a closed loop. Arcs count exactly, not as segments. */
export function contains(loop: Curve[], p: Pt): boolean {
  let turns = 0
  for (const c of loop) {
    if (c.kind === 'circle') { if (distance(c.c, p) < c.r) turns += 360; continue }
    const a = sub(startOf(c), p), b = sub(endOf(c), p), seen = Math.atan2(cross(a, b), dot(a, b)) / RAD
    // From inside its circle an arc is seen turning one way all along, so its sweep settles the
    // sign. From outside, an arc and its chord look the same.
    if (c.kind === 'line' || distance(c.c, p) >= c.r) turns += seen
    else turns += c.sweep > 0 ? turn(seen) : -turn(-seen)
  }
  return Math.abs(turns) > 180
}

/** A roomy point inside: the middle of the widest gap on a few level lines through the shape. */
function innerPoint(outer: Curve[], holes: Curve[][]): Pt {
  const all = [...outer, ...holes.flat()], [x0, y0, x1, y1] = boundsOf(outer)
  let best: Pt = [(x0 + x1) / 2, (y0 + y1) / 2], room = -1
  for (const rows of [7, 41]) {
    for (let i = 0; i < rows; i++) {
      const y = y0 + (y1 - y0) * (i + .5137) / rows, xs = level(all, y)
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const p: Pt = [(xs[k] + xs[k + 1]) / 2, y]
        if (xs[k + 1] - xs[k] <= 2 * room) continue
        const r = Math.min(...all.map(c => nearest(c, p).d))
        if (r > room) { room = r; best = p }
      }
    }
    if (room > .02 * Math.min(x1 - x0, y1 - y0)) break
  }
  return best
}
function level(curves: Curve[], y: number): number[] {
  const xs: number[] = []
  for (const c of curves) {
    if (c.kind === 'line') {
      if (c.a[1] > y !== c.b[1] > y) xs.push(c.a[0] + (c.b[0] - c.a[0]) * (y - c.a[1]) / (c.b[1] - c.a[1]))
      continue
    }
    const s = (y - c.c[1]) / c.r
    if (Math.abs(s) >= 1) continue
    const a = Math.asin(s) / RAD
    for (const deg of [a, 180 - a]) if (c.kind === 'circle' || turn(c.sweep < 0 ? c.start - deg : deg - c.start) < Math.abs(c.sweep))
      xs.push(c.c[0] + c.r * heading(deg)[0])
  }
  return xs.sort((a, b) => a - b)
}
