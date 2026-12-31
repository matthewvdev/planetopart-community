import { type Drawing, type Feature, round } from './model.ts'
import type { WireSketch } from './pathTypes.ts'
import { validSketch } from './pathTypes.ts'
import { pointsOf } from './constraints.ts'
import { checkDrill } from './drill.ts'
import { checkHoles } from './holes.ts'
import { contains } from './regions.ts'
import { type Pt, type Curve, distance, featureCurves, nearest } from './sketchTools.ts'
import { pathRegions } from './paths.ts'
import { rebuildPaths } from './pathLinks.ts'
import { reconcile } from './variables.ts'
import * as K from './sketch.ts'

export type Anchor = 'first' | 'middle' | 'second'
export type PairEdit = { first: number; second: number; span: number; anchor: Anchor; diameter?: number }
type Hole = { feature: Feature; at: Pt; diameter: number; curve?: string; point?: string }
export type HoleLayout = {
  root: Feature
  source?: WireSketch
  holes: Hole[]
  outline: Curve[]
  obstacles: Curve[][]
}
const xy = (f: Feature): Pt => [f.x, f.y]
const close = (a: number, b: number) => Math.abs(a - b) < 0.00101
const matches = (f: Feature, p: Pt, diameter: number) =>
  close(f.x, p[0]) && close(f.y, p[1]) && close(f.w, diameter)
const samePlane = (a: Feature, b: Feature) => (a.plane || 'xy') === (b.plane || 'xy')
const plain = (f: Feature) =>
  !f.pattern &&
  !f.mesh &&
  !f.revolve &&
  !f.sweep &&
  !f.loft &&
  !f.shell &&
  !f.draft &&
  !f.faceOperation &&
  !f.after &&
  !f.hidden &&
  !f.edgeFinish

/** Only edit genuine, individual circular cutters on a common workplane.
 * Repeated instances belong to Pattern, mesh triangles have no editable center. */
export function holeLayout(
  doc: Drawing,
  selected = doc.features.find((f) => f.id === doc.selected),
): HoleLayout | undefined {
  const root = selected && (selected.op === 'new' ? selected : doc.features.find((f) => f.id === selected.body))
  if (
    !root ||
    !root.h ||
    !plain(root) ||
    root.outlines ||
    root.pathLink?.stale ||
    root.support ||
    doc.combines?.some((c) => !c.hidden && (c.a === root.id || c.b === root.id))
  )
    return
  const cuts = doc.features.filter((f) => f.body === root.id && f.op === 'cut' && !f.hidden)
  const candidates = cuts.filter(
    (f) => plain(f) && f.shape === 'circle' && !!f.through && !f.pathLink && !f.size && samePlane(root, f),
  )
  if (candidates.length < 2) return
  // Resolve the original circle by position and diameter. Hole ordering is not a
  // durable identity and must not be assumed when another loop is present.
  const link = root.pathLink
  const source = link ? doc.paths?.find((p) => p.id === link.path) : undefined
  const holes: Hole[] = []
  for (const f of candidates) {
    if (link?.holes.includes(f.id)) {
      if (!source?.sketch) continue
      const s = source.sketch
      const rings = Object.entries(s.curves).filter(
        ([key, c]) => c.kind === 'circle' && !source.guides.includes(key) && matches(f, s.points[c.c], c.r * 2),
      )
      if (rings.length !== 1) continue
      const [curve, ring] = rings[0]
      if (ring.kind === 'circle')
        holes.push({ feature: f, curve, point: ring.c, at: s.points[ring.c], diameter: ring.r * 2 })
    } else holes.push({ feature: f, at: xy(f), diameter: f.w })
  }
  if (holes.length < 2) return
  const ids = new Set(holes.map((h) => h.feature.id))
  const obstacles = cuts
    .filter((f) => !ids.has(f.id) && samePlane(f, root) && !f.pattern && !f.mesh)
    .map(featureCurves)
  return { root, source, holes, outline: featureCurves(root), obstacles }
}

/** Translate centers along their existing line, without scaling any other feature. */
export function pairLocations(layout: HoleLayout, edit: PairEdit) {
  const a = layout.holes[edit.first],
    b = layout.holes[edit.second]
  if (!a || !b || a === b) throw Error('Choose two different holes.')
  const original = distance(a.at, b.at)
  if (original < 0.001) throw Error('Choose holes with different centers.')
  const { span, diameter } = edit
  if (!(span >= 0.1 && span <= 10000)) throw Error('Set a spacing from 0.1 to 10,000 mm.')
  if (diameter !== undefined && !(diameter >= 0.1 && diameter <= 10000))
    throw Error('Set a diameter from 0.1 to 10,000 mm.')
  const split = edit.anchor === 'first' ? 0 : edit.anchor === 'second' ? 1 : 0.5
  const move = (p: Pt, t: number): Pt => [
    p[0] + ((b.at[0] - a.at[0]) * t * (span - original)) / original,
    p[1] + ((b.at[1] - a.at[1]) * t * (span - original)) / original,
  ]
  return layout.holes.map((h, i) => {
    const factor = i === edit.first ? -split : i === edit.second ? 1 - split : undefined
    if (factor === undefined) return h
    return { ...h, at: move(h.at, factor), diameter: diameter ?? h.diameter }
  })
}
const radius = (h: Hole) =>
  h.feature.drill && h.feature.drill.style !== 'plain'
    ? Math.max(h.feature.drill.head, h.diameter) / 2
    : h.diameter / 2
export function clearance(layout: HoleLayout, holes: Hole[]) {
  const near = (loop: Curve[], p: Pt, size: number) => loop.some((c) => nearest(c, p).d <= size + 0.001)
  for (const [index, h] of holes.entries()) {
    if (h === layout.holes[index]) continue
    const r = radius(h)
    if (!contains(layout.outline, h.at) || near(layout.outline, h.at, r + layout.root.size))
      throw Error('A hole would reach the outside edge. Reduce the spacing or diameter.')
    if (holes.some((k) => k !== h && distance(h.at, k.at) <= r + radius(k) + 0.001))
      throw Error('Holes would touch or overlap. Increase the spacing or reduce the diameter.')
    if (layout.obstacles.some((loop) => loop.length && (contains(loop, h.at) || near(loop, h.at, r))))
      throw Error('A hole would run into another cut.')
  }
}
const conflict = 'The sketch rules prevent this change. Edit the linked path to adjust them.'
function solved(change: K.Change) {
  if (!change.ok) throw Error(change.message || conflict)
  return change.sketch
}
function updateSketch(doc: Drawing, source: WireSketch, pair: Hole[], edit: PairEdit) {
  const original = source.sketch!
  let sketch = original
  // Begin at the requested locations so that a free solver cannot move the
  // chosen anchor. Existing dimensional rules are edited, never duplicated.
  const [a, b] = pair.map((h) => h.point!)
  const held = original.constraints.find(
    (r) => r.type === 'distance' && ((r.a === a && r.b === b) || (r.a === b && r.b === a)),
  )
  if (Math.abs(distance(original.points[a], original.points[b]) - edit.span) > 1e-7) {
    for (const h of pair) {
      const id = h.point!
      if (distance(original.points[id], h.at) < 1e-7) continue
      if (original.constraints.some((k) => k.type === 'fixed' && k.point === id))
        throw Error('That center is fixed. Keep it in place or release the rule in the linked path.')
      if (Object.entries(original.curves).some(([key, c]) => key !== h.curve && pointsOf(c).includes(id)))
        throw Error('That center is shared with another curve. Move it in the linked path.')
    }
    sketch = { ...sketch, points: { ...sketch.points, [a]: pair[0].at, [b]: pair[1].at } }
    if (held?.reference) throw Error(conflict)
    sketch = solved(
      held
        ? K.setDimension(sketch, held.id, edit.span)
        : K.constrain(sketch, { type: 'distance', a, b, value: edit.span }),
    )
  }
  if (edit.diameter !== undefined)
    for (const h of pair) {
      const c = sketch.curves[h.curve!]
      if (c.kind === 'circle' && Math.abs(c.r * 2 - edit.diameter) > 1e-7)
        sketch = solved(K.setSize(sketch, h.curve!, edit.diameter))
    }
  // A dedicated hole edit cannot deform the plate, change another part or
  // drop an existing constraint in order to reach its target.
  if (
    original.constraints.some(
      (rule) => !sketch.constraints.some((k) => rule.id === k.id && rule.reference === k.reference),
    )
  )
    throw Error(conflict)
  for (const [id, p] of Object.entries(original.points)) {
    const target = pair.find((h) => h.point === id)?.at ?? p
    if (!sketch.points[id] || distance(target, sketch.points[id]) > 1e-5) throw Error(conflict)
  }
  for (const [id, c] of Object.entries(original.curves))
    if ('r' in c) {
      const next = sketch.curves[id]
      const target = pair.find((h) => h.curve === id)
      if (!('r' in next) || Math.abs(next.r - (target ? target.diameter / 2 : c.r)) > 1e-5)
        throw Error(conflict)
    }
  const item = { ...source, sketch, curves: K.curves(sketch) }
  if (!validSketch(item)) throw Error(conflict)
  const rebuilt = rebuildPaths(doc, item, pathRegions(doc, item).areas)
  if (rebuilt.some((f) => f.pathLink?.path === item.id && f.pathLink.stale))
    throw Error('This would change a linked area. Keep both holes inside their outline.')
  return { paths: doc.paths!.map((p) => (p.id === item.id ? item : p)), features: rebuilt }
}

/** All-or-nothing patch. Reject failures before entering the undo history. */
export function spaceHoles(doc: Drawing, layout: HoleLayout, edit: PairEdit) {
  if (!doc.features.includes(layout.root)) throw Error('The design changed. Reopen hole spacing.')
  const moved = pairLocations(layout, edit)
  clearance(layout, moved)
  const pair = [moved[edit.first], moved[edit.second]]
  if (!!pair[0].curve !== !!pair[1].curve) throw Error('Choose two sketch holes or two independent holes.')
  const patch = pair[0].curve
    ? updateSketch(doc, layout.source!, pair, edit)
    : {
        paths: doc.paths,
        features: doc.features.map((f) => {
          const h = pair.find((k) => k.feature.id === f.id)
          if (!h) return f
          return {
            ...f,
            ...(distance(xy(f), h.at) > 1e-7 ? { x: round(h.at[0]), y: round(h.at[1]) } : {}),
            ...(edit.diameter !== undefined ? { w: round(h.diameter), d: round(h.diameter) } : {}),
          }
        }),
      }
  const affected = moved.map((h) => {
    const f = patch.features.find((f) => f.id === h.feature.id)
    if (!f || !matches(f, h.at, h.diameter))
      throw Error('A different opening would change. Edit the linked path instead.')
    if (f.drill) {
      const message = checkDrill(f)
      if (message) throw Error(message)
    }
    return f
  })
  const holes = [affected[edit.first], affected[edit.second]]
  reconcile({ ...doc, ...patch }, true)
  checkHoles(doc, { features: patch.features, selected: doc.selected, holes })
  return patch
}
