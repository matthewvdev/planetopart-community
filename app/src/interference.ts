import { getOC, measureArea, measureVolume, type Shape3D } from 'replicad'
import type { Combine, Feature } from './model.ts'
import { buildParts, surfaceBounds, type Part } from './step.ts'

export type ClashKind = 'overlap' | 'trace' | 'contact' | 'gap' | 'clear' | 'unknown'
export type Clash = {
  a: string
  b: string
  kind: ClashKind
  volume?: number
  gap?: number
  points?: number[]
  overlap?: Float32Array
}
export type Report = {
  bodies: { id: string; name: string }[]
  results: Clash[]
  clearance: number
  total: number
  tested: number
}
// OCCT's linear modeling precision. Preserve small positive common volumes
// separately even when a contact is within measurement tolerance.
const precision = 1e-7
const maxProbes = 3500
function boxGap(a: number[], b: number[]) {
  const d = (k: number) => Math.max(a[k] - b[k + 3], b[k] - a[k + 3], 0)
  return Math.hypot(d(0), d(1), d(2))
}
function gapBetween(a: Shape3D, b: Shape3D) {
  const tool = new (getOC().BRepExtrema_DistShapeShape)()
  try {
    tool.LoadS1(a.wrapped)
    tool.LoadS2(b.wrapped)
    if (!tool.Perform() || !tool.IsDone() || tool.NbSolution() < 1) throw Error('Could not measure this pair.')
    const gap = tool.Value()
    if (!Number.isFinite(gap) || gap < 0) throw Error('Could not measure this pair.')
    const p = tool.PointOnShape1(1),
      q = tool.PointOnShape2(1)
    try {
      const points = [p.X(), p.Y(), p.Z(), q.X(), q.Y(), q.Z()]
      return { gap, points: points.every(Number.isFinite) ? points : undefined }
    } finally {
      p.delete()
      q.delete()
    }
  } finally {
    tool.delete()
  }
}
function highlight(common: Shape3D, budget: { left: number }) {
  if (budget.left <= 0) return
  try {
    const { vertices, triangles } = common.mesh({ tolerance: 0.012, angularTolerance: 0.16 })
    if (!triangles.length || triangles.length > 3 * budget.left) return
    const out = new Float32Array(triangles.length * 3)
    for (let k = 0; k < triangles.length; k++) {
      const n = 3 * triangles[k]
      for (let i = 0; i < 3; i++) out[3 * k + i] = vertices[n + i]
    }
    budget.left -= triangles.length / 3
    return out
  } catch {
    // Highlight tessellation does not affect the analytic result.
    return
  }
}
function compare(
  first: Part,
  second: Part,
  lower: number,
  clearance: number,
  pair: boolean,
  budget: { left: number },
): Clash | undefined {
  const a = first.shape,
    b = second.shape,
    ids = { a: first.id, b: second.id }
  if (lower <= precision) {
    const common = a.intersect(b, { simplify: false })
    try {
      const volume = measureVolume(common)
      if (!Number.isFinite(volume) || volume < -1e-10) throw Error('Invalid overlap volume.')
      if (volume > 0) {
        const analyzer = new (getOC().BRepCheck_Analyzer)(common.wrapped)
        try {
          if (!analyzer.IsValid()) throw Error('Invalid intersection.')
        } finally {
          analyzer.delete()
        }
        // For a thin seating discrepancy, twice the volume over the surface
        // area approximates thickness. This is only a label, never an
        // exclusion criterion. A small but deep collision remains an overlap.
        const area = measureArea(common)
        const thin = area > 0 && (2 * volume) / area < 0.000005
        return { ...ids, kind: thin ? 'trace' : 'overlap', volume, overlap: highlight(common, budget) }
      }
    } finally {
      common.delete()
    }
  }
  const { gap, points } = gapBetween(a, b)
  if (gap <= precision) return { ...ids, kind: 'contact', gap: 0, points }
  if (gap < clearance - precision) return { ...ids, kind: 'gap', gap, points }
  if (pair) return { ...ids, kind: 'clear', gap, points }
}

export async function interference(
  features: Feature[],
  combines: Combine[] = [],
  clearance = 0,
  notice?: (msg: string) => void,
): Promise<Report> {
  if (!Number.isFinite(clearance) || clearance < 0 || clearance > 10000)
    throw Error('Use a clearance between 0 and 10,000 mm.')
  const mesh = features.find((f) => !f.hidden && f.mesh && !f.sourceSTEP && !f.sweep && !f.loft)
  if (mesh)
    throw Error('“' + mesh.name + '” is a mesh. Select PlaneToPart bodies or STEP solids for an exact check.')
  let last = -1
  return buildParts(
    features,
    combines,
    (n, total) => {
      const percent = Math.floor((100 * n) / total)
      if (percent >= 100 || percent === last) return
      last = percent
      notice?.('Building solids · ' + percent + '%')
    },
    (parts) => {
      if (parts.length < 2) throw Error('Choose at least two separate solids.')
      const bounds = parts.map((p) => surfaceBounds(p.shape))
      const pair = parts.length === 2
      const candidates: [number, number, number][] = []
      for (let i = 0; i < parts.length; i++)
        for (let j = i + 1; j < parts.length; j++) {
          const gap = boxGap(bounds[i], bounds[j])
          if (!pair && gap > clearance + precision) continue
          candidates.push([i, j, gap])
          if (candidates.length > maxProbes)
            throw Error('Too many nearby parts. Select a smaller group or reduce the clearance.')
        }
      const budget = { left: 180000 }
      const results: Clash[] = []
      let shown = -1
      candidates.forEach(([i, j, lower], k) => {
        const percent = Math.floor((k * 100) / candidates.length)
        if (percent !== shown) {
          shown = percent
          notice?.('Checking pairs · ' + (k + 1) + ' / ' + candidates.length)
        }
        const first = parts[i],
          second = parts[j]
        try {
          const result = compare(first, second, lower, clearance, pair, budget)
          if (result) results.push(result)
        } catch {
          results.push({ a: first.id, b: second.id, kind: 'unknown' })
        }
      })
      const order: Record<ClashKind, number> = {
        overlap: 0,
        trace: 1,
        gap: 2,
        unknown: 3,
        contact: 4,
        clear: 5,
      }
      results.sort(
        (a, b) =>
          order[a.kind] - order[b.kind] || (b.volume || 0) - (a.volume || 0) || (a.gap || 0) - (b.gap || 0),
      )
      return {
        bodies: parts.map(({ id, name }) => ({ id, name })),
        results,
        clearance,
        total: (parts.length * (parts.length - 1)) / 2,
        tested: candidates.length,
      }
    },
  )
}
