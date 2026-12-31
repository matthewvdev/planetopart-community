import { recordLayer } from '../sculpt/layers.ts'
import type { Feature } from '../model.ts'
import type { Vec3 } from '../measurements.ts'
import { SculptBrush } from '../sculpt/brush.ts'
import { formFeature, newForm, seed } from '../sculpt/surface.ts'
import { strokeGroups, type SoftShape, type Stroke } from './recipe.ts'

// Direction is stable across changes in seed dimensions and resolution. Pick
// the surface vertex whose radius most closely matches it after each mark.
export function sculptedBody(f: Feature, form: SoftShape, strokes?: Stroke[]) {
  if (!strokes?.length) return formFeature(f, form)
  const surface = seed(form, [f.w, f.d, f.h])
  const brush = new SculptBrush(surface)
  const p = surface.positions
  // Reserve a fresh layer for hand edits. Longer recipes keep their first
  // groups separate and share a final layer for the remaining marks.
  const names = new Map(strokeGroups(strokes).map((g) => [g.end, g.name]))
  let group = p.slice()
  for (const [
    index,
    {
      mode,
      direction: [u, v, w],
      strength = 0.5,
      mirror = 'off',
      radius,
      repeat = 1,
      delta,
    },
  ] of strokes.entries()) {
    for (let i = 0; i < repeat; i++) {
      let k = 0,
        score = -Infinity
      for (let j = 0; j < p.length; j += 3) {
        const x = p[j],
          y = p[j + 1],
          z = p[j + 2]
        const dot = (x * u + y * v + z * w) / Math.hypot(x, y, z)
        if (dot > score) {
          score = dot
          k = j
        }
      }
      const triple = (a: Float32Array): Vec3 => [a[k], a[k + 1], a[k + 2]]
      brush.stamp(
        { mode, strength, mirror, radius },
        { point: triple(p), normal: triple(brush.normals), delta, pressure: 1 },
      )
    }
    const label = names.get(index)
    if (label) {
      recordLayer(surface, group, label)
      group = p.slice()
    }
  }
  if (surface.layers) surface.layers = { ...surface.layers, active: -1 }
  return newForm(f.name, f.color, surface, [f.x, f.y, f.z + f.h / 2], f)
}
