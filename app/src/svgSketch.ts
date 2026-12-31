/**
 * An SVG drawing as the paths of a design, and which of their areas the file fills.
 *
 *   const d = readSVG(text, { width: 60 })
 *   for (const { path, painted } of svgSketches(d, 'Logo')) ...
 *   painted[0]                       { color: '#1a73e8', picks, size }, the largest color first
 *   profiles(path.sketch, picks)     Feature fields for those areas, as for areas picked by hand
 */
import { LIMIT, validSketch, type WireSketch } from './pathTypes.ts'
import { addPieces, areas, curves, newSketch, pickOf, type Pick } from './sketch.ts'
import { paint, type SvgShape } from './svg.ts'
import { uid } from './model.ts'

export interface SvgPath {
  path: WireSketch
  painted: { color: string; picks: Pick[]; size: number }[]
}
/** Shapes that lie on each other belong in one sketch, or a hole would be in another one than what it is in. */
function heaps(shapes: SvgShape[]): SvgShape[][] {
  const home = shapes.map((_, i) => i),
    find = (i: number): number => {
      while (home[i] !== i) i = home[i] = home[home[i]]
      return i
    }
  shapes.forEach(({ box: a }, i) => {
    for (let j = 0; j < i; j++) {
      const { box: b } = shapes[j]
      if (a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]) home[find(i)] = find(j)
    }
  })
  const list = new Map<number, SvgShape[]>()
  shapes.forEach((s, i) => list.set(find(i), [...(list.get(find(i)) ?? []), s]))
  return [...list.values()]
}
const size = (shapes: SvgShape[]) => shapes.reduce((n, s) => n + s.pieces.length, 0)

/** One path, or several when the drawing has more curves than a sketch can hold. */
export function svgSketches(d: { shapes: SvgShape[] }, name = 'Drawing'): SvgPath[] {
  const groups: SvgShape[][] = []
  for (const heap of size(d.shapes) > LIMIT ? heaps(d.shapes) : [d.shapes]) {
    if (size(heap) > LIMIT)
      throw Error(
        `This drawing has ${size(heap)} curves that belong together. A sketch holds up to ${LIMIT}. Simplify it in the program it comes from.`,
      )
    const room = groups.find((g) => size(g) + size(heap) <= LIMIT)
    if (room) room.push(...heap)
    else groups.push([...heap])
  }
  return groups.map((shapes, i) => {
    const sketch = addPieces(
        newSketch(),
        shapes.flatMap((s) => s.pieces),
        { rules: false },
      ),
      path: WireSketch = {
        id: uid(),
        name: (groups.length > 1 ? `${name.slice(0, 40)} ${i + 1}` : name.slice(0, 48)) || 'Drawing',
        hidden: false,
        plane: 'xy',
        level: 0,
        curves: curves(sketch),
        guides: [],
        sketch,
      }
    if (!path.curves.length || !validSketch(path))
      throw Error('This drawing cannot be used as a sketch. Try another size.')
    return {
      path,
      painted: paint({ shapes }, areas(sketch)).map((k) => ({
        color: k.color,
        picks: k.areas.map(pickOf),
        size: k.size,
      })),
    }
  })
}
