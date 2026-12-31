import {
  base,
  round,
  clamp,
  uid,
  validLoft,
  type Feature,
  type LoftSection,
  type Loft,
  type Plane,
} from './model.ts'
import { boundingBox } from './measurements.ts'
import { buildSolids } from './kernel.ts'
import { heading, boundsOf, featureCurves } from './sketchTools.ts'

export interface LoftDraft {
  id: string
  existing?: Feature
  sources: (string | undefined)[]
  origin: [number, number, number]
  plane: Plane
  angle: number
  spec: Loft
}

export function canLoft(f?: Feature): f is Feature {
  return (
    !!f &&
    !f.hidden &&
    (!!f.loft || (!f.mesh && !f.revolve && !f.pattern && !f.outlines && (f.points?.length || 0) <= 256))
  )
}
function section(f: Feature, x: number, y: number, z: number, angle: number): LoftSection {
  return {
    shape: f.shape,
    w: f.w,
    d: f.d,
    radius: f.radius,
    rotation: f.rotation - angle,
    x,
    y,
    z,
    points: f.points,
  }
}

export function startLoft(f: Feature): LoftDraft {
  if (!canLoft(f)) throw Error('Select a visible rectangle, circle or polygon first.')
  const plane = f.plane || 'xy'
  if (f.loft && f.mesh) {
    const [c, s] = heading(f.rotation)
    const [x, y, z] = f.mesh.center
    return {
      id: f.id,
      existing: f,
      plane,
      origin: [f.x - c * x + s * y, f.y - s * x - c * y, f.z + f.h / 2 - z],
      angle: f.rotation,
      spec: f.loft,
      sources: [],
    }
  }
  const lower = section(f, 0, 0, 0, 0)
  const upper = {
    ...lower,
    w: round(Math.max(0.1, f.w * 0.6)),
    d: round(Math.max(0.1, f.d * 0.6)),
    radius: Math.floor(f.radius * 600) / 1000,
    z: round(clamp(Math.max(f.w, f.d) * 0.75, 1, 10000)),
  }
  return {
    id: uid(),
    plane,
    angle: 0,
    origin: [f.x, f.y, f.z + (f.op === 'cut' ? 0 : f.h)],
    spec: { sections: [lower, upper], ruled: true },
    sources: [f.id, undefined],
  }
}

export function setSection(draft: LoftDraft, i: number, p: Partial<LoftSection>, source?: string) {
  const sections = draft.spec.sections.slice()
  const next = { ...sections[i], ...p }
  if (next.shape === 'circle') next.d = next.w
  if (next.shape !== 'polygon') next.points = undefined
  next.radius = next.shape === 'rect' ? Math.min(next.radius, Math.min(next.w, next.d) / 2) : 0
  sections[i] = next
  const sources = draft.sources.slice()
  if (source !== undefined) sources[i] = source || undefined
  return { ...draft, sources, spec: { ...draft.spec, sections } }
}

export function useSection(draft: LoftDraft, i: number, f: Feature) {
  if (!i || !canLoft(f) || f.loft || f.h || (f.plane || 'xy') !== draft.plane)
    throw Error('Choose a parallel sketch.')
  const [x, y, z] = draft.origin
  const [c, s] = heading(draft.angle)
  const dx = f.x - x,
    dy = f.y - y
  const prev = draft.spec.sections[i - 1]
  const height =
    f.z - z > prev.z + 0.0999999 &&
    (!draft.spec.sections[i + 1] || f.z - z < draft.spec.sections[i + 1].z - 0.0999999)
      ? round(f.z - z)
      : draft.spec.sections[i].z
  return setSection(
    draft,
    i,
    section(f, round(c * dx + s * dy), round(c * dy - s * dx), height, draft.angle),
    f.id,
  )
}

export function insertSection(draft: LoftDraft, i: number) {
  const sections = draft.spec.sections.slice(),
    sources = draft.sources.slice()
  const lower = sections[i - 1],
    upper = sections[i]
  if (!lower || !upper || sections.length >= 8 || upper.z - lower.z < 0.1999999)
    throw Error('Leave at least 0.2 mm to insert a section.')
  const mid = (a: number, b: number) => round((a + b) / 2)
  const w = mid(lower.w, upper.w),
    d = lower.shape === 'circle' ? w : mid(lower.d, upper.d)
  const part = {
    ...lower,
    x: mid(lower.x, upper.x),
    y: mid(lower.y, upper.y),
    z: mid(lower.z, upper.z),
    w,
    d,
    radius: Math.min(lower.radius, Math.min(w, d) / 2),
    rotation: mid(lower.rotation, upper.rotation),
  }
  sections.splice(i, 0, part)
  while (sources.length < i) sources.push(undefined)
  sources.splice(i, 0, undefined)
  return { ...draft, sources, spec: { ...draft.spec, sections } }
}

export async function loftFeature(
  draft: LoftDraft,
  tessellate?: (spec: Loft) => Promise<Float32Array>,
): Promise<Feature> {
  const { spec, angle, origin, plane, id, existing } = draft
  if (!validLoft(spec))
    throw Error(
      'Increase section heights in steps of at least 0.1 mm. Use at most 512 polygon corners in total.',
    )
  const array = await (tessellate ?? (await import('./step.ts')).loftGeometry)(spec)
  // Sampled circles usually miss one or more quadrants. Use the exact extrema
  // of each generating curve for placement, including after editing a taper.
  const extents = spec.sections.map((p) => boundsOf(featureCurves({ ...base, ...p, size: 0 })))
  const lower = [Math.min(...extents.map((b) => b[0])), Math.min(...extents.map((b) => b[1])), 0]
  const upper = [
    Math.max(...extents.map((b) => b[2])),
    Math.max(...extents.map((b) => b[3])),
    spec.sections.at(-1)!.z,
  ]
  const sampled = boundingBox(array)
  const { size, center } = sampled
  for (let i = 0; i < 3; i++) {
    const low = spec.ruled ? lower[i] : Math.min(lower[i], sampled.min[i])
    const high = spec.ruled ? upper[i] : Math.max(upper[i], sampled.max[i])
    size[i] = high - low
    center[i] = (high + low) / 2
  }
  if (size.some((v) => v < 0.09999 || v > 10000))
    throw Error('Keep the loft between 0.1 and 10,000 mm on each axis.')
  const [c, s] = heading(angle)
  const [dx, dy, dz] = center
  const h = round(size[2])
  // Mesh placement is centered. Retain the first profile as the edit pivot
  // even when a later section changes the overall bounding box.
  const f: Feature = {
    ...(existing || base),
    id,
    body: existing?.body || id,
    name: existing?.name || 'Loft',
    shape: 'rect',
    loft: spec,
    plane,
    mesh: { positions: Array.from(array), center, size },
    w: round(size[0]),
    d: round(size[1]),
    h,
    rotation: angle,
    radius: 0,
    size: 0,
    x: round(origin[0] + c * dx - s * dy),
    y: round(origin[1] + s * dx + c * dy),
    z: round(origin[2] + dz - h / 2),
  }
  if (!buildSolids([{ ...f, op: 'new', body: id }]).length)
    throw Error('The selected profiles do not enclose a solid.')
  return f
}

export function loftScene(fs: Feature[], draft: LoftDraft, preview: Feature) {
  if (draft.existing) return fs.map((f) => (f.id === draft.id ? preview : f))
  if (fs.length >= 500) throw Error('This project already has 500 items.')
  const used = new Set(draft.sources)
  const features = fs.map((f) =>
    used.has(f.id) && !f.h && !fs.some((a) => a !== f && a.body === f.id) ? { ...f, hidden: true } : f,
  )
  const n = fs.filter((f) => f.loft).length + 1
  return [...features, { ...preview, name: 'Loft ' + n }]
}
