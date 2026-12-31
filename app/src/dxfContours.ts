import { degrees, wholeOval, type OutlineEdge } from './outlineGeometry.ts'
import { distance, sub, type Pt } from './sketchTools.ts'
type Write = (...tags: (number | string)[]) => void
const turn = (a: number) => ((a % 360) + 360) % 360
// Mixed loops with ellipses use explicit, connected entities. A lightweight
// polyline bulge would silently change each ellipse into circular arcs.
export function writeContour(
  edges: OutlineEdge[],
  [x, y]: Pt,
  layer: string,
  handle: () => string,
  add: Write,
) {
  for (const c of edges) {
    add(0, c.kind.toUpperCase(), 5, handle(), 100, 'AcDbEntity', 8, layer)
    if (c.kind === 'line') {
      add(100, 'AcDbLine', 10, x + c.a[0], 20, y + c.a[1], 30, 0, 11, x + c.b[0], 21, y + c.b[1], 31, 0)
    } else if (c.kind === 'ellipse') {
      const [u, v] = sub(c.tip, c.c)
      const first = c.start + Math.min(c.sweep, 0)
      const t = wholeOval(c) ? 0 : turn(first) * degrees
      const last = wholeOval(c) ? 2 * Math.PI : turn(first + Math.abs(c.sweep)) * degrees
      add(
        100,
        'AcDbEllipse',
        10,
        x + c.c[0],
        20,
        y + c.c[1],
        30,
        0,
        11,
        u,
        21,
        v,
        31,
        0,
        210,
        0,
        220,
        0,
        230,
        1,
        40,
        c.other / distance(c.tip, c.c),
        41,
        t,
        42,
        last,
      )
    } else {
      add(100, 'AcDbCircle', 10, x + c.c[0], 20, y + c.c[1], 30, 0, 40, c.r)
      if (c.kind === 'arc') {
        const first = c.start + Math.min(c.sweep, 0)
        add(100, 'AcDbArc', 50, turn(first), 51, turn(first + Math.abs(c.sweep)))
      }
    }
  }
}
