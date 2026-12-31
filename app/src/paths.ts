import { supportAt } from './attachments.ts'
import {
  distance,
  endOf,
  startOf,
  pointAt,
  lengthOf,
  reverse,
  intersect,
  type Curve,
  type Pt,
} from './sketchTools.ts'
import { isGuide, names, validSweep, type Sweep, type WireSketch } from './pathTypes.ts'
import { splinesOf } from './pathLinks.ts'
import { base, round, uid, type Drawing, type Feature } from './model.ts'
import { buildSolids } from './kernel.ts'
import { boundingBox } from './measurements.ts'
import { regionPoints } from './regions.ts'
import { closedAreas } from './sketchAreas.ts'
import { textAt } from './sketch.ts'
import type { RegionDraft } from './regionTool.ts'

export const solidCurves = (s: WireSketch) => s.curves.filter((c) => !isGuide(s, c))

export function pathRegions(doc: Drawing, s: WireSketch): RegionDraft {
  const areas = closedAreas(s)
  if (!areas.length) throw Error('Close at least one area with lines or arcs first.')
  if (areas.length > 2000) throw Error('Simplify the sketch to fewer crossing edges.')
  const { support, face } = supportAt(doc, s)
  return {
    areas,
    source: [],
    sketchId: s.id,
    plane: s.plane,
    level: s.level,
    support,
    face,
    op: support ? 'join' : 'new',
    height: 10,
    picked: new Set(),
    texts: areas.map((r) => s.sketch && textAt(s.sketch, r.inside)),
    paths: areas.map((r) => {
      const { outer, holes } = regionPoints(r, 0.02)
      return [outer, ...holes]
    }),
  }
}
export function pointsOn(c: Curve, tolerance = 0.02): Pt[] {
  if (c.kind === 'line') return [c.a, c.b]
  const step = Math.min(Math.PI / 12, 2 * Math.acos(Math.max(-1, 1 - tolerance / c.r)))
  const n = Math.min(512, Math.max(3, Math.ceil(lengthOf(c) / c.r / step)))
  return Array.from({ length: n + 1 }, (_, i) => pointAt(c, i / n))
}
const near = (p: Pt, q: Pt) => distance(p, q) < 1e-5
// Build a single ordered route, including reversed segments imported from DXF.
export function chain(curves: Curve[]): Curve[] {
  if (!curves.length || names(curves).size > 128 || curves.length > 2048)
    throw Error('Choose one path of up to 128 segments.')
  if (curves.length === 1) return curves.slice()
  const fail = () => {
    throw Error(
      'Use one continuous path without branches, crossings or gaps. Mark extra lines as construction.',
    )
  }
  if (curves.some((c) => c.kind === 'circle')) fail()
  const ends = curves.flatMap((c) => [startOf(c), endOf(c)])
  const loose = ends.filter((p) => {
    const degree = ends.filter((q) => near(p, q)).length
    if (degree > 2) fail()
    return degree === 1
  })
  if (loose.length !== 2 && loose.length !== 0) fail()
  const left = curves.slice(),
    result: Curve[] = []
  let p = loose[0] || ends[0]
  while (left.length) {
    const i = left.findIndex((c) => near(startOf(c), p) || near(endOf(c), p))
    if (i === -1) fail()
    const item = left.splice(i, 1)[0]
    const next = near(startOf(item), p) ? item : reverse(item)
    for (const existing of result)
      for (const { p: hit } of intersect(next, existing)) {
        if (
          !(near(hit, startOf(next)) && near(hit, endOf(existing))) &&
          !(near(hit, endOf(next)) && near(hit, startOf(existing)))
        )
          fail()
      }
    result.push(next)
    p = endOf(next)
  }
  return result
}

const splinesIn = (s: WireSketch) => {
  const splines = splinesOf(s)
  return Object.keys(splines).length ? { splines } : {}
}
export type SweepDraft = {
  id: string
  spec: Sweep
  plane: WireSketch['plane']
  source?: WireSketch
  existing?: Feature
}
export function startSweep(s: WireSketch | Feature): SweepDraft {
  if ('curves' in s) {
    const path = chain(solidCurves(s))
    const width = round(Math.min(10, Math.max(0.1, path.reduce((a, c) => a + lengthOf(c), 0) / 10)))
    return {
      source: s,
      id: uid(),
      plane: s.plane,
      spec: { path, profile: 'round', width, depth: width, wall: 0, ...splinesIn(s) },
    }
  }
  if (!s.sweep) throw Error('Choose a path or a previous sweep.')
  return { existing: s, id: s.id, plane: s.plane || 'xy', spec: s.sweep }
}
export async function sweepFeature(draft: SweepDraft): Promise<Feature> {
  const { id, spec, source, existing, plane } = draft
  if (!validSweep(spec)) throw Error('Choose a wall thinner than half the profile size.')
  if (spec.path.some((c) => c.kind !== 'line' && c.r <= spec.width / 2))
    throw Error('Use a narrower profile or a larger bend radius.')
  const { sweepGeometry } = await import('./step.ts')
  const positions = await sweepGeometry(spec)
  const { size, center } = boundingBox(positions)
  if (size.some((d) => d < 0.0999 || d > 10000))
    throw Error('Keep the sweep between 0.1 and 10,000 mm in all directions.')
  const h = round(size[2])
  const f: Feature = {
    ...(existing || base),
    id,
    body: existing?.body || id,
    shape: 'rect',
    plane,
    sweep: spec,
    w: round(size[0]),
    d: round(size[1]),
    h,
    x: center[0],
    y: center[1],
    z: (source?.level || 0) + center[2] - h / 2,
    radius: 0,
    size: 0,
    name: existing?.name || 'Sweep',
    mesh: { positions: Array.from(positions), size, center },
  }
  if (existing?.mesh) {
    const [dx, dy, dz] = center.map((x, i) => x - existing.mesh!.center[i])
    const a = (existing.rotation * Math.PI) / 180
    f.x = existing.x + dx * Math.cos(a) - dy * Math.sin(a)
    f.y = existing.y + dx * Math.sin(a) + dy * Math.cos(a)
    f.z = existing.z + dz + (existing.h - h) / 2
  }
  if (!buildSolids([{ ...f, body: id, op: 'new', hidden: false }]).length)
    throw Error('This sweep does not enclose a solid.')
  return f
}
export function sweepScene(doc: Drawing, draft: SweepDraft, f: Feature) {
  if (draft.existing) return doc.features.map((a) => (a === draft.existing ? f : a))
  if (doc.features.length >= 500) throw Error('This project already has 500 items.')
  return [...doc.features, { ...f, name: 'Sweep ' + (doc.features.filter((a) => a.sweep).length + 1) }]
}
