import { textOf } from './lettering.ts'
import { ownerOf } from './smooth.ts'
import { textAt } from './sketch.ts'
import { isGuide, type WireSketch } from './pathTypes.ts'
import { findRegions, type Region } from './regions.ts'

// Drawing, picking and extrusion must agree on which loops are real profiles.
// Sketches are immutable. Hovering is common enough to make recomputing all
// intersections on each pointer movement prohibitively expensive.
const cache = new WeakMap<WireSketch, Region[]>()
export function closedAreas(s: WireSketch) {
  let areas = cache.get(s)
  if (!areas) {
    areas = findRegions(s.curves.filter((curve) => !isGuide(s, curve)))
    // Enclosed counters in lettering, such as the center of O, remain
    // openings. Keep hand-drawn nested loops separately selectable.
    if (s.sketch && Object.values(s.sketch.curves).some((c) => c.kind === 'text')) {
      areas = areas.filter(
        (a) => a.outer.some((c) => textOf(c.id) === ownerOf(c.id)) || !!textAt(s.sketch!, a.inside),
      )
    }
    cache.set(s, areas)
  }
  return areas
}
