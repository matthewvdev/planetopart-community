import { sketchLevel } from './extrusion.ts'
import { faceOf, sameSurface, pullFrom } from './faces.ts'
import type { WireSketch } from './pathTypes.ts'
import { constrain, validLoop, type Feature, type Drawing } from './model.ts'
import { type Pt, type Curve, type Shape, reverse } from './sketchTools.ts'
import { regionAt, unite, type Region, regionShapes } from './regions.ts'
import { pickOf, splinePaths, textAt, type Pick as AreaPick, type SketchDoc } from './sketch.ts'
import { inChain, mapSplines, ownerOf, type Splines } from './smooth.ts'
import { facetOutlines, joinProfile } from './profileOutlines.ts'

/** How to remember the areas a feature is made of. A text is remembered as a whole, so that other words can follow. */
export function picksFor(regions: Region[], selected: Region[], sketch?: SketchDoc): AreaPick[] {
  const picks = new Map<string, AreaPick>()
  for (const a of selected) {
    if (!regions.includes(a) && !regionAt(regions, a.inside)) continue
    const text = sketch && textAt(sketch, a.inside),
      c = text ? sketch.curves[text] : undefined,
      pick = c?.kind === 'text' ? { id: text!, at: sketch!.points[c.at] } : pickOf(a)
    picks.set(pick.id, pick)
  }
  return [...picks.values()]
}
const isText = (pick: AreaPick, sketch?: SketchDoc) => sketch?.curves[pick.id]?.kind === 'text'
/** The areas that were remembered. undefined when one of them is gone. */
function areasOf(picks: AreaPick[], areas: Region[], sketch?: SketchDoc): Region[] | undefined {
  const found = picks.map((k) =>
    isText(k, sketch)
      ? areas.filter((a) => textAt(sketch!, a.inside) === k.id)
      : areas.filter((a) => a.id === k.id).slice(0, 1),
  )
  return found.every((list) => list.length) ? [...new Set(found.flat())] : undefined
}
/** What to call a feature made of text: its words. */
export const textName = (words: string) =>
  '“' + words.replace(/\s+/g, ' ').trim().slice(0, 40).replace(/"/g, '') + '”'

// Profile storage is local to the feature, preserving its exact circular arcs
// even after a later move, rotate, detach or change of extrusion height.
export function localWire(shape: Shape, loop: Curve[]) {
  if (shape.shape !== 'polygon' || !loop.some((c) => c.kind === 'arc') || loop.length > 2048) return
  const local = ([x, y]: Pt): Pt => [x - shape.x, y - shape.y]
  return loop.map((c): Curve => {
    // The arcs of a spline keep their names, so that STEP can make one curve of them again.
    const id = inChain(c.id) ? { id: c.id!.replaceAll(':', '.') } : {}
    return c.kind === 'line'
      ? { kind: 'line', a: local(c.a), b: local(c.b), ...id }
      : { ...c, c: local(c.c), id: undefined, ...id }
  })
}
/** The splines behind the arcs of an outline, in the same place. */
export function localSplines(shape: Shape, loop: Curve[], splines: Splines) {
  if (shape.shape !== 'polygon') return
  const used = new Set(loop.filter((c) => inChain(c.id)).map((c) => ownerOf(c.id)))
  const own = Object.fromEntries(Object.entries(splines).filter(([k]) => used.has(k)))
  return Object.keys(own).length ? mapSplines(own, ([x, y]) => [x - shape.x, y - shape.y]) : undefined
}
export const splinesOf = (item?: WireSketch): Splines => (item?.sketch ? splinePaths(item.sketch) : {})
export const innerWire = (loop: Curve[]) =>
  loop
    .slice()
    .reverse()
    .map((c) => reverse(c))

/** A feature with another profile, in its place on the sketch. */
function updateProfile(
  f: Feature,
  profile: Shape & Pick<Feature, 'curveLoop' | 'splines' | 'outlines'>,
  item: WireSketch,
  doc: Drawing,
) {
  if (Math.min(profile.w, profile.d) < 0.1 || Math.max(profile.w, profile.d) > 10000) throw Error()
  const face = faceOf(doc.features, f.on, item.plane)
  return constrain({
    ...f,
    points: undefined,
    rules: undefined,
    equalSides: undefined,
    outlines: undefined,
    ...profile,
    plane: item.plane,
    z: face
      ? pullFrom(face, f.op === 'cut' ? -f.h : f.h).z
      : item.level - (f.symmetric ? f.h / 2 : 0) - (f.op === 'cut' && !f.through ? f.h : 0),
  })
}

function updatePart(f: Feature, shape: Shape, loop: Curve[], item: WireSketch, doc: Drawing) {
  if (shape.points && (shape.points.length > 2048 || !validLoop(shape.points))) throw Error()
  const curveLoop = localWire(shape, loop),
    splines = localSplines(shape, loop, splinesOf(item))
  return updateProfile(f, { ...shape, curveLoop, splines }, item, doc)
}

export function rebuildPaths(doc: Drawing, item: WireSketch, areas: Region[]) {
  const changed = new Map<string, Feature>()
  const original = new Map(doc.features.map((f) => [f.id, f]))
  for (const root of doc.features) {
    const link = root.pathLink
    if (!link || link.path !== item.id) continue
    try {
      const picks = areasOf(link.picks, areas, item.sketch)
      if (!picks) throw Error()
      const merged = picks.length === 1 ? picks : unite(picks)
      if (root.support && (item.support !== root.support || !sameSurface(root.on, item.on))) throw Error()
      const words =
        link.picks.length === 1 && isText(link.picks[0], item.sketch) ? link.picks[0].id : undefined
      if (words || (merged.length > 1 ? root.outlines : !link.holes.length && merged[0].holes.length)) {
        // All of it is one feature: a text, a logo, or an area with holes that it keeps itself.
        const profile = joinProfile(merged, splinesOf(item))
        if (!profile) throw Error()
        const old = doc.paths?.find((p) => p.id === item.id)?.sketch?.curves[words ?? ''],
          now = item.sketch?.curves[words ?? '']
        changed.set(root.id, {
          ...updateProfile(root, profile, item, doc),
          ...(old?.kind === 'text' && now?.kind === 'text' && root.name === textName(old.words.text)
            ? { name: textName(now.words.text) }
            : {}),
          pathLink: { ...link, picks: picksFor(merged, picks, item.sketch), stale: false },
        })
        continue
      }
      if (merged.length !== 1) throw Error()
      const r = merged[0],
        shapes = regionShapes(r)
      if (!shapes || shapes.holes.length !== link.holes.length) throw Error()
      const outer = updatePart(root, shapes.outer, r.outer, item, doc)
      const openings = link.holes.map((id, i) => {
        const hole = original.get(id)
        if (!hole || hole.body !== root.id || hole.op !== 'cut' || !hole.through) throw Error()
        return updatePart(hole, shapes.holes[i], innerWire(r.holes[i]), item, doc)
      })
      changed.set(root.id, {
        ...outer,
        pathLink: { ...link, picks: picksFor(merged, picks, item.sketch), stale: false },
      })
      for (const f of openings) changed.set(f.id, f)
    } catch {
      // Never substitute a neighboring region if a chosen boundary disappears.
      changed.set(root.id, { ...root, pathLink: { ...link, stale: true } })
    }
  }
  return doc.features.map((f) => changed.get(f.id) || f)
}

// Direct profile changes detach only that copy. Height, color and edge finish
// can change independently while the driving path continues to control shape.
export function independentEdits(before: Feature[], features: Feature[]) {
  const old = new Map(before.map((f) => [f.id, f]))
  const altered = new Set<string>()
  const fresh = new Set(features.map((f) => f.id))
  for (const f of before) if (!fresh.has(f.id)) altered.add(f.id)
  const adjusted = features.map((f) => {
    const prev = old.get(f.id)
    if (!prev || prev === f) return f
    const shape =
      prev.shape !== f.shape ||
      prev.points !== f.points ||
      prev.outlines !== f.outlines ||
      prev.w !== f.w ||
      prev.d !== f.d ||
      prev.radius !== f.radius
    if (
      shape ||
      prev.x !== f.x ||
      prev.y !== f.y ||
      prev.rotation !== f.rotation ||
      prev.plane !== f.plane ||
      prev.op !== f.op ||
      prev.body !== f.body ||
      prev.through !== f.through ||
      prev.revolve !== f.revolve ||
      (!!prev.on && !sameSurface(prev.on, f.on)) ||
      (Math.abs(sketchLevel(prev) - sketchLevel(f)) > 1e-7 &&
        !f.on &&
        !(prev.op === 'cut' && Math.abs(prev.z + prev.h - f.z - f.h) < 1e-5))
    )
      altered.add(f.id)
    const curved = prev.curveLoop || prev.outlines?.some((o) => o.curveLoop)
    return shape && curved && f.curveLoop === prev.curveLoop && f.outlines === prev.outlines
      ? {
          ...f,
          curveLoop: undefined,
          splines: undefined,
          ...(f.outlines ? { outlines: facetOutlines(f.outlines) } : {}),
        }
      : f
  })
  return adjusted.map((f) =>
    f.pathLink && (altered.has(f.id) || f.pathLink.holes.some((id) => altered.has(id)))
      ? { ...f, pathLink: undefined }
      : f,
  )
}
