import { projectBlob } from './projectIO.ts'
import { constrain, localTranslation, round, uid, type Drawing, type Feature, type Plane } from './model.ts'
import { appendDrawing } from './files.ts'
import { solidHistory } from './edgeFinish.ts'
import { resultOf } from './timeline.ts'
import { curves } from './sketch.ts'
import { validSketch, type WireSketch } from './pathTypes.ts'
import type { Pt, Curve } from './sketchTools.ts'
import type { Vec3 } from './measurements.ts'
import { carryFeature, carryPath } from './attachments.ts'
import { dot, frameOf, motionAround, toWorld, type Motion } from './planes.ts'

export function resultRoot(doc: Drawing, f?: Feature) {
  if (!f || !f.h || f.hidden) return
  const { body } = resultOf(doc, f)
  return doc.features.find((a) => a.id === body && a.op === 'new' && a.h > 0 && !a.hidden)
}

export function resultGroup(doc: Drawing, roots: Feature[]) {
  const sources = new Set<string>(),
    steps = new Set<string>()
  for (const f of roots) {
    const group = solidHistory(doc, f)
    for (const id of group.sources) sources.add(id)
    for (const c of group.steps) steps.add(c.id)
  }
  const combines = (doc.combines || []).filter(
    (c) => steps.has(c.id) || (c.hidden && sources.has(c.a) && sources.has(c.b)),
  )
  const included = new Set(combines.map((c) => c.id))
  const features = doc.features.filter((f) => sources.has(f.body) && (!f.after || included.has(f.after)))
  const ids = new Set(features.map((f) => f.id))
  const needed = new Set(features.map((f) => f.pathLink?.path))
  const paths = (doc.paths || []).filter((p) => needed.has(p.id) || (p.support && ids.has(p.support)))
  // A free sketch with level or upright lines cannot turn within its own plane by just any angle.
  const spin = motionAround(frameOf(roots[0].plane).z, 1)
  const locked = paths.some((p) => !!p.curves.length && !carryPath(p, spin))
  return { sources, features, ids, combines, paths, locked }
}

function translatePath(
  s: WireSketch,
  by: Vec3,
  plane: Plane | undefined,
  id: string,
  detach: boolean,
): WireSketch {
  const [u, v, z] = localTranslation(...by, plane, s.plane)
  const shift = ([x, y]: Pt): Pt => [x + u, y + v]
  const sketch = s.sketch && {
    ...s.sketch,
    points: Object.fromEntries(Object.entries(s.sketch.points).map(([k, p]) => [k, shift(p)])),
  }
  const lines = sketch
    ? curves(sketch)
    : s.curves.map((c): Curve =>
        c.kind === 'line' ? { ...c, a: shift(c.a), b: shift(c.b) } : { ...c, c: shift(c.c) },
      )
  const next = {
    ...s,
    id,
    sketch,
    curves: lines,
    level: round(s.level + z),
    ...(detach ? { on: undefined, support: undefined } : {}),
  }
  if (!validSketch(next)) throw Error('Move the sketch closer to the origin.')
  return next
}

export interface Transform {
  by: Vec3
  angle?: number
  /**
   * What to turn around, as a direction in the model. It runs through the middle of the first body.
   * Left out, the body turns on its own sketch plane.
   */
  axis?: Vec3
  copy?: boolean
  plane?: Plane
}
export function transformBodies(
  doc: Drawing,
  roots: Feature[],
  { by, angle = 0, axis, copy = false, plane }: Transform,
): Partial<Drawing> {
  if (!roots.length) throw Error('Select a body to move.')
  if ([...by, angle].some((n) => !Number.isFinite(n))) throw Error('Enter a valid distance or angle.')
  const pivot = roots[0]
  const { ids, features, combines, paths } = resultGroup(doc, roots)
  // Parts on one plane that turn within it keep their simple numbers. Everything else goes as one piece in space.
  const normal = frameOf(pivot.plane).z
  if (axis) {
    const way = dot(axis, normal) / Math.hypot(...axis)
    if (Math.abs(way) === 1) {
      angle *= way
      axis = undefined
    }
  }
  const motion: Motion | undefined =
    angle &&
    (axis ||
      paths.some((p) => p.curves.length) ||
      features.some((f) => f.revolve || (f.plane || 'xy') !== (pivot.plane || 'xy')))
      ? motionAround(
          axis ?? normal,
          angle,
          toWorld(pivot.plane, [pivot.x, pivot.y, pivot.z + pivot.h / 2]),
          toWorld(plane, by),
        )
      : undefined
  const rad = (angle * Math.PI) / 180,
    c = Math.cos(rad),
    s = Math.sin(rad)
  const outside = new Set(doc.features.filter((f) => !ids.has(f.id)).map((f) => f.pathLink?.path))
  const relink = new Map<string, string>()
  const nextPaths = paths.map((path) => {
    // Moving some parts of a multi-region sketch gives them a private copy.
    const fork = !copy && outside.has(path.id)
    const id = fork ? uid() : path.id
    relink.set(path.id, id)
    const detach = !!path.support && !ids.has(path.support)
    if (!motion) return translatePath(path, by, plane, id, detach)
    const next = carryPath(path, motion)
    if (!next)
      throw Error('A sketch of this body has lines that must stay level. Remove those rules to turn it.')
    if (!validSketch(next)) throw Error('Move the sketch closer to the origin.')
    return { ...next, id, ...(detach ? { on: undefined, support: undefined } : {}) }
  })
  const newFeatures = features.map((f) => {
    if (motion) {
      const there = carryFeature(f, motion)
      const next = constrain({
        ...there,
        ...(f.support && !ids.has(f.support) ? { support: undefined, on: undefined } : {}),
        ...(there.pathLink ? { pathLink: { ...there.pathLink, path: relink.get(there.pathLink.path)! } } : {}),
        ...(copy && f.op === 'new' ? { name: (f.name + ' copy').slice(0, 48) } : {}),
      })
      if (Math.max(Math.abs(next.x), Math.abs(next.y), Math.abs(next.z)) > 100000)
        throw Error('Move the body closer to the origin.')
      return next
    }
    const [dx, dy, dz] = localTranslation(...by, plane, f.plane)
    const x = f.x - pivot.x,
      y = f.y - pivot.y
    const link = f.pathLink
    const next = constrain({
      ...f,
      x: pivot.x + dx + c * x - s * y,
      y: pivot.y + dy + s * x + c * y,
      z: f.z + dz,
      rotation: f.rotation + angle,
      ...(f.support && !ids.has(f.support) ? { support: undefined, on: undefined } : {}),
      ...(link
        ? {
            pathLink: {
              ...link,
              path: relink.get(link.path)!,
              picks: link.picks.map((p) => ({ ...p, at: [p.at[0] + dx, p.at[1] + dy] as Pt })),
            },
          }
        : {}),
      ...(copy && f.op === 'new' ? { name: (f.name + ' copy').slice(0, 48) } : {}),
    })
    if (Math.max(Math.abs(next.x), Math.abs(next.y), Math.abs(next.z)) > 100000)
      throw Error('Move the body closer to the origin.')
    return next
  })
  if (copy) {
    const data = appendDrawing(doc, {
      ...doc,
      features: newFeatures,
      paths: nextPaths,
      combines,
      selected: pivot.id,
    })
    if (newFeatures.some((f) => f.mesh)) projectBlob({ ...doc, ...data })
    return data
  }
  const byId = new Map(newFeatures.map((f) => [f.id, f]))
  const updated = doc.features.map((f) => byId.get(f.id) ?? f)
  const oldPaths = doc.paths || []
  const fresh = new Map(nextPaths.map((s) => [s.id, s]))
  const replacements = [
    ...oldPaths.map((s) => fresh.get(s.id) ?? s),
    ...nextPaths.filter((s) => !oldPaths.some((o) => o.id === s.id)),
  ]
  if (replacements.length > 100)
    throw Error('A shared sketch needs its own copy. This project already has 100 paths.')
  return { features: updated, ...(nextPaths.length ? { paths: replacements } : {}) }
}

// Delete one finished result, including its consumed tools, in a single
// history step. Suppressed or independent bodies stay in the drawing.
export function removeResult(doc: Drawing, root: Feature): Partial<Drawing> {
  const { sources } = solidHistory(doc, root)
  const features = doc.features.filter((f) => !sources.has(f.body))
  const combines = doc.combines?.filter((c) => !sources.has(c.a) && !sources.has(c.b))
  return { features, combines, selected: '' }
}
