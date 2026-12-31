import { draftCap } from './extrusion.ts'
import { facing, faceOf, follow, pullFrom, pulled, type FaceRef, type Face } from './faces.ts'
import {
  along,
  carry,
  frameOf,
  landing,
  opposite,
  planeFacing,
  toWorld,
  type Motion,
  type Vec3,
} from './planes.ts'
import { curves as sketchCurves, turnText } from './sketch.ts'
import { localTranslation, round, expand, type Drawing, type Plane, type Feature } from './model.ts'
import { angleOf, boundsOf, featureCurves, startOf, sub, type Curve, type Pt } from './sketchTools.ts'
import type { WireSketch } from './pathTypes.ts'
import { resultOf, reassign } from './timeline.ts'

// References travel with the part, including subshapes such as a shell's
// lining and the individual positions of a pattern.
export function remapFace(ref: FaceRef | undefined, ids: ReadonlyMap<string, string>) {
  if (!ref) return
  return { ...ref, of: ref.of.replace(/^[^~]+/, (key) => ids.get(key) || key) }
}

export function copies(features: Feature[], f: Feature, ids: ReadonlyMap<string, string>, distance: number) {
  return features.map((a) => {
    const [dx, dy, dz] = localTranslation(distance, 0, 0, f.plane, a.plane)
    const outside = a.support && !ids.has(a.support)
    const separate = outside && ids.has(a.body)
    return {
      ...a,
      id: ids.get(a.id)!,
      pathLink: undefined,
      after: ids.has(a.body) ? undefined : a.after,
      body: ids.get(a.body) ?? a.body,
      support: separate ? undefined : (ids.get(a.support || '') ?? a.support),
      on: separate ? undefined : remapFace(a.on, ids),
      x: round(a.x + dx),
      y: round(a.y + dy),
      z: a.symmetric ? a.z + dz : round(a.z + dz),
      name: a.id === f.id ? a.name + ' copy' : a.name,
    }
  })
}

export function faceIn(doc: Drawing, face?: FaceRef) {
  const resolved = faceOf(doc.features, face)
  return resolved &&
    doc.features.some(
      (f) =>
        f.id === resolved.of.split('~')[0] &&
        !f.hidden &&
        !doc.features.some((r) => r.id === f.body && r.hidden),
    )
    ? resolved
    : undefined
}

export function supportAt(
  doc: Drawing,
  item: { plane?: Plane; level: number; support?: string; on?: FaceRef },
) {
  const owner =
    item.support &&
    doc.features.find(
      (f) => f.id === item.support && !f.hidden && f.h > 0 && !f.revolve && (!f.mesh || !!item.on),
    )
  if (!owner) return {}
  const plane = item.plane || 'xy'
  if (item.on) {
    const face = facing(faceIn(doc, item.on), plane)
    if (!face || Math.abs(face.level - item.level) > 0.00051 || face.of.split('~')[0] !== owner.id) return {}
    return { support: owner, face }
  }
  return owner.op !== 'cut' &&
    (owner.plane || 'xy') === plane &&
    Math.abs(owner.z + owner.h - item.level) < 0.00051
    ? { support: owner }
    : {}
}

/**
 * How to bring a sketch along when its face leans another way than before: after a turn, a new draft angle or a
 * moved corner. It keeps its distance to the middle of the face, and up stays up.
 */
export function reseat(plane: Plane | undefined, was: Face, now: Face): Motion {
  const before = facing(was, plane)!,
    out = frameOf(now.plane).z.map((n) => n * now.side * before.side) as Vec3,
    after = facing(now, planeFacing(out)) ?? now,
    from = frameOf(plane),
    to = frameOf(after.plane)
  const [a, b] = [
    toWorld(plane, [...before.center, before.level]),
    toWorld(after.plane, [...after.center, after.level]),
  ]
  // The axes of one frame onto those of the other.
  const column = (i: 0 | 1 | 2) =>
    [0, 1, 2].map((k) => to.x[k] * from.x[i] + to.y[k] * from.y[i] + to.z[k] * from.z[i]) as Vec3
  const turn = { x: column(0), y: column(1), z: column(2) }
  const start = [0, 1, 2].map((k) => turn.x[k] * a[0] + turn.y[k] * a[1] + turn.z[k] * a[2])
  return { turn, by: [b[0] - start[0], b[1] - start[1], b[2] - start[2]] }
}
/** Rules that mean the directions of the sketch itself. */
const AXES = ['horizontal', 'vertical', 'level', 'upright', 'distanceX', 'distanceY']
/** Move a free sketch as one piece. undefined when that would tilt lines that have to stay level or upright. */
export function carryPath(s: WireSketch, motion: Motion): WireSketch | undefined {
  const { plane, turn } = landing(s.plane, motion)
  if (turn && s.sketch?.constraints.some((c) => AXES.includes(c.type))) return
  const spot = spots(s.plane, s.level, motion)
  const curve = (c: Curve): Curve =>
    c.kind === 'line'
      ? { ...c, a: spot(c.a), b: spot(c.b) }
      : c.kind === 'circle'
        ? { ...c, c: spot(c.c) }
        : { ...c, c: spot(c.c), start: turn ? angleOf(sub(spot(startOf(c)), spot(c.c))) : c.start }
  const sketch = s.sketch && {
    ...turnText(s.sketch, turn),
    points: Object.fromEntries(Object.entries(s.sketch.points).map(([k, p]) => [k, spot(p)])),
  }
  return {
    ...s,
    plane,
    level: landing(s.plane, motion).at([0, 0, s.level])[2],
    sketch,
    curves: sketch ? sketchCurves(sketch) : s.curves.map(curve),
  }
}
const spots = (plane: Plane | undefined, level: number, motion: Motion) => {
  const { at } = landing(plane, motion)
  return ([x, y]: Pt): Pt => {
    const [u, v] = at([x, y, level])
    return [u, v]
  }
}
/** Move a feature as one piece, with the areas of the sketch it was made from. */
export function carryFeature(f: Feature, motion: Motion): Feature {
  const spot = spots(f.plane, f.z, motion)
  return {
    ...carry(f, motion),
    ...(f.pathLink
      ? { pathLink: { ...f.pathLink, picks: f.pathLink.picks.map((p) => ({ ...p, at: spot(p.at) })) } }
      : {}),
  }
}

// Keep a sketch on the same physical face as the model changes. A missing
// support detaches its dependents in place instead of jumping to another wall.
export function attachedChanges(old: Drawing, change: Partial<Drawing>): Partial<Drawing> {
  if (!change.features && !change.combines) return change
  const commands = change.combines || old.combines || []
  let features = change.features || old.features
  if (change.combines && old.combines?.length && old.combines !== commands)
    features = reassign(features, old.combines, commands)
  const byId = new Map(features.map((f) => [f.id, f]))
  let altered = false
  const fixed = features.map((f): Feature => {
    if (!f.support) return f
    const owner = byId.get(f.support)
    if (!owner || (f.on && (f.on.of.split('~')[0] !== f.support || !faceOf(features, f.on)))) {
      altered = true
      return { ...f, support: undefined, on: undefined }
    }
    if (!f.on) return f
    const now = faceOf(features, f.on)!
    if (!facing(now, f.plane)) {
      altered = true
      const was = faceOf(old.features, f.on, f.plane)
      if (!was) return { ...f, support: undefined, on: undefined }
      const there = carryFeature(f, reseat(f.plane, was, now)),
        face = facing(now, there.plane)
      return face && (f.op === 'join' || f.op === 'cut') ? { ...there, z: pullFrom(face, pulled(f)).z } : there
    }
    // Turned together many times, the two would drift apart in the last digits. The face decides.
    const exact = along(now.plane, f.plane) > 0 ? now.plane : opposite(now.plane)
    const plane = exact !== (f.plane || 'xy') ? exact : f.plane
    if (plane !== f.plane) altered = true
    if (change.combines && old.combines !== commands && f.after) {
      const to = commands.findIndex((c) => c.id === f.after)
      if (to >= 0 && !commands[to].hidden) {
        const result = resultOf({ features, combines: commands.slice(0, to + 1) }, owner)
        if (result.body !== f.body) {
          altered = true
          return { ...f, support: undefined, on: undefined }
        }
        if (result.reversed !== !!f.on.flipped) {
          altered = true
          return { ...f, plane, on: { ...f.on, flipped: result.reversed } }
        }
      }
    }
    return plane === f.plane ? f : { ...f, plane }
  })
  if (altered) features = fixed
  if (features.some((f) => f.on)) features = follow(features)
  if (features.some((f) => f.drill && f.on))
    features = features.map((f) => {
      if (!f.drill || !f.on) return f
      const face = faceOf(features, f.on, f.plane)
      return face && face.side !== f.drill.side ? { ...f, drill: { ...f.drill, side: face.side } } : f
    })
  let paths = change.paths || old.paths
  if (paths?.some((s) => s.support)) {
    let moved = false
    const updated = paths.map((s): WireSketch => {
      if (!s.support) return s
      const owner = byId.get(s.support)
      const now = s.on && faceOf(features, s.on)
      const face = facing(now, s.plane)
      if (owner && now && !face && s.support === s.on!.of.split('~')[0]) {
        const was = faceOf(old.features, s.on, s.plane)
        const there = was && carryPath(s, reseat(s.plane, was, now))
        if (there) {
          moved = true
          return there
        }
      }
      if (!owner || (s.on && (!face || s.support !== s.on.of.split('~')[0]))) {
        moved = true
        return { ...s, on: undefined, support: undefined }
      }
      if (!face && (owner.plane || 'xy') !== s.plane) return s
      const level = face?.level ?? round(owner.z + owner.h)
      if (Math.abs(level - s.level) < 1e-7) return s
      moved = true
      return { ...s, level }
    })
    if (moved) paths = updated
  }
  return {
    ...change,
    ...(features !== old.features ? { features } : {}),
    ...(paths !== old.paths ? { paths } : {}),
  }
}

// For Through all inference the cutter must actually span the part in its
// own direction, including a box drawn on a perpendicular workplane.
export function spansBody(doc: Drawing, cutter: Feature) {
  const i = doc.combines?.findIndex((c) => c.id === cutter.after) ?? -1
  const members = new Set([cutter.body])
  if (i >= 0)
    for (const c of doc.combines!.slice(0, i + 1).reverse()) {
      if (!c.hidden && members.has(c.a) && c.op !== 'cut') members.add(c.b)
    }
  const solids = doc.features.filter((a) => members.has(a.body) && !a.hidden && a.op !== 'cut' && a.h > 0)
  if (!solids.length || solids.some((s) => s.mesh || s.revolve)) return false
  const plane = cutter.plane || 'xy'
  return expand(solids).every((a) => {
    if (a.op === 'cut') return true
    let low = a.z,
      high = a.z + a.h
    if ((a.plane || 'xy') !== plane) {
      const loop = featureCurves((a.draft || 0) < 0 ? draftCap(a) : a)
      if (!loop.length) return false
      const [x0, y0, x1, y1] = boundsOf(loop)
      const u = localTranslation(x0, y0, 0, a.plane, plane)[2],
        v = localTranslation(x1, y1, 0, a.plane, plane)[2]
      low = Math.min(u, v)
      high = Math.max(u, v)
    }
    return low >= cutter.z - 0.0005 && high <= cutter.z + cutter.h + 0.0005
  })
}
