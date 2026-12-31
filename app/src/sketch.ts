/**
 * A sketch you can come back to: loose lines, arcs and circles, the rules and
 * dimensions that tie them together, and the areas they enclose.
 *
 *   let h = history(newSketch())               or history(readSketch(saved))
 *   h = commit(h, addLine(h.now, a, b))        every edit gives a new sketch
 *   h = undo(h)
 *   areas(h.now)                               what can be picked and pulled
 *   profiles(h.now, picks)                     Feature fields for the picked areas
 *   JSON.stringify(h.now)                      what goes into the project file
 *
 * Pure functions, millimetres and degrees, no UI and no model. An edit that
 * cannot be done returns the very sketch it was given, so commit() skips it and
 * undo never has empty steps. A curve keeps its id through every edit.
 */
import {
  add as plus, angleOf, arcFrom, arcThrough, boundsOf, circle, cross, distance, dot, endOf, lengthOf, line, nearest, pointAt, rectangle,
  reverse, startOf, sub, tangentAt, type Curve, type Line, type Pt, type Shape
} from './sketchTools.ts'
import { findRegions, looseEnds, regionAt, regionShapes, unite, type LooseEnd, type Region } from './regions.ts'
import { cut, extend, marks, offsetRegion, pick, roundLimit, roundLoop, trim } from './curveEdit.ts'
import * as rules from './constraints.ts'
import { endsOf, isSmooth, leaving, pointsOf } from './constraints.ts'
import type { Constraint, Dimension, NewConstraint, Sketch, SketchCurve, SplineEnd } from './constraints.ts'
import { textOf, textSplines, inked, validText, type Text } from './lettering.ts'
import { bezierPath, crossing, cubicAt, cutPath, distinct, ellipseOf, isRun, ownerOf, placeOn, refit, runs, speedAt, splineCubics, turnBetween, whole, aroundEllipse, onEllipse, type Piece, type Run, type Splines } from './smooth.ts'

/** What is saved. Plain JSON, and there is nothing else to store. */
export interface SketchDoc extends Sketch {
  version: 1
  /** Number for the next id. It only goes up, so a deleted curve never lends its name to another. */
  next: number
}
export const newSketch = (): SketchDoc => ({ version: 1, next: 1, points: {}, curves: {}, constraints: [] })

/** mm. Closer than this is the same place. Snapped points match far better. */
const SAME = 1e-6
/** mm. A rule that is off by less than this still holds. */
const TRUE = 1e-5
/** mm. Shorter curves are dust: not worth drawing, and no edit may squeeze one that small. */
const LEAST = .001, THIN = .01
const LIMIT = { curves: 4000, points: 12000, constraints: 8000, reach: 1e6 }

// ---------------------------------------------------------------- undo

export interface History { now: SketchDoc; past: SketchDoc[]; future: SketchDoc[] }
export const history = (now: SketchDoc): History => ({ now, past: [], future: [] })
/** Make a sketch the current one. While dragging just draw the result, and commit once when the finger lifts. */
export const commit = (h: History, next: SketchDoc): History =>
  next === h.now ? h : { now: next, past: [...h.past.slice(-99), h.now], future: [] }
export const undo = (h: History): History =>
  h.past.length ? { now: h.past.at(-1)!, past: h.past.slice(0, -1), future: [h.now, ...h.future] } : h
export const redo = (h: History): History =>
  h.future.length ? { now: h.future[0], past: [...h.past, h.now], future: h.future.slice(1) } : h

// ---------------------------------------------------------------- looking

const drawn = new WeakMap<SketchDoc, Curve[]>(), closed = new WeakMap<SketchDoc, Region[]>()
/** The curves with their ids, for drawing and for snap(). */
export function curves(s: SketchDoc): Curve[] {
  let c = drawn.get(s)
  if (!c) drawn.set(s, c = rules.toCurves(s))
  return c
}
/** The splines of the sketch, and the curved sides of its letters, which their arcs only stand for. */
export const splinePaths = (s: SketchDoc): Splines =>
  Object.fromEntries(Object.entries(s.curves).flatMap(([k, c]) => c.kind === 'spline' ? [[k, rules.pathOf(s, k)]] : c.kind === 'text' ? Object.entries(textSplines(k, c.words, s.points[c.at])) : []))
/** Every enclosed area, largest first. */
export function areas(s: SketchDoc): Region[] {
  let a = closed.get(s)
  if (!a) closed.set(s, a = findRegions(curves(s)))
  return a
}
export const areaAt = (s: SketchDoc, p: Pt) => regionAt(areas(s), p)
export const curveAt = (s: SketchDoc, p: Pt, reach: number): string | undefined => {
  const c = curves(s)[pick(curves(s), p, reach)]
  return c && textOf(c.id)
}
/** The point nearest to p. Corners and free ends win over centers, and those over joints where one curve runs smoothly into the next. */
export const pointNear = (s: SketchDoc, p: Pt, reach: number): string | undefined => nearestPoint(s, p, reach)?.id
function nearestPoint(s: SketchDoc, p: Pt, reach: number): { id: string; far: number } | undefined {
  const all = Object.values(s.curves), ends = new Set(all.flatMap(c => c.kind === 'spline' ? c.via : endsOf(c))), smooth = new Set<string>()
  for (const r of s.constraints) if (r.type === 'tangent') for (const k of endsOf(s.curves[r.a])) if (endsOf(s.curves[r.b]).includes(k)) smooth.add(k)
  let best: { id: string; far: number } | undefined
  for (const id of new Set(all.flatMap(pointsOf))) {
    const d = distance(p, s.points[id]), far = d + reach * (smooth.has(id) ? .9 : ends.has(id) ? 0 : .5)
    if (d <= reach && far < (best?.far ?? Infinity)) best = { id, far }
  }
  return best
}
export interface Hit { kind: 'point' | 'curve' | 'area'; id: string }
/**
 * What a finger at p means: a corner, else a curve, else the area it is in. Tap to select it,
 * drag a point with dragPoint and a curve with dragCurve. reach: about 10 px for a mouse, 18 px for a finger.
 */
export function under(s: SketchDoc, p: Pt, reach: number): Hit | undefined {
  // A spline is drawn as many arcs and a text as many letters, but each is one thing to hit.
  const all = new Map<string, { id: string; d: number; size: number }>()
  for (const c of curves(s)) {
    const id = textOf(c.id), k = all.get(id) ?? { id, d: Infinity, size: 0 }
    all.set(id, { id, d: Math.min(k.d, nearest(c, p).d), size: k.size + lengthOf(c) })
  }
  const point = nearestPoint(s, p, reach), close = [...all.values()].filter(k => k.d <= reach)
  // Of two that are about as near, the shorter one is meant. It is the harder one to hit.
  const least = Math.min(...close.map(k => k.d)), hit = close.filter(k => k.d <= least + reach * .25).sort((a, b) => a.size - b.size)[0]
  // Corners take the last bit of a line, but never so much that a short one has no middle left.
  if (point && (!hit || point.far <= hit.d + Math.min(reach * .6, hit.size / 4))) return { kind: 'point', id: point.id }
  if (hit) return { kind: 'curve', id: hit.id }
  // Letters are taken by their ink, not only by their edges.
  const text = textAt(s, p)
  if (text) return { kind: 'curve', id: text }
  const area = areaAt(s, p)
  return area && { kind: 'area', id: area.id }
}
/** The text whose ink is at p. */
export const textAt = (s: SketchDoc, p: Pt): string | undefined =>
  Object.entries(s.curves).find(([, c]) => c.kind === 'text' && inked(c.words, s.points[c.at], p))?.[0]
/** Ends that keep a shape from closing, with the place each was probably meant to reach. */
export const gaps = (s: SketchDoc, reach: number): LooseEnd[] => looseEnds(curves(s), reach)
/** What can still move. freedom 0 means that every size and position is decided. */
export const status = (s: SketchDoc) => rules.status(s)

/** How to remember an area. at finds it again when an edit changed the curves around it. */
export interface Pick { id: string; at: Pt }
export const pickOf = (r: Region): Pick => ({ id: r.id, at: r.inside })
export interface Profile { outer: Shape; holes: Shape[]; /** The areas it is made of, up to date. Store these. */ picks: Pick[] }
/**
 * Feature fields for the picked areas. Areas that touch become one profile
 * without the lines between them. Call it again after an edit and the solid
 * follows. An area that is gone is left out: [] means nothing is left to pull.
 */
export function profiles(s: SketchDoc, picks: Pick[]): Profile[] {
  const all = areas(s), found = [...new Set(picks.flatMap(k => all.find(a => a.id === k.id) ?? regionAt(all, k.at) ?? []))]
  if (!found.length) return []
  return (found.length > 1 ? unite(found) : found).flatMap(r => {
    const shape = regionShapes(r)
    return shape ? { ...shape, picks: found.filter(a => a === r || regionAt([r], a.inside)).map(pickOf) } : []
  })
}

// ---------------------------------------------------------------- drawing

export interface DrawOptions {
  /** Keep what was drawn level, upright, square, smooth or resting on something that way. On unless false. */
  rules?: boolean
}
const copy = (s: SketchDoc): SketchDoc => ({ ...s, points: { ...s.points }, curves: { ...s.curves }, constraints: [...s.constraints] })
const name = (s: SketchDoc, letter: string) => letter + s.next++
const finite = (...v: number[]) => v.every(n => Number.isFinite(n) && Math.abs(n) <= LIMIT.reach)
/** The points and curves a rule talks about. */
const subjects = (c: NewConstraint) => Object.entries(c).flatMap(([k, v]) => k !== 'id' && k !== 'type' && typeof v === 'string' ? [v] : [])
const rule = (s: SketchDoc, r: NewConstraint) => { s.constraints.push({ ...r, id: name(s, 'k') } as Constraint) }

/** While a whole drawing comes in: which points and curves are where, so that nobody has to look through all of them. */
interface Index { points: Map<string, string[]>; curves: Map<string, SketchCurve[]> }
const indexes = new WeakMap<SketchDoc, Index>()
const CELL = .01
const push = <T>(m: Map<string, T[]>, k: string, v: T) => { const list = m.get(k); if (list) list.push(v); else m.set(k, [v]) }
const cell = (x: number, y: number) => Math.floor(x / CELL) + ' ' + Math.floor(y / CELL)
function indexed(s: SketchDoc): SketchDoc {
  const index: Index = { points: new Map(), curves: new Map() }
  for (const [k, [x, y]] of Object.entries(s.points)) push(index.points, cell(x, y), k)
  for (const c of Object.values(s.curves)) for (const p of pointsOf(c)) push(index.curves, p, c)
  indexes.set(s, index)
  return s
}
const placeAt = (s: SketchDoc, p: Pt) => {
  const all = indexes.get(s)?.points, spread = [-SAME, SAME]
  const some = all ? spread.flatMap(x => spread.flatMap(y => all.get(cell(p[0] + x, p[1] + y)) ?? [])) : Object.keys(s.points)
  return some.find(k => Math.abs(s.points[k][0] - p[0]) <= SAME && distance(s.points[k], p) <= SAME)
}
function pointFor(s: SketchDoc, p: Pt): string {
  const there = placeAt(s, p)
  if (there) return there
  const k = name(s, 'p'), index = indexes.get(s)
  s.points[k] = [p[0], p[1]]
  if (index) push(index.points, cell(...p), k)
  return k
}
/** Give a new curve its name, unless it is there already. */
function enter(s: SketchDoc, made: SketchCurve, as?: string): string | undefined {
  const index = indexes.get(s), all = pointsOf(made)
  if ((index ? index.curves.get(all[0]) ?? [] : Object.values(s.curves)).some(o => same(o, made))) return
  const k = as ?? name(s, made.kind[0])
  s.curves[k] = made
  if (index) for (const p of all) push(index.curves, p, made)
  return k
}
/** Put one curve into a draft. Returns its id, or undefined when it has no size or is there already. */
function place(s: SketchDoc, c: Curve, as?: string): string | undefined {
  let made: SketchCurve
  if (c.kind === 'line') {
    if (!finite(...c.a, ...c.b) || distance(c.a, c.b) < LEAST) return
    made = { kind: 'line', a: pointFor(s, c.a), b: pointFor(s, c.b) }
  } else {
    const [a, b] = c.kind === 'arc' && c.sweep < 0 ? [endOf(c), startOf(c)] : [startOf(c), endOf(c)]
    // An arc this flat is a straight line.
    if (c.kind === 'arc' && !finite(...c.c, c.r)) return place(s, line(startOf(c), endOf(c)), as)
    if (!finite(...c.c, c.r) || c.r < LEAST) return
    if (distance(a, b) >= LEAST) made = { kind: 'arc', c: pointFor(s, c.c), a: pointFor(s, a), b: pointFor(s, b) }
    else if (c.kind === 'circle' || Math.abs(c.sweep) > 180) made = { kind: 'circle', c: pointFor(s, c.c), r: c.r }
    else return
  }
  return enter(s, made, as)
}
function same(a: SketchCurve, b: SketchCurve) {
  if (a.kind === 'line' && b.kind === 'line') return a.a === b.a && a.b === b.b || a.a === b.b && a.b === b.a
  if (a.kind === 'circle' && b.kind === 'circle') return a.c === b.c && Math.abs(a.r - b.r) <= SAME
  if (a.kind === 'text' && b.kind === 'text') return a.at === b.at && (a.words === b.words || JSON.stringify(a.words) === JSON.stringify(b.words))
  if (a.kind === 'ellipse' && b.kind === 'ellipse') return a.c === b.c && a.a === b.a && a.from === b.from && a.to === b.to && Math.abs(a.r - b.r) <= SAME
  if (a.kind === 'spline' && b.kind === 'spline') {
    // Through the same points it can still be another curve, by the way it leaves them.
    const shape = (e: SplineEnd | null | undefined) => e ? [e.turn, e.pull ?? 1].map(n => n.toFixed(6)) : [], u = a.ends ?? [], v = b.ends ?? []
    const alike = (via: string[], ends: (SplineEnd | null)[], gaps: number[] = []) => via.join() === b.via.join()
      && [0, 1].every(i => shape(ends[i]).join() === shape(v[i]).join()) && gaps.map(g => g.toFixed(6)).join() === (b.gaps ?? []).map(g => g.toFixed(6)).join()
    return !a.closed === !b.closed && (alike(a.via, u, a.gaps) || alike([...a.via].reverse(), [...u].reverse(), a.closed ? a.gaps && [...a.gaps.slice(0, -1).reverse(), a.gaps.at(-1)!] : a.gaps && [...a.gaps].reverse()))
  }
  return a.kind === 'arc' && b.kind === 'arc' && a.c === b.c && a.a === b.a && a.b === b.b
}
/** A spline passes each point once. Only an open one may end where it began, with a corner there. */
const once = (via: string[], closed: boolean) => new Set(via).size === via.length - (!closed && via.length > 3 && via[0] === via.at(-1) ? 1 : 0)
/** Put a spline into a draft. Points that lie on each other are one. */
function placeSpline(s: SketchDoc, path: { points: Pt[]; closed?: boolean; ends?: [SplineEnd | null, SplineEnd | null]; gaps?: number[] }, as?: string): string | undefined {
  let points = distinct(path.points, path.closed, LEAST), closed = !!path.closed
  // Coming back to where it began, it closes.
  if (!closed && points.length > 3 && distance(points[0], points.at(-1)!) < LEAST && !path.ends) { points = points.slice(0, -1); closed = true }
  if (points.length < (closed ? 3 : 2) || !points.every(p => finite(...p))) return
  const ends = !closed && path.ends?.some(Boolean) ? { ends: path.ends } : {}, gaps = path.gaps?.length === points.length - (closed ? 0 : 1) ? spaced(path.gaps) : {}
  const made: SketchCurve = { kind: 'spline', via: points.map(p => pointFor(s, p)), ...closed ? { closed: true as const } : {}, ...ends, ...gaps }
  return once(made.via, closed) ? enter(s, made, as) : undefined
}
/** Only what differs from the usual is worth writing down. */
const spaced = (gaps: number[]) => gaps.some(g => Math.abs(g - 1) > 1e-9) ? { gaps } : {}
const share = (long: number, a: Pt, b: Pt) => long / Math.sqrt(distance(a, b))
function placeEllipse(s: SketchDoc, c: Pt, tip: Pt, r: number, ends?: [Pt, Pt], as?: string): string | undefined {
  if (!finite(...c, ...tip, r) || r < LEAST || distance(c, tip) < LEAST || ends && (!finite(...ends[0], ...ends[1]) || distance(...ends) < LEAST)) return
  const made: SketchCurve = { kind: 'ellipse', c: pointFor(s, c), a: pointFor(s, tip), r, ...ends ? { from: pointFor(s, ends[0]), to: pointFor(s, ends[1]) } : {} }
  return enter(s, made, as)
}
/** A chain of arcs, as an offset or a pasted drawing brings it, as the one curve it stands for. */
function placeRun(s: SketchDoc, run: Run, as?: string): string | undefined {
  const oval = ellipseOf(run)
  if (oval) {
    const { c, tip, other } = oval, from = run.points[0], to = run.points.at(-1)!
    if (Math.abs(distance(c, tip) - other) < TRUE) return place(s, run.closed ? circle(c, other) : arcThrough(from, run.points[run.points.length >> 1], to), as)
    // It is kept counterclockwise.
    const back = dot(onEllipse(c, tip, other, aroundEllipse(c, tip, other, from)).way, run.start) < 0
    return placeEllipse(s, c, tip, other, run.closed ? undefined : back ? [to, from] : [from, to], as)
  }
  const { points, closed, start, end, pull, long } = refit(run), n = points.length
  const wide = long!.map((l, i) => share(l, points[i], points[(i + 1) % n])), mean = wide.reduce((a, b) => a + b) / wide.length, gaps = wide.map(g => g / mean)
  if (closed) return placeSpline(s, { points, closed, gaps }, as)
  return placeSpline(s, { points, gaps, ends: [{ turn: turnBetween(sub(points[1], points[0]), start!), pull: pull![0] }, { turn: turnBetween(sub(points[n - 1], points[n - 2]), end!), pull: pull![1] }] }, as)
}
/** Write down how new curves were drawn, so later edits keep it. had: the points from before. */
function remember(s: SketchDoc, made: string[], had: Record<string, Pt>): SketchDoc {
  for (const { id: _, ...r } of rules.infer({ ...s, constraints: [] }).constraints) if (subjects(r).some(k => made.includes(k))) rule(s, r)
  // An end that rests on another curve stays on it, or the area next to it would open up.
  const all = rules.toCurves(s), count = new Map<string, number>(), ovals = new Set<string>()
  for (const c of Object.values(s.curves)) for (const p of endsOf(c)) count.set(p, (count.get(p) ?? 0) + 1)
  const rest = (p: string, c: Curve) => {
    const id = textOf(c.id), own = s.curves[id]
    // Nothing ties a point to a spline or to a letter. It just lies there.
    if (own.kind === 'spline' || own.kind === 'text' || pointsOf(own).includes(p) || nearest(c, s.points[p]).d > SAME) return
    if (own.kind === 'ellipse') { if (!ovals.has(id + p)) rule(s, { type: 'on', point: p, curve: id }); ovals.add(id + p); return }
    const middle = c.kind === 'line' && distance(pointAt(c, .5), s.points[p]) <= SAME
    rule(s, middle ? { type: 'midpoint', point: p, line: c.id! } : { type: 'on', point: p, curve: c.id! })
  }
  const holds = new Set(made.flatMap(k => { const c = s.curves[k]; return c.kind === 'circle' || c.kind === 'ellipse' ? [c.c, ...endsOf(c)] : c.kind === 'text' ? [c.at] : endsOf(c) }))
  for (const p of holds) if (!had[p]) for (const c of all) rest(p, c)
  for (const [p, n] of count) if (had[p] && n === 1) for (const c of all) if (made.includes(textOf(c.id))) rest(p, c)
  // Snapping found the arcs that stand for the ellipse. The last thousandths of a millimetre are for the solver.
  const exact = ovals.size ? rules.solve(s) : undefined
  return exact?.ok ? exact.sketch as SketchDoc : s
}

/** Add drawn curves, for example from slot(), regularPolygon() or recognize(). Ends that touch are joined. */
export function add(s: SketchDoc, list: Curve[], { rules: keep = true }: DrawOptions = {}): SketchDoc {
  if (Object.keys(s.curves).length + list.length > LIMIT.curves) return s
  const next = copy(s), made = loops(list).flatMap(c => (isRun(c) ? placeRun(next, c) : place(next, c)) ?? [])
  if (!made.length) return s
  return keep ? remember(next, made, s.points) : next
}
/** Add what a drawing file holds, exactly as it is there: a Bézier curve becomes a spline through its two ends. */
export function addPieces(s: SketchDoc, list: Piece[], { rules: keep = true }: DrawOptions = {}): SketchDoc {
  if (Object.keys(s.curves).length + list.length > LIMIT.curves) return s
  const next = indexed(copy(s)), made = list.flatMap(c => {
    if (c.kind === 'ellipse') return placeEllipse(next, c.c, c.tip, c.other, c.ends) ?? []
    if (c.kind !== 'bezier') return place(next, c) ?? []
    const { points, start, end, pull } = bezierPath(c.p), chord = sub(points[1], points[0])
    return placeSpline(next, { points, ends: [{ turn: turnBetween(chord, start!), pull: pull![0] }, { turn: turnBetween(chord, end!), pull: pull![1] }] }) ?? []
  })
  if (!made.length) return s
  return keep ? remember(next, made, s.points) : next
}
/** Curves with the chains in them gathered. A chain that ends where it began is one closed curve. */
function loops(list: Curve[]): (Curve | Run)[] {
  const out: (Curve | Run)[] = []
  for (let i = 0; i < list.length;) {
    let k = i + 1
    while (k < list.length && ownerOf(list[k].id) === ownerOf(list[i].id) && list[k].id !== list[i].id) k++
    const part = list.slice(i, k)
    out.push(...part.length > 1 && list[i].id !== ownerOf(list[i].id) ? runs(part, distance(startOf(part[0]), endOf(part.at(-1)!)) < 1e-6) : part)
    i = k
  }
  return out
}
export const addLine = (s: SketchDoc, a: Pt, b: Pt, o?: DrawOptions) => add(s, [line(a, b)], o)
/** Arc from a to b through a point in between. */
export const addArc = (s: SketchDoc, a: Pt, through: Pt, b: Pt, o?: DrawOptions) => add(s, [arcThrough(a, through, b)], o)
export const addCircle = (s: SketchDoc, center: Pt, r: number, o?: DrawOptions) => add(s, [circle(center, r)], o)
/** Smooth through the points in this order. Ending where it began, it closes. */
export function addSpline(s: SketchDoc, points: Pt[], { rules: keep = true, closed = false }: DrawOptions & { closed?: boolean } = {}): SketchDoc {
  const next = copy(s), id = placeSpline(next, { points, closed })
  return !id ? s : keep ? remember(next, [id], s.points) : next
}
/** tip: the end of one half axis. other: the length of the other one, at right angles to it. */
export function addEllipse(s: SketchDoc, center: Pt, tip: Pt, other: number, { rules: keep = true, ends }: DrawOptions & {ends?:[Pt,Pt]} = {}): SketchDoc {
  // As wide as it is long it is a circle, with all that comes with one.
  if (!ends && Math.abs(distance(center, tip) - other) < TRUE) return addCircle(s, center, other, { rules: keep })
  const next = copy(s), id = placeEllipse(next, center, tip, other, ends)
  return !id ? s : keep ? remember(next, [id], s.points) : next
}
/** Put words into the sketch. at: the point they hang on, which can be a corner, the middle of a line or a center. */
export function addText(s: SketchDoc, at: Pt, words: Text, { rules: keep = true }: DrawOptions = {}): SketchDoc {
  if (!finite(...at) || !validText(words)) return s
  const next = copy(s), id = enter(next, { kind: 'text', at: pointFor(next, at), words })
  return !id ? s : keep ? remember(next, [id], s.points) : next
}
/** Other words, another font, size or direction. The text stays where it hangs. */
export function setText(s: SketchDoc, id: string, words: Text): SketchDoc {
  const c = s.curves[id]
  if (c?.kind !== 'text' || !validText(words) || JSON.stringify(words) === JSON.stringify(c.words)) return s
  return { ...s, curves: { ...s.curves, [id]: { ...c, words } } }
}
/** All texts turned where they stand, for a sketch that is turned as a whole. Everything else follows from the points. */
export function turnText(s: SketchDoc, degrees: number): SketchDoc {
  if (!degrees || !Object.values(s.curves).some(c => c.kind === 'text')) return s
  const turned = (words: Text): Text => { const turn = (words.turn + degrees) % 360; return { ...words, turn: turn > 180 ? turn - 360 : turn <= -180 ? turn + 360 : turn } }
  return { ...s, curves: Object.fromEntries(Object.entries(s.curves).map(([k, c]) => [k, c.kind === 'text' ? { ...c, words: turned(c.words) } : c])) }
}
/** Where the ellipse passes a point beside its axis: the length of the other half axis. */
export function otherAxis(center: Pt, tip: Pt, p: Pt): number {
  const u = sub(tip, center), n = Math.hypot(...u), w = sub(p, center), x = dot(w, u) / (n * n), y = Math.abs(cross(u, w)) / n
  return Math.abs(x) < 1 - 1e-9 ? y / Math.sqrt(1 - x * x) : y
}
/**
 * Drawing tap by tap, so the editor only passes on snapped points.
 *   line       every tap adds a line from the last one
 *   bend       every tap adds an arc that flows on from the last curve
 *   arc        start, end, then a point it passes through
 *   circle     center, then any point on it
 *   rectangle  two opposite corners
 * Lines, bends and arcs form one chain, and the tool may change along the way:
 * { ...pen, tool: 'bend' }. Tapping the first point closes the shape. Tapping the
 * last one again, as a double tap does, ends the chain. After undo the pen goes on
 * from the corner before, without any extra work.
 */
export interface Pen {
  tool: 'line' | 'bend' | 'arc' | 'circle' | 'rectangle'
  /** Points placed for the next curve. */
  at: Pt[]
  /** Sketch points the chain has come through. */
  trail: string[]
}
export const pen = (tool: Pen['tool']): Pen => ({ tool, at: [], trail: [] })
/** The part of the trail that still exists. */
function walked(s: SketchDoc, { trail }: Pen): string[] {
  if (!s.points[trail[0]]) return []
  let n = 1
  while (n < trail.length && Object.values(s.curves).some(c => { const e = endsOf(c); return trail[n] !== trail[n - 1] && e.includes(trail[n - 1]) && e.includes(trail[n]) })) n++
  return trail.slice(0, n)
}
/** Every corner of the chain so far. Give it to snap() as chain: the next one then lines up with the others and closes on the first. */
export const chainOf = (s: SketchDoc, now: Pen): Pt[] => [...walked(s, now).map(k => s.points[k]), ...now.at]
/** Points placed for the next curve, starting where the chain has got to. */
export function penAt(s: SketchDoc, now: Pen): Pt[] {
  const last = walked(s, now).at(-1), all = last ? [s.points[last], ...now.at] : now.at
  // Only an arc waits for a third point. After a change of tool the end that was placed for it no longer counts.
  return now.tool === 'arc' ? all : all.slice(0, 1)
}
/** Which way the newest curve that ends at p is going there. Give it to snap() as heading. */
export function headingAt(s: SketchDoc, p: Pt): Pt | undefined {
  for (const c of [...curves(s)].reverse()) {
    // Of a spline only its first and its last arc end at one of its ends.
    const own = endsOf(s.curves[textOf(c.id)]).some(k => distance(s.points[k], p) <= SAME)
    if (own && c.kind !== 'circle' && distance(endOf(c), p) <= SAME) return tangentAt(c, 1)
    if (own && c.kind !== 'circle' && distance(startOf(c), p) <= SAME) { const [x, y] = tangentAt(c, 0); return [-x, -y] }
  }
}
/** What a tap at p would add. Draw it while the finger moves. */
export function preview(s: SketchDoc, now: Pen, p: Pt): Curve[] {
  const [a, b] = penAt(s, now)
  if (!a || !finite(...p) || distance(b ?? a, p) <= SAME) return []
  if (now.tool === 'circle') return [circle(a, distance(a, p))]
  if (now.tool === 'rectangle') return rectangle(a, p)
  if (b) return [arcThrough(a, p, b)]
  const way = now.tool === 'bend' ? headingAt(s, a) : undefined, c = way ? arcFrom(a, way, p) : line(a, p)
  // Straight back over the curve it comes from is no bend.
  return way && c.kind === 'line' && dot(way, sub(p, a)) < 0 ? [] : [c]
}
export function tap(s: SketchDoc, now: Pen, p: Pt, o?: DrawOptions): { sketch: SketchDoc; pen: Pen; closed: boolean } {
  const at = penAt(s, now), last = at.at(-1), done = pen(now.tool)
  if (!finite(...p)) return { sketch: s, pen: now, closed: false }
  if (!last) return { sketch: s, pen: { ...done, at: [[p[0], p[1]]] }, closed: false }
  if (distance(last, p) <= SAME) return { sketch: s, pen: done, closed: false }
  const trail = walked(s, now)
  if (now.tool === 'arc' && at.length === 1) return { sketch: s, pen: { tool: 'arc', at: [...now.at, [p[0], p[1]]], trail }, closed: false }
  const sketch = add(s, preview(s, now, p), o)
  if (now.tool === 'circle' || now.tool === 'rectangle') return { sketch, pen: done, closed: sketch !== s }
  const from = trail[0] ?? placeAt(sketch, at[0]), to = placeAt(sketch, now.tool === 'arc' ? last : p)
  if (!from || !to) return { sketch, pen: now, closed: false }
  if (from === to) return { sketch, pen: done, closed: sketch !== s }
  return { sketch, pen: { tool: now.tool, at: [], trail: [...trail.length ? trail : [from], to] }, closed: false }
}

// ---------------------------------------------------------------- changing

/** mm. How far the solver would have to move something, Infinity when it finds no way. */
function strain(s: Sketch): number {
  try {
    const { ok, sketch: to } = rules.solve(s)
    return !ok ? Infinity : Math.max(0, ...Object.keys(to.points).map(k => distance(to.points[k], s.points[k])),
      ...Object.entries(to.curves).map(([k, c]) => 'r' in c ? Math.abs(c.r - (s.curves[k] as { r: number }).r) : 0))
  } catch { return Infinity }
}
/** Whether a rule is true as things stand: the solver, asked about just this one, leaves everything in place. */
function holds(s: SketchDoc, c: Constraint): boolean {
  if (rules.isDimension(c)) return Math.abs(rules.measure(s, c) - c.value) <= TRUE
  const names = subjects(c), some = Object.fromEntries(names.filter(k => s.curves[k]).map(k => [k, s.curves[k]]))
  const points = Object.fromEntries([...names.filter(k => s.points[k]), ...Object.values(some).flatMap(pointsOf)].map(k => [k, s.points[k]]))
  return strain({ points, curves: some, constraints: [c] }) <= TRUE
}
/** Numbers that only report what other dimensions decide. */
const reread = (s: SketchDoc): SketchDoc =>
  s.constraints.some(c => c.reference) ? { ...s, constraints: s.constraints.map(c => c.reference && rules.isDimension(c) ? { ...c, value: rules.measure(s, c) } : c) } : s
/**
 * Tidy up after an edit by hand: rules about things that are gone go too, and so
 * do rules the edit made untrue. The hand wins, or the sketch would spring back.
 */
function settle(s: SketchDoc, touched: Iterable<string> = []): SketchDoc {
  const near = new Set(touched)
  let list = s.constraints.filter(c => subjects(c).every(k => s.points[k] || s.curves[k]))
  list = list.filter(c => c.reference || !subjects(c).some(k => near.has(k)) || holds(s, c))
  const real = new Set(Object.values(s.curves).flatMap(pointsOf))
  for (let before = -1; before !== list.length;) {
    before = list.length
    // The sharp corner behind a round one is no longer drawn, but dimensions may still reach to it.
    const corner = (p: string) => list.some(c => c.type !== 'on' && subjects(c).includes(p))
      && new Set(list.flatMap(c => c.type === 'on' && c.point === p ? [c.curve] : [])).size > 1
    list = list.filter(c => subjects(c).every(k => s.curves[k] || real.has(k) || corner(k)))
  }
  const used = new Set([...real, ...list.flatMap(subjects)])
  return reread({ ...s, constraints: list, points: Object.fromEntries(Object.entries(s.points).filter(([k]) => used.has(k))) })
}
/** A rounded corner: an arc that runs smoothly into a line at both ends, with the lines meeting beyond it. */
interface Bend {
  center: string
  corner: Pt
  /** From the corner towards the center. */
  inward: Pt
  /** The sides open by twice an angle with this sine. A round of radius r starts r · cot from the corner, its center lies r / sin from it. */
  sin: number; cot: number
  sides: { line: string; near: string; way: Pt; length: number }[]
}
const rounds = new WeakMap<SketchDoc, Map<string, Bend>>()
function bends(s: SketchDoc): Map<string, Bend> {
  const known = rounds.get(s), found = known ?? new Map<string, Bend>(), beside = new Map<string, Set<string>>()
  if (known) return known
  rounds.set(s, found)
  for (const r of s.constraints) if (r.type === 'tangent') for (const [k, o] of [[r.a, r.b], [r.b, r.a]])
    if (s.curves[k].kind === 'arc' && s.curves[o].kind === 'line') beside.set(k, (beside.get(k) ?? new Set()).add(o))
  for (const [id, lines] of beside) {
    const c = s.curves[id] as Extract<SketchCurve, { kind: 'arc' }>, sides = [c.a, c.b].flatMap(near => {
      const own = [...lines].filter(k => endsOf(s.curves[k]).includes(near))
      if (own.length !== 1) return []
      const w = sub(s.points[endsOf(s.curves[own[0]]).find(e => e !== near)!], s.points[near]), length = Math.hypot(...w)
      return { line: own[0], near, way: [w[0] / length, w[1] / length] as Pt, length }
    }), [a, b] = sides
    if (!b || a.line === b.line) continue
    const k = cross(a.way, b.way), back = cross(sub(s.points[b.near], s.points[a.near]), b.way) / k
    if (Math.abs(k) < 1e-6 || back >= 0) continue
    const mid: Pt = [a.way[0] + b.way[0], a.way[1] + b.way[1]], n = Math.hypot(...mid), sin = Math.sqrt(1 - n * n / 4)
    found.set(id, { center: c.c, corner: plus(s.points[a.near], a.way, back), inward: [mid[0] / n, mid[1] / n], sin, cot: n / 2 / sin, sides })
  }
  return found
}
/** A curve and all that have to stay the same size. */
function tied(s: SketchDoc, id: string): string[] {
  const group = new Set([id])
  for (const k of group) for (const r of s.constraints) if (r.type === 'equal') { if (r.a === k) group.add(r.b); if (r.b === k) group.add(r.a) }
  return [...group]
}
const sizes = (s: SketchDoc, ids: string[]) => s.constraints.some(c => (c.type === 'radius' || c.type === 'diameter') && !c.reference && ids.includes(c.curve))

/** What an edit would spoil, in words for the user. */
function spoiled(s: SketchDoc, to: Sketch): string | undefined {
  const sweep = (k: Sketch, c: { c: string; a: string; b: string }) => (angleOf(sub(k.points[c.b], k.points[c.c])) - angleOf(sub(k.points[c.a], k.points[c.c])) + 720) % 360
  const size = (k: Sketch, c: SketchCurve) => c.kind === 'circle' ? c.r : c.kind === 'ellipse' ? Math.min(c.r, distance(k.points[c.a], k.points[c.c]))
    : c.kind === 'spline' ? Math.min(...c.via.map((p, i) => i || c.closed ? distance(k.points[p], k.points[c.via.at(i - 1)!]) : Infinity))
    : c.kind === 'text' ? c.words.size
    : Math.min(distance(k.points[c.a], k.points[c.b]), c.kind === 'arc' ? distance(k.points[c.a], k.points[c.c]) : Infinity)
  for (const [id, c] of Object.entries(to.curves)) {
    const old = s.curves[id], now = size(to, c)
    if (now < THIN && !(old && size(s, old) <= now)) return 'That would leave nothing of one of the lines.'
    if (c.kind === 'arc' && old?.kind === 'arc' && old.a === c.a && Math.abs(sweep(to, c) - sweep(s, old)) > 180) return 'That would turn an arc inside out.'
  }
  // A mirrored solution can satisfy the equations and still show another angle than the one that was typed.
  if (to.constraints.some(c => rules.isDimension(c) && !c.reference && Math.abs(rules.measure(to, c) - c.value) > .001)) return 'That would turn the shape over.'
  for (const r of s.constraints) if (r.type === 'tangent') {
    const a = s.curves[r.a], b = s.curves[r.b], [c, d] = [to.curves[r.a], to.curves[r.b]]
    if (isSmooth(a) || isSmooth(b)) continue
    // Where one curve runs smoothly into the next it must not fold back afterwards.
    for (const p of endsOf(a)) if (endsOf(b).includes(p) && dot(leaving(s, a, p), leaving(s, b, p)) * dot(leaving(to, c, p), leaving(to, d, p)) < 0) return 'The rounded corners leave no room for that.'
  }
}
const travel = (s: Sketch, to: Sketch) => Math.max(0, ...Object.keys(to.points).map(k => distance(to.points[k], s.points[k])))
/**
 * Where there is no real answer, or a shape has no width left, the solver may escape to something
 * enormous. Nothing may fly off further than this. reach: how far the edit itself goes.
 */
function tether(s: SketchDoc, reach: number): number {
  const [x0, y0, x1, y1] = boundsOf(curves(s))
  return 2 * reach + 2 * Math.hypot(x1 - x0, y1 - y0)
}
/** Arcs that no rule talks about. The solver sees them as plain lines, and they keep their bulge between the ends. */
function freeArcs(s: SketchDoc, about: string[]): string[] {
  const named = new Set([...about, ...s.constraints.flatMap(subjects)]), centers = new Map<string, number>()
  for (const c of Object.values(s.curves)) for (const p of pointsOf(c)) centers.set(p, (centers.get(p) ?? 0) + 1)
  return Object.entries(s.curves).flatMap(([k, c]) => c.kind === 'arc' && !named.has(k) && !named.has(c.c) && centers.get(c.c) === 1 ? [k] : [])
}
/**
 * Let the solver make an edit. Rounded corners keep their size if that is possible, since
 * nobody expects them to grow with the box. about: what the edit names. reach: how far it
 * goes, reached: whether it got there.
 */
function steady(s: SketchDoc, act: (s: SketchDoc) => rules.Result, { from = s, about = [], loose = [], reach = Infinity, reached = () => true }: { from?: SketchDoc; about?: string[]; loose?: string[]; reach?: number; reached?: (r: Sketch) => boolean } = {}): Change {
  const arcOf = (k: string) => s.curves[k] as Extract<SketchCurve, { kind: 'arc' }>, free = freeArcs(s, about)
  const keep = [...bends(s).keys()].filter(k => !loose.includes(k)).map((curve): Constraint => ({ type: 'radius', curve, value: distance(s.points[arcOf(curve).c], s.points[arcOf(curve).a]), id: '~' + curve }))
  const plain = { ...from, curves: { ...from.curves, ...Object.fromEntries(free.map(k => [k, { kind: 'line' as const, a: arcOf(k).a, b: arcOf(k).b }])) } }
  let best: Change | undefined
  for (const extra of keep.length ? [keep, []] : [[]]) {
    const r = act({ ...plain, constraints: [...s.constraints, ...extra] })
    const sketch = { ...r.sketch, points: { ...r.sketch.points }, curves: { ...r.sketch.curves }, constraints: r.sketch.constraints.filter(c => c.id[0] !== '~') } as SketchDoc
    for (const k of free) {
      // Turned and stretched along with the line between the ends: the center stays above its middle, at the same share of its length.
      const c = arcOf(k), [a, b, o] = [c.a, c.b, c.c].map(p => s.points[p]), [d, e] = [c.a, c.b].map(p => sketch.points[p]), v = sub(b, a), w = sub(e, d)
      const up = cross(v, sub(o, a)) / dot(v, v)
      sketch.curves[k] = c
      if (distance(a, d) > 0 || distance(b, e) > 0) sketch.points[c.c] = [d[0] + w[0] / 2 - w[1] * up, d[1] + w[1] / 2 + w[0] * up]
    }
    const why = r.ok ? spoiled(s, sketch) ?? (travel(s, sketch) > tether(s, reach) ? 'That does not fit this shape.' : undefined) : r.message ?? '', ok = why === undefined
    if (ok && reached(sketch)) return { ...r, sketch: reread(sketch) }
    if (!best?.ok) best = ok ? { ...r, sketch: reread(sketch) } : { ok, sketch: s, message: why, conflicts: r.ok ? [] : r.conflicts.filter(k => k[0] !== '~') }
  }
  return best!
}
/**
 * Make a move, or as much of it as there is room for. go solves for part of the way, 0 to 1,
 * from the sketch it is given. A big jump could turn a corner inside out where small steps
 * go round it, so the steps shrink when one fails and grow again after.
 */
function farthest(s: SketchDoc, reach: number, go: (at: SketchDoc, part: number) => Change): SketchDoc {
  let best = s, part = 0
  for (let step = 1, tries = 0; part < 1 && step > .015 && tries < 16; tries++) {
    const next = Math.min(1, part + step), r = go(best, next)
    if (r.ok && travel(s, r.sketch) <= tether(s, reach)) { best = r.sketch; part = next; step *= 2 } else step /= 2
  }
  // Nothing moved, nothing happened.
  return travel(s, best) > 1e-9 || Object.entries(best.curves).some(([k, c]) => JSON.stringify(c) !== JSON.stringify(s.curves[k])) ? best : s
}
/** Put points somewhere else, or change radii, and let everything tied to them follow. */
function shove(s: SketchDoc, to: Record<string, Pt>, { radii = {}, curves = {}, loose }: { radii?: Record<string, number>; curves?: Record<string, SketchCurve>; loose?: string[] } = {}): SketchDoc {
  const reach = Math.max(0, ...Object.keys(to).map(k => distance(to[k], s.points[k])), ...Object.keys(radii).map(k => Math.abs(radii[k] - (s.curves[k] as { r: number }).r)))
  return farthest(s, reach, (at, part) => {
    const goal = Object.fromEntries(Object.entries(to).map(([k, p]) => [k, part === 1 ? p : plus(s.points[k], sub(p, s.points[k]), part)]))
    const round = Object.fromEntries(Object.entries(radii).map(([k, r]) => { const c = s.curves[k] as Extract<SketchCurve, { kind: 'circle' }>; return [k, { ...c, r: c.r + (r - c.r) * part }] }))
    // A rounded corner travels with the side that moves. Starting there, the solver has almost nothing left to do.
    const guess: Record<string, Pt> = {}
    for (const { center, sides } of bends(at).values()) {
      const [a, b] = sides.map(e => e.near), [lead, other] = to[a] && !to[b] ? [a, b] : [b, a]
      if (to[lead] && !to[other] && !to[center]) for (const k of [other, center]) guess[k] = plus(at.points[k], sub(goal[lead], at.points[lead]))
    }
    return steady(at, held => rules.solve({ ...held, points: { ...held.points, ...guess, ...goal }, curves: { ...held.curves, ...curves, ...round } }, { hold: Object.keys(to) }),
      { loose, about: [...Object.keys(to), ...Object.keys(curves)], reached: r => Object.keys(goal).every(k => distance(r.points[k], goal[k]) <= TRUE) })
  })
}
/** Swap one curve for what is left of it. The first piece keeps the id, and with it the rules that still hold. */
function replace(s: SketchDoc, k: string, pieces: Curve[]): SketchDoc {
  const next = copy(s), old = s.curves[k], made: string[] = []
  delete next.curves[k]
  for (const c of pieces) {
    const known = { ...next.points }, id = place(next, c, made.length ? undefined : k)
    if (!id) continue
    made.push(id)
    // A cut end stays on whatever cut it.
    for (const p of endsOf(next.curves[id])) if (!known[p])
      for (const o of rules.toCurves(next)) if (!isSmooth(next.curves[textOf(o.id)]) && !made.includes(o.id!) && nearest(o, next.points[p]).d <= SAME) rule(next, { type: 'on', point: p, curve: o.id! })
  }
  const [first, second] = made
  if (second) {
    // Two pieces of one line stay in line, two pieces of one circle stay the same size.
    for (const c of s.constraints) if ((c.type === 'horizontal' || c.type === 'vertical') && c.line === k) rule(next, { type: c.type, line: second })
    rule(next, { type: old.kind === 'line' ? 'collinear' : 'equal', a: first, b: second })
  }
  return settle(inOrder(next, s), [...made, ...Object.keys(next.points).filter(p => !s.points[p])])
}
/** Curves in the order they were drawn, new ones last. The end drawn first is the one a dimension leaves alone. */
const inOrder = (s: SketchDoc, before: SketchDoc): SketchDoc =>
  ({ ...s, curves: Object.fromEntries([...new Set([...Object.keys(before.curves), ...Object.keys(s.curves)])].filter(k => s.curves[k]).map(k => [k, s.curves[k]])) })

/** Take away the stretch under p, up to where other curves meet it. */
export function trimAt(s: SketchDoc, p: Pt, reach: number): SketchDoc {
  const id = curveAt(s, p, reach)
  if (id && s.curves[id].kind === 'text') return s
  if (id && isSmooth(s.curves[id])) return trimSmooth(s, id, p).sketch
  const e = trim(curves(s), p, reach)
  return e ? replace(s, curves(s)[e.index].id!, e.curves.slice(e.index, e.index + 1 + e.curves.length - curves(s).length)) : s
}
/** What trimAt would take, to show before the finger lifts. Of a spline that can be many arcs. */
export const trimPiece = (s: SketchDoc, p: Pt, reach: number): Curve | undefined => trimPieces(s, p, reach)[0]
export function trimPieces(s: SketchDoc, p: Pt, reach: number): Curve[] {
  const id = curveAt(s, p, reach)
  if (id && s.curves[id].kind === 'text') return []
  if (id && isSmooth(s.curves[id])) return trimSmooth(s, id, p).piece
  const e = trim(curves(s), p, reach)
  return e ? [e.piece] : []
}
/** The same for a spline or an ellipse. What is left of a spline keeps its shape to the last digit. */
function trimSmooth(s: SketchDoc, id: string, p: Pt): { sketch: SketchDoc; piece: Curve[] } {
  const own = curves(s).filter(c => ownerOf(c.id) === id) as Exclude<Curve, { kind: 'circle' }>[], others = curves(s).filter(c => ownerOf(c.id) !== id)
  const c = s.curves[id], round = !endsOf(c).length, n = own.length
  // Places along the chain are numbers: which arc, and how far along it.
  const cuts = [...new Set(own.flatMap((o, i) => marks([...others, o], others.length).map(t => Math.round((i + t) * 1e9) / 1e9)))]
    .filter(k => round || k > 1e-6 && k < n - 1e-6).sort((a, b) => a - b).filter((k, i, all) => !i || k - all[i - 1] > 1e-6)
  const at = own.map((o, i) => ({ i, ...nearest(o, p) })).reduce((a, b) => b.d < a.d ? b : a), pos = at.i + at.t
  const stretch = (from: number, to: number): Curve[] => {
    const out: Curve[] = []
    for (let i = Math.floor(from); i < to; i++) {
      const [u, v] = [Math.max(0, from - i), Math.min(1, to - i)]
      if (v - u > 1e-9) out.push(cut(own[i % n], u, v))
    }
    return out
  }
  if (cuts.length < (round ? 2 : 1)) return { sketch: erase(s, [id]), piece: own }
  const before = [...cuts].reverse().find(k => k <= pos) ?? (round ? cuts.at(-1)! - n : 0), after = cuts.find(k => k > pos) ?? (round ? cuts[0] + n : n)
  const keep = round ? [[after, before + n]] : [[0, before], [after, n]].filter(([a, b]) => b - a > 1e-6)
  const next = copy(s), made: string[] = []
  delete next.curves[id]
  for (const [from, to] of keep) {
    const arcs = stretch(from, to), as = made.length ? undefined : id, first = !round && from === 0, last = !round && to === n
    if (c.kind === 'ellipse') {
      const [o, tip, ...ends] = pointsOf(c).map(k => s.points[k]), at = (p: Pt) => exactly(o, tip, c.r, p, others)
      const k = placeEllipse(next, o, tip, c.r, [first ? ends[0] : at(startOf(arcs[0])), last ? ends[1] : at(endOf(arcs.at(-1)!))], as)
      if (k) made.push(k)
    } else {
      const k = placeSpline(next, partOf(s, id, arcs, first, last, others), as)
      if (k) made.push(k)
    }
  }
  if (c.kind === 'ellipse' && made.length > 1) rule(next, { type: 'equal', a: made[0], b: made[1] })
  // A cut end stays on whatever cut it.
  for (const k of made) for (const p of endsOf(next.curves[k])) if (!s.points[p])
    for (const o of others) if (s.curves[o.id!] && nearest(o, next.points[p]).d <= SAME) rule(next, { type: 'on', point: p, curve: o.id! })
  const piece = stretch(before < 0 ? before + n : before, before < 0 ? after + n : after)
  return { sketch: settle(inOrder(next, s), [...made, ...Object.keys(next.points).filter(k => !s.points[k])]), piece }
}
/** Where an ellipse really crosses the curve that its arcs cross at p. */
function exactly(c: Pt, tip: Pt, other: number, p: Pt, others: Curve[]): Pt {
  const cutter = others.find(o => nearest(o, p).d <= SAME), deg = aroundEllipse(c, tip, other, p), at = (d: number) => onEllipse(c, tip, other, d).p
  return at(cutter && cutter.id === ownerOf(cutter.id) && crossing(deg, .01, at, cutter) || deg)
}
/** A stretch of a spline as a spline of its own: the points in between, and at a cut the direction and the speed it had there. */
function partOf(s: SketchDoc, id: string, arcs: Curve[], first: boolean, last: boolean, others: Curve[]) {
  const c = s.curves[id] as Extract<SketchCurve, { kind: 'spline' }>, path = rules.pathOf(s, id), list = splineCubics(path)
  const where = (at: Pt, way: Pt) => {
    const { i, t } = placeOn(list, at, way), cutter = others.find(o => o.id === ownerOf(o.id) && nearest(o, at).d <= SAME)
    const exact = cutter && crossing(t, .001, u => cubicAt(list[i], u), cutter)
    // Two splines meet where their arcs do. Anything else crosses the true curve in one exact place.
    return exact !== undefined && exact > 0 && exact < 1 ? { i, t: exact, p: cubicAt(list[i], exact) } : { i, t, p: at }
  }
  const { points: p, long, start, end, pull } = cutPath(path, first ? undefined : where(startOf(arcs[0]), tangentAt(arcs[0], 0)), last ? undefined : where(endOf(arcs.at(-1)!), tangentAt(arcs.at(-1)!, 1)))
  // An end that was not cut stays as it is, unless the next point is another one now.
  const [from, to] = c.ends ?? [], short = p.length === 2
  const ends = [!first || start && short ? { turn: turnBetween(sub(p[1], p[0]), start!), pull: pull![0] } : from ?? null, !last || end && short ? { turn: turnBetween(sub(p.at(-1)!, p.at(-2)!), end!), pull: pull![1] } : to ?? null]
  return { points: p, ends: ends as [SplineEnd | null, SplineEnd | null], gaps: long!.map((l, i) => share(l, p[i], p[i + 1])) }
}
/** Carry the end nearest to p on to the next curve. */
export function extendAt(s: SketchDoc, p: Pt, reach: number): SketchDoc {
  const e = extendable(s, p, reach)
  return e ? replace(s, curves(s)[e.index].id!, [e.curves[e.index]]) : s
}
export const extendPiece = (s: SketchDoc, p: Pt, reach: number) => extendable(s, p, reach)?.piece
function extendable(s: SketchDoc, p: Pt, reach: number) {
  const id = curveAt(s, p, reach)
  return id && !isSmooth(s.curves[id]) ? extend(curves(s), p, reach) : undefined
}
/** An end of a spline: which way and how fast it goes there, seen from the straight way to the next point. span: how far that is for the curve. */
const aim = (chord: Pt, speed: Pt, span: number): SplineEnd => ({ turn: turnBetween(chord, speed), pull: Math.hypot(...speed) * span / Math.hypot(...chord) })
/** Put one more point on a spline, where it is nearest to p. The shape stays exactly as it is until that point is moved. */
export function addPoint(s: SketchDoc, id: string, p: Pt): { sketch: SketchDoc; point?: string } {
  const c = s.curves[id]
  if (c?.kind !== 'spline') return { sketch: s }
  const path = rules.pathOf(s, id), list = splineCubics(path), { i, t } = placeOn(list, p), at = cubicAt(list[i], t), points = path.points, n = points.length
  if (points.some(q => distance(q, at) < THIN)) return { sketch: s }
  const next = copy(s), point = pointFor(next, at), { gaps: _, ends: __, ...rest } = c, e = points[(i + 1) % n]
  const gaps = c.gaps?.slice() ?? list.map(() => 1), h = gaps[i] * Math.sqrt(distance(points[i], e)), ends = c.ends?.slice() ?? [null, null]
  gaps.splice(i, 1, share(h * t, points[i], at), share(h * (1 - t), at, e))
  const speed = (t: number): Pt => { const [x, y] = speedAt(list[i], t); return [x / h, y / h] }
  if (path.start && i === 0) ends[0] = aim(sub(at, points[0]), speed(0), h * t)
  if (path.end && i === n - 2) ends[1] = aim(sub(e, at), speed(1), h * (1 - t))
  next.curves[id] = { ...rest, via: [...c.via.slice(0, i + 1), point, ...c.via.slice(i + 1)], ...spaced(gaps), ...ends.some(Boolean) ? { ends: ends as [SplineEnd | null, SplineEnd | null] } : {} }
  return { sketch: next, point }
}
/** Take a point out of the splines that run through it. undefined when it holds something else, or too little would be left. */
export function dropPoint(s: SketchDoc, point: string): SketchDoc | undefined {
  const on = Object.entries(s.curves).filter(([, c]) => pointsOf(c).includes(point))
  if (!on.length || on.some(([, c]) => c.kind !== 'spline' || c.via.length <= (c.closed ? 3 : 2) || c.via.indexOf(point) !== c.via.lastIndexOf(point))) return
  const next = copy(s)
  for (const [k, c] of on) if (c.kind === 'spline') {
    const i = c.via.indexOf(point), n = c.via.length, { gaps: old, ...rest } = c, p = c.via.map(q => s.points[q])
    const ends = c.ends && [i ? c.ends[0] : null, i < n - 1 ? c.ends[1] : null] as [SplineEnd | null, SplineEnd | null]
    // Its two stretches become one.
    const long = (old ?? p.slice(c.closed ? 0 : 1).map(() => 1)).map((g, j) => g * Math.sqrt(distance(p[j], p[(j + 1) % n]))), before = (i + n - 1) % n
    const gaps = c.closed || i && i < n - 1
      ? long.flatMap((l, j) => j === i ? [] : [j === before ? share(l + long[i], p[before], p[(i + 1) % n]) : share(l, p[j], p[(j + 1) % n])])
      : long.slice(i ? 0 : 1, i ? -1 : undefined).map((l, j) => share(l, p[j + (i ? 0 : 1)], p[j + (i ? 1 : 2)]))
    next.curves[k] = { ...rest, via: c.via.filter(q => q !== point), ...ends ? { ends } : {}, ...old ? spaced(gaps) : {} }
  }
  return settle(next)
}

export function erase(s: SketchDoc, ids: string[]): SketchDoc {
  if (!ids.some(k => s.curves[k])) return s
  return settle({ ...s, curves: Object.fromEntries(Object.entries(s.curves).filter(([k]) => !ids.includes(k))) })
}
/** Copies of curves somewhere else. at: where a point goes, flip: whether that turns the drawing over. Copies have no rules. */
export function repeat(s: SketchDoc, ids: string[], places: { at: (p: Pt) => Pt; flip: boolean }[]): SketchDoc {
  const from = ids.filter(k => s.curves[k])
  if (!from.length || Object.keys(s.curves).length + from.length * places.length > LIMIT.curves) return s
  const next = copy(s)
  let made = 0
  for (const { at, flip } of places) for (const id of from) {
    const c = s.curves[id], put = (k: string) => pointFor(next, at(s.points[k]))
    let copied: SketchCurve
    if (c.kind === 'line') copied = { ...c, a: put(c.a), b: put(c.b) }
    else if (c.kind === 'circle') copied = { ...c, c: put(c.c) }
    // Turned over, what ran counterclockwise runs the other way.
    else if (c.kind === 'arc') copied = { ...c, c: put(c.c), a: put(flip ? c.b : c.a), b: put(flip ? c.a : c.b) }
    else if (c.kind === 'ellipse') copied = { ...c, c: put(c.c), a: put(c.a), ...c.from && c.to ? { from: put(flip ? c.to : c.from), to: put(flip ? c.from : c.to) } : {} }
    else if (c.kind === 'text') {
      // Up is still up for the letters. Which way that is now, and whether they read from behind, says how they turned.
      const o = s.points[c.at], a = (c.words.turn + 90) * Math.PI / 180, up = sub(at(plus(o, [Math.cos(a), Math.sin(a)])), at(o)), turn = angleOf(up) - 90, { flip: was, ...words } = c.words
      copied = { ...c, at: put(c.at), words: { ...words, turn: turn > 180 ? turn - 360 : turn, ...!was === flip ? { flip: true } : {} } }
    }
    else copied = { ...c, via: c.via.map(put), ...c.ends && flip ? { ends: c.ends.map(e => e && { ...e, turn: -e.turn }) as typeof c.ends } : {} }
    if (Object.values(next.curves).some(o => same(o, copied))) continue
    next.curves[name(next, c.kind[0])] = copied
    made++
  }
  return made ? next : s
}
/** Places worth catching on splines and ellipses: their points, and the four tips of an ellipse. */
export function places(s: SketchDoc): { p: Pt; kind: 'endpoint' | 'center' | 'quadrant'; id: string }[] {
  return Object.entries(s.curves).flatMap(([id, c]) => {
    if (c.kind === 'spline') return c.via.map(k => ({ p: s.points[k], kind: 'endpoint' as const, id }))
    if (c.kind === 'text') return [{ p: s.points[c.at], kind: 'center' as const, id }]
    if (c.kind !== 'ellipse') return []
    const o = s.points[c.c], tip = s.points[c.a]
    return [{ p: o, kind: 'center' as const, id }, ...endsOf(c).map(k => ({ p: s.points[k], kind: 'endpoint' as const, id })),
      ...c.from ? [] : [0, 90, 180, 270].map(deg => ({ p: onEllipse(o, tip, c.r, deg).p, kind: 'quadrant' as const, id }))]
  })
}
/** Move whole curves by a distance. What is joined to them or tied by a rule follows. */
export function move(s: SketchDoc, ids: string[], by: Pt): SketchDoc {
  const own = new Set(ids.flatMap(k => s.curves[k] ? pointsOf(s.curves[k]) : []))
  if (!own.size || !finite(...by)) return s
  return shove(s, Object.fromEntries([...own].map(k => [k, plus(s.points[k], by)])))
}
/** Drag one point. It goes as far as the rules let it. */
export function dragPoint(s: SketchDoc, point: string, to: Pt): SketchDoc {
  const from = s.points[point]
  if (!from || !finite(...to)) return s
  return farthest(s, distance(from, to), (at, part) => {
    const goal = plus(from, sub(to, from), part)
    return steady(at, held => ({ ok: true, sketch: rules.drag(held, point, goal), conflicts: [] }), { about: [point], reached: r => distance(r.points[point], goal) <= TRUE })
  })
}
/** After a drag: what the point was dropped on, it stays on. That may be another end, the middle of a line or a curve. */
export function land(s: SketchDoc, point: string): SketchDoc {
  const p = s.points[point], used = new Set(Object.values(s.curves).flatMap(pointsOf))
  if (!p || !used.has(point)) return s
  const own = new Set(Object.values(s.curves).filter(c => pointsOf(c).includes(point)).flatMap(pointsOf)), other = [...used].find(k => !own.has(k) && distance(s.points[k], p) <= SAME)
  const found: NewConstraint[] = other ? [{ type: 'coincident', a: other, b: point }] : curves(s).filter(c => s.curves[c.id!] && !isSmooth(s.curves[c.id!]) && !pointsOf(s.curves[c.id!]).includes(point) && nearest(c, p).d <= SAME)
    .map(c => c.kind === 'line' && distance(pointAt(c, .5), p) <= SAME ? { type: 'midpoint', point, line: c.id! } : { type: 'on', point, curve: c.id! })
  return found.filter(c => !known(s, c)).reduce((t, c) => constrain(t, c).sketch, s)
}
/** Whether the sketch has this rule already. */
const known = (s: SketchDoc, c: NewConstraint) => s.constraints.some(k => k.type === c.type && subjects(k).sort().join() === subjects(c).sort().join())
/**
 * Drag a curve by its middle, so that it passes through to. A line moves, a circle and a
 * rounded corner change size, a free arc bends. from is where the finger was the last time. It
 * matters only for a loose line, which can also slide along itself.
 */
export function dragCurve(s: SketchDoc, id: string, from: Pt, to: Pt): SketchDoc {
  const c = s.curves[id], b = bends(s).get(id)
  if (!c || !finite(...from, ...to)) return s
  if (c.kind === 'circle') return setRadius(s, id, Math.max(THIN, distance(s.points[c.c], to)))
  if (c.kind === 'ellipse') {
    // It stretches along the axis that was grabbed, until it passes under the finger.
    const [o, tip] = [s.points[c.c], s.points[c.a]], u = sub(tip, o), n = Math.hypot(...u), w = sub(from, o)
    if (Math.abs(dot(w, u)) / (n * n) < Math.abs(cross(u, w)) / n / c.r) return shove(s, {}, { radii: { [id]: Math.max(THIN, otherAxis(o, tip, to)) } })
    const side: Pt = [-u[1] / n * c.r, u[0] / n * c.r]
    return shove(s, { [c.c]: o, [c.a]: plus(o, u, Math.max(THIN, otherAxis(o, plus(o, side), to)) / n) })
  }
  // The round passes under the finger: from the corner it is r / sin - r away.
  if (b) return setRadius(s, id, Math.max(THIN, dot(sub(to, b.corner), b.inward) / (1 / b.sin - 1)))
  if (c.kind === 'arc' && !s.constraints.some(r => r.type === 'tangent' && (r.a === id || r.b === id))) {
    const [a, z] = [s.points[c.a], s.points[c.b]], next = arcThrough(a, to, z)
    if (next.kind === 'arc' && finite(...next.c, next.r))
      // Bent over to the other side it runs the other way round.
      return shove(s, { [c.a]: a, [c.b]: z, [c.c]: next.c }, { curves: next.sweep < 0 ? { [id]: { ...c, a: c.b, b: c.a } } : {} })
  }
  if (c.kind === 'spline' || c.kind === 'text') return move(s, [id], sub(to, from))
  // The end of a slot is pulled along until it touches the finger.
  if (c.kind !== 'line') return move(s, [id], sub(to, nearest(curves(s).find(o => o.id === id)!, to).p))
  const u = tangentAt(line(s.points[c.a], s.points[c.b]), 0), off = cross(u, sub(to, s.points[c.a]))
  // A side that is joined at both ends only moves sideways. Sliding it along itself would drag the whole shape with it.
  const joined = endsOf(c).every(p => Object.entries(s.curves).some(([k, o]) => k !== id && pointsOf(o).includes(p)) || s.constraints.some(r => r.type === 'coincident' && (r.a === p || r.b === p)))
  const along = joined ? 0 : dot(u, sub(to, from))
  return move(s, [id], [u[0] * along - u[1] * off, u[1] * along + u[0] * off])
}

/** The two curves that meet at a point, turned so that the first runs into it and the second out of it. */
function cornerAt(s: SketchDoc, point: string): [Curve, Curve] | undefined {
  if (Object.values(s.curves).some(c => c.kind === 'spline' && c.via.includes(point))) return
  const [a, b, more] = curves(s).filter(c => s.curves[c.id!] && endsOf(s.curves[c.id!]).includes(point)), p = s.points[point]
  if (!a || !b || more) return
  return [distance(endOf(a), p) <= TRUE ? a : reverse(a), distance(startOf(b), p) <= TRUE ? b : reverse(b)]
}
/** Largest radius for the corner at a point, 0 when there is nothing to round. */
export function cornerLimit(s: SketchDoc, point: string): number {
  const c = cornerAt(s, point)
  return c ? roundLimit(c, [0]) : 0
}
/**
 * Round the corner at a point. A radius that does not fit becomes the largest
 * that does. Dimensions that reached to the sharp corner still do, so a box that
 * is 30 mm wide stays 30 mm wide.
 */
export function roundCorner(s: SketchDoc, point: string, r: number): SketchDoc {
  const pair = cornerAt(s, point)
  if (!pair || !(r > 0)) return s
  const got = roundLoop(pair, r, [0]), at = got.findIndex(c => c.kind === 'arc' && !pair.some(q => q.kind === 'arc' && distance(q.c, c.c) <= SAME))
  if (at < 0) return s
  const next = copy(s), ids = pair.map(c => c.id!), sides = [at ? got[0] : undefined, got[at + 1]]
  for (const k of ids) delete next.curves[k]
  sides.forEach((c, i) => { if (c) place(next, dot(tangentAt(curves(s).find(o => o.id === ids[i])!, .5), tangentAt(pair[i], .5)) < 0 ? reverse(c) : c, ids[i]) })
  const arc = place(next, got[at])
  if (!arc) return s
  const left = ids.filter(k => next.curves[k])
  if (left.length === 2) {
    // A side that was measured from end to end is now measured to where the corner was.
    next.constraints = next.constraints.map(c => {
      if (c.type !== 'length' || !ids.includes(c.line)) return c
      const { line: side, ...rest } = c, [a, b] = endsOf(s.curves[side])
      return { ...rest, type: 'distance', a, b } as Constraint
    })
    for (const k of ids) rule(next, { type: 'on', point, curve: k })
  }
  for (const k of left) rule(next, { type: 'tangent', a: k, b: arc })
  return settle(inOrder(next, s), [...ids, arc, point])
}

/** The largest radius a rounded corner can take without moving its sides. Infinity for other curves. */
export function radiusLimit(s: SketchDoc, id: string): number {
  const room = new Map<string, { length: number; share: number }>()
  for (const b of tied(s, id).flatMap(k => bends(s).get(k) ?? [])) for (const side of b.sides) {
    const at = room.get(side.line) ?? { length: side.length, share: 0 }
    room.set(side.line, { length: at.length + distance(s.points[side.near], b.corner), share: at.share + b.cot })
  }
  // Leave a sliver of the side, so that it can still be picked and the corner can be made smaller again.
  return Math.min(Infinity, ...[...room.values()].map(v => (v.length - 2 * THIN) / v.share))
}
/** Change the size of a circle or an arc. The sides of a rounded corner stay where they are. */
export function setRadius(s: SketchDoc, id: string, r: number): SketchDoc {
  const c = s.curves[id]
  if (!c || c.kind === 'line' || c.kind === 'spline' || c.kind === 'text' || !(r >= LEAST) || !finite(r)) return s
  const loose = tied(s, id), size = Math.min(r, radiusLimit(s, id)), to: Record<string, Pt> = {}, radii: Record<string, number> = {}
  for (const k of loose) {
    const b = bends(s).get(k), o = s.curves[k]
    if (b) { to[b.center] = plus(b.corner, b.inward, size / b.sin); for (const e of b.sides) to[e.near] = plus(b.corner, e.way, size * b.cot) }
    else if ('r' in o) radii[k] = size
    else if (o.kind === 'arc' && k === id) {
      const m = s.points[o.c], n = size / distance(m, s.points[o.a])
      for (const p of [o.a, o.b]) to[p] = plus(m, sub(s.points[p], m), n)
    }
  }
  return shove(s, to, { radii, loose })
}
/** Draw the outline of an area again, d mm further out, or further in when d is negative. */
export function offsetArea(s: SketchDoc, area: string, d: number, o?: DrawOptions): SketchDoc {
  const r = areas(s).find(a => a.id === area)
  return r ? add(s, offsetRegion(r, d).flatMap(q => [q.outer, ...q.holes].flatMap(whole)), o) : s
}

// ---------------------------------------------------------------- rules and sizes

/** When something cannot be, sketch is the one that was passed in and message says why, in words for the user. */
export interface Change { ok: boolean; sketch: SketchDoc; message?: string; conflicts: string[] }
const refuse = (sketch: SketchDoc, message: string): Change => ({ ok: false, sketch, message, conflicts: [] })
/** Give rounded corners their new radius before the solver looks at it, because it would push the sides out instead. */
function ready(s: SketchDoc, c: NewConstraint, value: number): { from: SketchDoc; loose: string[] } | string {
  let id = '', r = 0
  if (c.type === 'radius' || c.type === 'diameter') { id = c.curve; r = c.type === 'radius' ? value : value / 2 }
  else if (c.type === 'equal' && s.curves[c.a]?.kind !== 'line' && s.curves[c.b]?.kind !== 'line') {
    // The second one takes the size of the first, unless a number already decides the second.
    const [first, second] = sizes(s, tied(s, c.b)) && !sizes(s, tied(s, c.a)) ? [c.b, c.a] : [c.a, c.b]
    id = second; r = rules.measure(s, { type: 'radius', curve: first, value: 0 })
  }
  if (!s.curves[id] || !(r > 0)) return { from: s, loose: [] }
  const loose = [...tied(s, id), ...c.type === 'equal' ? tied(s, id === c.a ? c.b : c.a) : []], most = radiusLimit(s, id)
  if (r > most) return `The largest radius that fits here is ${Math.floor(most * 100 + 1e-6) / 100} mm.`
  if (!tied(s, id).some(k => bends(s).has(k))) return { from: s, loose }
  // The old number would hold the corner at its old size.
  const free = { ...s, constraints: s.constraints.filter(k => k.type !== 'radius' && k.type !== 'diameter' || !loose.includes(k.curve)) }
  return { from: { ...setRadius(free, id, r), constraints: s.constraints }, loose }
}
/** Add a rule or a dimension. */
export function constrain(s: SketchDoc, c: NewConstraint): Change {
  if (!subjects(c).every(k => s.points[k] || s.curves[k])) return refuse(s, 'What that belongs to is no longer in the sketch.')
  if (!fits(s, c)) return refuse(s, 'That does not work with what is selected.')
  const begin = ready(s, c, 'value' in c ? c.value : 0), id = 'k' + s.next
  if (typeof begin === 'string') return refuse(s, begin)
  const add = (c: NewConstraint) => steady(s, held => {
    const got = rules.add({ ...held, next: s.next + 1 } as SketchDoc, { ...c, id })
    // What only a corner held in place decides is not decided.
    return got.ok && got.sketch.constraints.find(k => k.id === id)?.reference && held.constraints.length > s.constraints.length ? { ...got, ok: false } : got
  }, { ...begin, about: subjects(c), reach: 'value' in c ? Math.abs(c.value - rules.measure(s, c)) : 0 })
  const r = add(c)
  // With conflicts it cannot be. Without, a corner folded over: put the number in as it reads now, and walk from there.
  if (r.ok || r.conflicts.length || !('value' in c)) return r
  const now = add({ ...c, value: rules.measure(s, c) }), walked = now.ok && !now.sketch.constraints.at(-1)?.reference ? setDimension(now.sketch, id, c.value) : r
  return walked.ok ? walked : r
}
/** Type a new number into a dimension. */
export function setDimension(s: SketchDoc, id: string, value: number): Change {
  const c = s.constraints.find(k => k.id === id), begin = c && !c.reference ? ready(s, c, value) : { from: s, loose: [] }
  if (typeof begin === 'string') return refuse(s, begin)
  const r = steady(s, held => rules.edit(held, id, value), { ...begin, reach: c && rules.isDimension(c) ? Math.abs(value - c.value) : 0 })
  if (r.ok || r.conflicts.length || !c || !rules.isDimension(c) || c.reference || !(value > 0) || !finite(value)) return r
  const from = c.value, near = farthest(s, Math.abs(value - from), (at, part) => steady(at, held => rules.edit(held, id, from + (value - from) * part)))
  return Math.abs(rules.measure(near, c) - value) <= TRUE ? { ok: true, sketch: near, conflicts: [] } : r
}
export const unconstrain = (s: SketchDoc, id: string): SketchDoc =>
  s.constraints.some(c => c.id === id) ? settle(rules.remove(s, id) as SketchDoc) : s

/** A number to show in the drawing. */
export interface Label {
  /** The dimension it belongs to. Missing when it is only measured. */
  id?: string
  type: Dimension['type']
  value: number
  /** Other dimensions decide it, so show it in brackets. */
  reference: boolean
  /** Where it belongs, and which way to move it clear of the lines. */
  at: Pt; out: Pt
}
/** The ellipse whose length a dimension says: the distance from its center to its tip. */
export const lengthwise = (s: Sketch, c: NewConstraint): string | undefined =>
  c.type !== 'distance' ? undefined : Object.keys(s.curves).find(k => { const e = s.curves[k]; return e.kind === 'ellipse' && (c.a === e.c && c.b === e.a || c.a === e.a && c.b === e.c) })
function label(s: SketchDoc, c: Dimension & { id?: string; reference?: boolean }): Label {
  const base = { ...c.id ? { id: c.id } : {}, type: c.type, value: c.value, reference: !!c.reference }
  if ('curve' in c) {
    const oval = s.curves[c.curve]
    if (oval.kind === 'ellipse') {
      // At the tip that has no point of its own.
      const u = sub(s.points[oval.a], s.points[oval.c]), n = Math.hypot(...u), out: Pt = [-u[1] / n, u[0] / n]
      return { ...base, type: 'length', value: 2 * oval.r, at: plus(s.points[oval.c], out, oval.r), out }
    }
    const o = curves(s).find(k => k.id === c.curve)!, at = pointAt(o, o.kind === 'circle' ? .125 : .5), w = sub(at, (o as { c: Pt }).c), n = Math.hypot(...w)
    return { ...base, at, out: [w[0] / n, w[1] / n] }
  }
  const across = lengthwise(s, c), long = across && s.curves[across]
  if (long && long.kind === 'ellipse') {
    // From tip to tip, like the width across.
    const [o, tip] = [s.points[long.c], s.points[long.a]], u = sub(tip, o), n = Math.hypot(...u)
    return { ...base, type: 'length', value: 2 * c.value, at: tip, out: [u[0] / n, u[1] / n] }
  }
  const [x0, y0, x1, y1] = boundsOf(curves(s)), middle: Pt = [(x0 + x1) / 2, (y0 + y1) / 2]
  const between = (a: Pt, b: Pt, way?: Pt) => {
    const at: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], w = way ?? sub(b, a), n = Math.hypot(...w) || 1
    let out: Pt = [-w[1] / n, w[0] / n]
    // Away from the drawing. On a lone line, above it or to its right.
    const side = dot(sub(at, middle), out)
    if (Math.abs(side) > SAME ? side < 0 : out[1] < -SAME || Math.abs(out[1]) <= SAME && out[0] < 0) out = [-out[0], -out[1]]
    return { ...base, at, out }
  }
  const p = (k: string) => s.points[k], lineOf = (k: string) => curves(s).find(o => o.id === k) as Line
  if (c.type === 'length') return between(lineOf(c.line).a, lineOf(c.line).b)
  if (c.type === 'distance') return between(p(c.a), p(c.b))
  if (c.type === 'distanceX') return between(p(c.a), p(c.b), [1, 0])
  if (c.type === 'distanceY') return between(p(c.a), p(c.b), [0, 1])
  if (c.type === 'gap') {
    const l = lineOf(c.line), u = tangentAt(l, 0)
    return between(p(c.point), plus(l.a, u, dot(sub(p(c.point), l.a), u)))
  }
  const a = lineOf(c.a), b = lineOf(c.b), u = tangentAt(a, 0), v = tangentAt(b, 0), k = cross(u, v)
  const at = Math.abs(k) < SAME ? pointAt(a, .5) : plus(a.a, u, cross(sub(b.a, a.a), v) / k)
  const to = (l: Line) => { const w = sub(pointAt(l, .5), at), n = Math.hypot(...w) || 1; return [w[0] / n, w[1] / n] }
  const [i, j] = [to(a), to(b)], w: Pt = [i[0] + j[0], i[1] + j[1]], n = Math.hypot(...w)
  return { ...base, at, out: n > SAME ? [w[0] / n, w[1] / n] : [-u[1], u[0]] }
}
/** All dimensions of the sketch, ready to draw. */
export const labels = (s: SketchDoc): Label[] => s.constraints.filter(rules.isDimension).map(c => label(s, c as Dimension & { id: string }))

const sizeRule = (s: SketchDoc, id: string): Dimension | undefined => {
  const c = s.curves[id]
  const d = !c || c.kind === 'spline' || c.kind === 'text' ? undefined : c.kind === 'line' ? { type: 'length', line: id, value: 0 } : { type: 'r' in c ? 'diameter' : 'radius', curve: id, value: 0 }
  return d && { ...d, value: rules.measure(s, d as Dimension) } as Dimension
}
/** The number that belongs to a selected curve: the length of a line, the diameter of a circle, the radius of an arc. */
export function sizeOf(s: SketchDoc, id: string): Label | undefined {
  const d = sizeRule(s, id)
  return d && label(s, s.constraints.find(c => c.type === d.type && subjects(c)[0] === id) as Dimension ?? d)
}
/** Type that number. Adds the dimension, or changes the one that is there. */
export function setSize(s: SketchDoc, id: string, value: number): Change {
  const d = sizeRule(s, id), there = d && s.constraints.find(c => c.type === d.type && subjects(c)[0] === id)
  if (!d) return refuse(s, 'Select a line, an arc or a circle first.')
  return there ? setDimension(s, there.id, value) : constrain(s, { ...d, value })
}

/** Both widths of an ellipse, from tip to tip: along its point, and across. */
export function axesOf(s: SketchDoc, id: string): { long: number; other: number } | undefined {
  const c = s.curves[id]
  return c?.kind === 'ellipse' ? { long: 2 * distance(s.points[c.c], s.points[c.a]), other: 2 * c.r } : undefined
}
/** Type the width along the point of an ellipse. The one across is its size: setSize. */
export function setLong(s: SketchDoc, id: string, value: number): Change {
  const c = s.curves[id]
  if (c?.kind !== 'ellipse') return refuse(s, 'Select an ellipse first.')
  const there = s.constraints.find(k => k.type === 'distance' && [k.a, k.b].includes(c.c) && [k.a, k.b].includes(c.a))
  return there ? setDimension(s, there.id, value / 2) : constrain(s, { type: 'distance', a: c.c, b: c.a, value: value / 2 })
}

/**
 * Rules and dimensions that suit the selected points and curves, for the buttons
 * next to a selection. describe() from constraints.ts names them, constrain() applies them.
 * Dimensions come with the value measured now.
 */
export function offers(s: SketchDoc, picked: string[]): NewConstraint[] {
  const points = picked.filter(k => s.points[k]), lines = picked.filter(k => s.curves[k]?.kind === 'line'), round = picked.filter(k => s.curves[k] && s.curves[k].kind !== 'line')
  const smooth = picked.filter(k => s.curves[k] && isSmooth(s.curves[k]))
  if (smooth.length) {
    // A spline can run smoothly out of the curve it begins or ends at.
    const [a, b] = picked, r: NewConstraint = { type: 'tangent', a, b }
    return picked.length === 2 && fits(s, r) && !known(s, r) ? [r] : []
  }
  const [p, q] = points, [l, m] = lines, [c, d] = round
  const flat = l && m && Math.abs(cross(tangentAt(curves(s).find(o => o.id === l)!, 0), tangentAt(curves(s).find(o => o.id === m)!, 0))) < 1e-6
  const list = ({
    '100': [{ type: 'fixed', point: p }],
    '200': [{ type: 'level', a: p, b: q }, { type: 'upright', a: p, b: q }, { type: 'coincident', a: p, b: q }, { type: 'distance', a: p, b: q }, { type: 'distanceX', a: p, b: q }, { type: 'distanceY', a: p, b: q }],
    '010': [{ type: 'horizontal', line: l }, { type: 'vertical', line: l }, { type: 'length', line: l }],
    '020': [{ type: 'parallel', a: l, b: m }, { type: 'perpendicular', a: l, b: m }, { type: 'equal', a: l, b: m }, { type: 'collinear', a: l, b: m }, flat ? { type: 'gap', point: endsOf(s.curves[l])[0], line: m } : { type: 'angle', a: l, b: m }],
    '001': [{ type: c && s.curves[c].kind === 'arc' ? 'radius' : 'diameter', curve: c }],
    '002': [{ type: 'equal', a: c, b: d }, { type: 'concentric', a: c, b: d }, { type: 'tangent', a: c, b: d }],
    '011': [{ type: 'tangent', a: l, b: c }],
    '110': [{ type: 'on', point: p, curve: l }, { type: 'midpoint', point: p, line: l }, { type: 'gap', point: p, line: l }],
    '101': [{ type: 'on', point: p, curve: c }],
    '210': [{ type: 'symmetric', a: p, b: q, line: l }]
  } as Record<string, Record<string, string>[]>)[`${points.length}${lines.length}${round.length}`] ?? []
  // A point says nothing about its own curve, and the two ends of a line cannot be one.
  const on = (k: string, c: string) => s.curves[c] && pointsOf(s.curves[c]).includes(k), one = p && q && Object.keys(s.curves).some(k => on(p, k) && on(q, k))
  return (list as unknown as NewConstraint[]).filter(r => !known(s, r) && !(p && !q && (on(p, l) || on(p, c))) && !(one && r.type === 'coincident'))
    .map(r => DIMENSIONS.has(r.type) ? { ...r, value: rules.measure(s, r as Dimension) } as NewConstraint : r)
}

// ---------------------------------------------------------------- reading a saved sketch

/** What each field of a rule has to name: a point, a line, a round curve, or any curve. */
const FIELDS: Record<Constraint['type'], Record<string, 'point' | 'line' | 'round' | 'curve'>> = {
  fixed: { point: 'point' }, coincident: { a: 'point', b: 'point' }, level: { a: 'point', b: 'point' }, upright: { a: 'point', b: 'point' },
  horizontal: { line: 'line' }, vertical: { line: 'line' }, parallel: { a: 'line', b: 'line' }, perpendicular: { a: 'line', b: 'line' }, collinear: { a: 'line', b: 'line' },
  equal: { a: 'curve', b: 'curve' }, tangent: { a: 'curve', b: 'curve' }, concentric: { a: 'round', b: 'round' },
  midpoint: { point: 'point', line: 'line' }, on: { point: 'point', curve: 'curve' }, symmetric: { a: 'point', b: 'point', line: 'line' },
  length: { line: 'line' }, distance: { a: 'point', b: 'point' }, distanceX: { a: 'point', b: 'point' }, distanceY: { a: 'point', b: 'point' },
  gap: { point: 'point', line: 'line' }, radius: { curve: 'round' }, diameter: { curve: 'round' }, angle: { a: 'line', b: 'line' }
}
/** Whether a rule names the right things, each once, and has a number if it needs one. */
function fits(s: SketchDoc, c: unknown): c is NewConstraint {
  if (!c || typeof c !== 'object') return false
  const r = c as Record<string, unknown>, fields = typeof r.type === 'string' && Object.hasOwn(FIELDS, r.type) ? FIELDS[r.type as Constraint['type']] : undefined
  if (!fields || DIMENSIONS.has(r.type as string) && typeof r.value !== 'number') return false
  const curve = (k: string) => !Object.hasOwn(s.curves, k) || s.curves[k].kind === 'text' ? '' : s.curves[k].kind === 'line' ? 'line' : 'round'
  // Splines and ellipses take part in few rules: a size across, and a smooth join where a spline ends.
  const smooth = Object.entries(r).flatMap(([k, id]) => k in fields && typeof id === 'string' && Object.hasOwn(s.curves, id) && isSmooth(s.curves[id]) ? [s.curves[id]] : [])
  if (smooth.length) {
    const oval = smooth.every(c => c.kind === 'ellipse'), [c, d] = [r.a, r.b].map(k => s.curves[k as string])
    const size = oval && (r.type === 'radius' || r.type === 'diameter' || r.type === 'on' || r.type === 'equal' && smooth.length === 2)
    if (!size && !(r.type === 'tangent' && c && d && c !== d && endsOf(c).some(p => endsOf(d).includes(p)))) return false
  }
  return new Set(Object.keys(fields).map(k => r[k])).size === Object.keys(fields).length && Object.entries(fields).every(([k, what]) => {
    const id = r[k]
    return typeof id === 'string' && (what === 'point' ? Object.hasOwn(s.points, id) : what === 'curve' ? curve(id) !== '' : curve(id) === what)
  })
}
const DIMENSIONS = new Set<string>(['length', 'distance', 'distanceX', 'distanceY', 'gap', 'radius', 'diameter', 'angle'])
/**
 * Check a sketch from a file and return a clean copy. Throws a sentence for the
 * user when the drawing itself is damaged. Rules that do not match the drawing
 * are left out instead, because the drawing is worth more: notes says so.
 */
export function readSketch(value: unknown, notes: string[] = []): SketchDoc {
  const bad = (why: string): never => { throw new Error(`This sketch cannot be opened: ${why}.`) }
  const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
  // Names become object keys, so nothing that already means something on an object.
  const word = (k: unknown): k is string => typeof k === 'string' && /^[A-Za-z][\w.-]{0,63}$/.test(k) && !(k in Object.prototype)
  if (!record(value) || !record(value.points) || !record(value.curves) || !Array.isArray(value.constraints)) return bad('parts of it are missing')
  if (value.version !== 1) return bad('it was made with a newer version of the app')
  if (Object.keys(value.points).length > LIMIT.points || Object.keys(value.curves).length > LIMIT.curves || value.constraints.length > LIMIT.constraints) return bad('it is too large')
  const s = newSketch(), taken = new Set<string>()
  const has = (o: object, k: unknown): k is string => typeof k === 'string' && Object.hasOwn(o, k)
  for (const [k, p] of Object.entries(value.points)) {
    if (!word(k) || !Array.isArray(p) || p.length !== 2 || !p.every(n => typeof n === 'number') || !finite(...p)) return bad('a point is damaged')
    s.points[k] = [p[0], p[1]]
    taken.add(k)
  }
  for (const [k, c] of Object.entries(value.curves)) {
    if (!word(k) || k.includes('_') || taken.has(k) || !record(c)) return bad('a curve is damaged')
    taken.add(k)
    const { kind, a, b, c: o, r } = c
    if (kind === 'line' && has(s.points, a) && has(s.points, b) && distance(s.points[a], s.points[b]) > 0) s.curves[k] = { kind, a, b }
    else if (kind === 'circle' && has(s.points, o) && typeof r === 'number' && finite(r) && r > 0) s.curves[k] = { kind, c: o, r }
    else if (kind === 'arc' && has(s.points, o) && has(s.points, a) && has(s.points, b) && distance(s.points[a], s.points[b]) > 0) {
      const size = distance(s.points[o], s.points[a])
      if (size <= 0 || Math.abs(size - distance(s.points[o], s.points[b])) > .1 + size * 1e-3) return bad('an arc is damaged')
      s.curves[k] = { kind, c: o, a, b }
    } else if (kind === 'ellipse' && has(s.points, o) && has(s.points, a) && distance(s.points[a], s.points[o]) > 0 && typeof r === 'number' && finite(r) && r > 0) {
      const { from, to } = c, part = from !== undefined || to !== undefined
      if (part && !(has(s.points, from) && has(s.points, to) && from !== to)) return bad('an ellipse is damaged')
      s.curves[k] = { kind, c: o, a, r, ...part ? { from: from as string, to: to as string } : {} }
    }
    else if (kind === 'text' && has(s.points, c.at) && validText(c.words)) {
      const { text, font, fontName, size, turn, align, level, gap, flip, letters: { capital, path, box } } = c.words
      s.curves[k] = { kind, at: c.at, words: { text, font, fontName, size, turn, align, level, gap, ...flip ? { flip } : {}, letters: { capital, path, box: [...box] } } }
    }
    else if (kind === 'spline') {
      const { via, closed, ends, gaps } = c, list = Array.isArray(via) && via.every(p => has(s.points, p)) ? via as string[] : []
      if (list.length < (closed ? 3 : 2) || list.length > 1000 || !once(list, !!closed) || closed !== undefined && closed !== true) return bad('a spline is damaged')
      const part = (n: unknown): n is number => typeof n === 'number' && n > 1e-6 && n < 1e6
      const end = (e: unknown): SplineEnd | null => {
        if (e === null) return null
        const { turn, pull } = record(e) ? e : {}
        if (typeof turn !== 'number' || !(Math.abs(turn) <= 720) || pull !== undefined && !part(pull)) return bad('a spline is damaged')
        return { turn, ...pull === undefined ? {} : { pull } }
      }
      if (gaps !== undefined && !(Array.isArray(gaps) && gaps.length === list.length - (closed ? 0 : 1) && gaps.every(part))) return bad('a spline is damaged')
      if (ends !== undefined && (closed || !Array.isArray(ends) || ends.length !== 2)) return bad('a spline is damaged')
      s.curves[k] = { kind, via: list, ...closed ? { closed: true as const } : {}, ...ends ? { ends: [end(ends[0]), end(ends[1])] as [SplineEnd | null, SplineEnd | null] } : {}, ...gaps ? { gaps: gaps as number[] } : {} }
    } else return bad(word(kind) && !['line', 'arc', 'circle', 'ellipse', 'spline', 'text'].includes(kind) ? 'it was made with a newer version of the app' : 'a curve is damaged')
  }
  let lost = 0
  for (const c of value.constraints as unknown[]) {
    if (!fits(s, c) || !word(c.id) || taken.has(c.id) || 'value' in c && !(finite(c.value) && c.value >= 0)) { lost++; continue }
    taken.add(c.id)
    // Only the fields that belong here, in the order they came.
    s.constraints.push(Object.fromEntries(Object.entries(c).filter(([k, v]) => k === 'type' || k === 'id' || k in FIELDS[c.type] || k === 'value' && DIMENSIONS.has(c.type) || k === 'reference' && v === true)) as unknown as Constraint)
  }
  // Numbers continue above every name in use, whatever the file says.
  const highest = Math.max(0, ...[...taken].map(k => Number(/^[a-z](\d{1,9})(?!\d)/.exec(k)?.[1] ?? 0)))
  s.next = Math.max(Number.isSafeInteger(value.next) && value.next as number > 0 && value.next as number < 1e12 ? value.next as number : 1, highest + 1)
  // A sketch in order comes back exactly as it was. Rounded numbers are pulled straight, as long as nothing visibly moves.
  const off = strain(s), kept = off <= .1 ? s.constraints : s.constraints.filter(c => c.reference || holds(s, c))
  lost += s.constraints.length - kept.length
  if (lost) notes.push(lost === 1 ? 'One rule did not match the drawing and was left out.' : `${lost} rules did not match the drawing and were left out.`)
  return settle({ ...off > 1e-4 && off <= .1 ? rules.solve(s).sketch as SketchDoc : s, constraints: kept })
}
