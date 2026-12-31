/**
 * A traced picture as the path of a design, and which of its areas have which color. The same result as svgSketches() gives for
 * an SVG file, so that whatever handles one can handle the other.
 *
 *   const d = tracePicture(pixels, { width: 60 })
 *   const [{ path, painted }] = pictureSketches(d, 'Logo')
 */
import { uid } from './model.ts'
import { validSketch, type WireSketch } from './pathTypes.ts'
import { addPieces, areas, curves, newSketch, pickOf } from './sketch.ts'
import type { SvgPath } from './svgSketch.ts'
import type { TracedPicture } from './trace.ts'

export function pictureSketches(d: Pick<TracedPicture, 'pieces' | 'colorAt'>, name = 'Picture'): SvgPath[] {
  const sketch = addPieces(newSketch(), d.pieces, { rules: false }),
    path: WireSketch = {
      id: uid(),
      name: name.slice(0, 48) || 'Picture',
      hidden: false,
      plane: 'xy',
      level: 0,
      curves: curves(sketch),
      guides: [],
      sketch,
    }
  if (!path.curves.length || !validSketch(path))
    throw Error('This picture cannot be used as a sketch. Try another size.')
  const colors = new Map<string, SvgPath['painted'][number]>()
  for (const area of areas(sketch)) {
    const color = d.colorAt(area.inside)
    if (!color) continue
    const own = colors.get(color) ?? { color, picks: [], size: 0 }
    own.picks.push(pickOf(area))
    own.size += area.area
    colors.set(color, own)
  }
  return [{ path, painted: [...colors.values()].sort((a, b) => b.size - a.size) }]
}
