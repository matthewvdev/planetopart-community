import type { Feature } from './model.ts'

// A compound is a set of disjoint solids, not a Boolean union. Never group
// intersections, joins, mixed frames or cutters that might touch. This
// keeps the feature order while cutting a large array in one operation.
function radius(f: Feature) {
  if (f.op !== 'cut' || f.shape !== 'circle' || f.mesh || f.revolve || f.draft || f.curveLoop) return 0
  return Math.max(f.w, f.drill && f.drill.style !== 'plain' ? f.drill.head : 0) / 2
}
export function cutGroups(features: Feature[]): Feature[][] {
  const result: Feature[][] = []
  let run: Feature[] = []
  const flush = () => {
    if (run.length >= 6) result.push(run)
    else for (const f of run) result.push([f])
    run = []
  }
  for (const f of features) {
    const r = radius(f)
    if (!r) {
      flush()
      result.push([f])
      continue
    }
    if (
      run.length >= 512 ||
      run.some(
        (g) =>
          (g.plane || 'xy') !== (f.plane || 'xy') ||
          g.body !== f.body ||
          f.after !== g.after ||
          (g.x - f.x) ** 2 + (g.y - f.y) ** 2 <= (radius(g) + r + 0.0001) ** 2,
      )
    )
      flush()
    run.push(f)
  }
  flush()
  return result
}
