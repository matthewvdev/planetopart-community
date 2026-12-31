/**
 * One feature with several outlines: the letters of a word, the parts of a logo, a cut that leaves something standing.
 *
 * Feature.points and curveLoop are its first outline, as they always were. Feature.outlines holds the others: islands
 * beside the first one, and holes in any of them. They share the middle, the turn and the size of the feature: w and d go
 * around all of them, and points are shares of w and d. So a word moves, turns, resizes and mirrors as one, and it is one
 * entry in the list, in the undo history, in the project file and in STEP.
 *
 *   joinProfile(regions, splines)   the areas of a sketch as the fields of one feature
 *   outlinesOf(f)                   all outlines, the first one included
 *   mapOutlines(f, point, curve)    the same feature turned over
 *   validOutlines(f)                whether outlines from a file can be trusted
 *
 * All outlines run counterclockwise. The limits that hold for one outline hold for all of them together.
 */
import { validLoop, type Feature } from './model.ts'
import type { Region } from './regions.ts'
import { reverse, toPoints } from './sketchTools.ts'
import type { Curve, Pt } from './sketchTools.ts'
import { validCurve } from './pathTypes.ts'
import { inChain, mapSplines, ownerOf, type Splines } from './smooth.ts'
import { inRing, meet } from './outlines.ts'

export interface ProfileOutline {
  kind: 'island' | 'hole'
  /** Corners as shares of w and d, like Feature.points. */
  points: [number, number][]
  /** Its lines and arcs in mm from the middle of the feature, like Feature.curveLoop. Straight outlines have none. */
  curveLoop?: Curve[]
}
/** Corners that all outlines of a feature can have together, and also how many lines and arcs. */
export const PROFILE_LIMIT = 2048
/** Outlines a feature can have. */
export const OUTLINE_LIMIT = 500

type Profile = Pick<
  Feature,
  'shape' | 'x' | 'y' | 'w' | 'd' | 'rotation' | 'radius' | 'points' | 'curveLoop' | 'splines' | 'outlines'
>
export const outlinesOf = (f: Pick<Feature, 'points' | 'curveLoop' | 'outlines'>): ProfileOutline[] =>
  f.points || f.curveLoop
    ? [{ kind: 'island', points: f.points ?? [], curveLoop: f.curveLoop }, ...(f.outlines ?? [])]
    : []

/** Every outline as corners in mm from the middle of the feature, counterclockwise. */
export const outlineRings = (f: Feature): { kind: 'island' | 'hole'; ring: Pt[] }[] =>
  outlinesOf(f).map(({ kind, points }) => ({ kind, ring: points.map(([x, y]): Pt => [x * f.w, y * f.d]) }))

/** What a feature needs to be all of these areas. undefined when they have too many corners, or none. */
export function joinProfile(regions: Region[], splines: Splines = {}): Profile | undefined {
  const loops = regions.flatMap((r) => [
    { kind: 'island' as const, loop: r.outer },
    ...r.holes.map((h) => ({ kind: 'hole' as const, loop: h.map((c) => reverse(c)).reverse() })),
  ])
  const count = loops.reduce((n, { loop }) => n + loop.length, 0)
  if (!loops.length || loops.length > OUTLINE_LIMIT || count > PROFILE_LIMIT) return
  // As fine as a single outline, or with longer steps around the bends if they are many.
  let rings: Pt[][] = []
  for (const degrees of [5, 10, 15, 20]) {
    rings = loops.map(({ loop }) => toPoints(loop, 0.02, degrees))
    if (rings.reduce((n, r) => n + r.length, 0) <= PROFILE_LIMIT) break
  }
  if (rings.reduce((n, r) => n + r.length, 0) > PROFILE_LIMIT || rings.some((r) => r.length < 3)) return
  // The model keeps x, y, w and d to 0.001 mm. Shares of the rounded box keep every corner where it was drawn.
  const fit = (k: 0 | 1) => {
    let [lo, hi] = [Infinity, -Infinity]
    for (const r of rings) for (const p of r) [lo, hi] = [Math.min(lo, p[k]), Math.max(hi, p[k])]
    const middle = Math.round((lo + hi) * 500) / 1000
    return [middle, Math.ceil(2000 * Math.max(hi - middle, middle - lo) - 1e-6) / 1000]
  }
  const [x, w] = fit(0),
    [y, d] = fit(1)
  if (!w || !d) return
  const at = ([u, v]: Pt): Pt => [u - x, v - y],
    outlines = loops.map(({ kind, loop }, i): ProfileOutline => {
      const curveLoop = exact(loop, at)
      return {
        kind,
        points: rings[i].map(([u, v]) => [(u - x) / w, (v - y) / d]),
        ...(curveLoop ? { curveLoop } : {}),
      }
    }),
    used = new Set(loops.flatMap(({ loop }) => loop.flatMap((c) => (inChain(c.id) ? [ownerOf(c.id)] : [])))),
    own = Object.fromEntries(Object.entries(splines).filter(([k]) => used.has(k))),
    [first, ...more] = outlines
  const profile: Profile = {
    ...{ shape: 'polygon', x, y, w, d, rotation: 0, radius: 0 },
    points: first.points,
    curveLoop: first.curveLoop,
    splines: Object.keys(own).length ? mapSplines(own, at) : undefined,
    outlines: more.length ? more : undefined,
  }
  return validLoop(first.points) && validOutlines(profile) ? profile : undefined
}
/** Lines and arcs of an outline from the middle of the feature. undefined when all of them are straight. */
function exact(loop: Curve[], at: (p: Pt) => Pt): Curve[] | undefined {
  if (loop.every((c) => c.kind === 'line')) return
  return loop.flatMap((c): Curve[] => {
    // The arcs of a spline keep their names, so that STEP can make one curve of them again.
    const id = inChain(c.id) ? { id: c.id!.replaceAll(':', '.') } : {}
    if (c.kind === 'line') return [{ kind: 'line', a: at(c.a), b: at(c.b), ...id }]
    const { r } = c
    if (c.kind === 'arc') return [{ kind: 'arc', c: at(c.c), r, start: c.start, sweep: c.sweep, ...id }]
    // An outline begins and ends somewhere. A circle does so as two halves.
    return [0, 180].map((start) => ({ kind: 'arc', c: at(c.c), r, start, sweep: 180 }))
  })
}

/** The same outlines with straight sides only, for a feature that was stretched. */
export const facetOutlines = (outlines?: ProfileOutline[]): ProfileOutline[] | undefined =>
  outlines?.map(({ kind, points }) => ({ kind, points }))
/** The same outlines after point and curve moved them, as when a feature is mirrored. back: they run the other way then. */
export function mapOutlines(
  f: Pick<Feature, 'outlines'>,
  point: (p: [number, number]) => [number, number],
  curve: (c: Curve) => Curve,
  back = false,
): ProfileOutline[] | undefined {
  const order = <T>(list: T[]) => (back ? list.slice().reverse() : list)
  return f.outlines?.map((o) => ({
    kind: o.kind,
    points: order(o.points).map(point),
    ...(o.curveLoop ? { curveLoop: order(o.curveLoop).map(curve) } : {}),
  }))
}

// ---------------------------------------------------------------- files

/** Whether the outlines of a feature make sense together. Its first one is checked by itself where it always was. */
export function validOutlines(f: Pick<Feature, 'shape' | 'points' | 'curveLoop' | 'outlines'>): boolean {
  if (f.outlines === undefined) return true
  if (f.shape !== 'polygon' || !Array.isArray(f.outlines) || !f.outlines.length) return false
  if (f.outlines.length >= OUTLINE_LIMIT) return false
  const share = (p: unknown) =>
    Array.isArray(p) && p.length === 2 && p.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.501)
  let [corners, curves] = [f.points!.length, f.curveLoop?.length ?? 0]
  for (const o of f.outlines) {
    if (!o || !['island', 'hole'].includes(o.kind) || !Array.isArray(o.points)) return false
    if (o.curveLoop !== undefined && (!Array.isArray(o.curveLoop) || !o.curveLoop.length)) return false
    corners += o.points.length
    curves += o.curveLoop?.length ?? 0
    if (corners > PROFILE_LIMIT || curves > PROFILE_LIMIT) return false
    if (!o.points.every(share) || !validLoop(o.points)) return false
    if (o.curveLoop && !o.curveLoop.every((c) => validCurve(c) && c.kind !== 'circle')) return false
  }
  const all = outlinesOf(f as Feature)
  return all.every(({ kind, points }, i) => {
    // Nothing crosses, holes are in something, and islands are not.
    const around = all.filter((o, k) => k !== i && inRing(points[0], o.points)).length
    return around % 2 === (kind === 'hole' ? 1 : 0) && all.every((o, k) => k <= i || !meet(points, o.points))
  })
}
