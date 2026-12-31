import { arc, circle, line, angleOf, distance, type Pt, type Curve, type Line } from './sketchTools.ts'
import { isGuide, LIMIT, names, validCurve, type WireSketch } from './pathTypes.ts'
import { inChain } from './smooth.ts'
import { textOf } from './lettering.ts'
export type RepeatMode = 'grid' | 'polar' | 'mirror'
export type Repeat = {
  mode: RepeatMode
  cols: number
  rows: number
  dx: number
  dy: number
  count: number
  degrees: number
  x: number
  y: number
  axis: string
  each: boolean
}
export const initialRepeat = (each: boolean): Repeat => ({
  mode: 'grid',
  cols: 2,
  rows: 1,
  dx: 20,
  dy: 20,
  count: 6,
  degrees: 360,
  x: 0,
  y: 0,
  axis: 'vertical',
  each,
})
function transform(curves: Curve[], point: (p: Pt) => Pt, angle: number, reflect = false) {
  return curves.map((c): Curve => {
    // The arcs of a spline keep their names, so that a copy is drawn in one stroke.
    const id = inChain(c.id) ? c.id : undefined
    return c.kind === 'line'
      ? line(point(c.a), point(c.b), id)
      : c.kind === 'circle'
        ? circle(point(c.c), c.r, id)
        : arc(point(c.c), c.r, reflect ? angle - c.start : c.start + angle, reflect ? -c.sweep : c.sweep, id)
  })
}
/** Where the points of each copy go. A mirrored copy also turns over. */
export type Place = { at: (p: Pt) => Pt; flip: boolean }
export type RepeatPreview = {
  copies: Curve[]
  /** The curves that are copied, and where to: for making the copies in the sketch. */
  ids: string[]
  places: Place[]
  axis?: Line
  center?: Pt
  error?: string
}
const error = (error: string): RepeatPreview => ({ copies: [], ids: [], places: [], error })
export function repeatCurves(s: WireSketch, picked: string[], r: Repeat): RepeatPreview {
  const ids = new Set(r.each ? s.curves.map((c) => textOf(c.id)) : picked)
  const src = s.curves.filter(
    (c) => ids.has(textOf(c.id)) && !isGuide(s, c) && !(r.mode === 'mirror' && r.axis === c.id),
  )
  const center: Pt = [r.x, r.y]
  if (!src.length) return error('Choose at least one drawing curve. Guides are excluded.')
  if (![r.cols, r.rows, r.count].every((n) => Number.isInteger(n) && n >= 1 && n <= 128))
    return error('Use whole counts between 1 and 128.')
  const total = r.mode === 'grid' ? r.cols * r.rows : r.mode === 'polar' ? r.count : 2
  if (total < 2) return error('Increase the count to add copies.')
  const room = LIMIT - names(s.curves).size
  if (names(src).size * (total - 1) > room)
    return error('Too many copies. This path has room for ' + room + ' more curves.')
  const copies: Curve[] = [],
    places: Place[] = []
  const put = (at: (p: Pt) => Pt, angle: number, flip = false) => {
    copies.push(...transform(src, at, angle, flip))
    places.push({ at, flip })
  }
  let axis: Line | undefined
  if (r.mode === 'grid') {
    if ((r.cols > 1 && !r.dx) || (r.rows > 1 && !r.dy))
      return error('Use a nonzero spacing where the count is above one.')
    for (let i = 0; i < r.rows; i++) {
      for (let j = 0; j < r.cols; j++) {
        if (!i && !j) continue
        put(([x, y]) => [x + r.dx * j, y + r.dy * i], 0)
      }
    }
  } else if (r.mode === 'polar') {
    if (!r.degrees || Math.abs(r.degrees) > 360)
      return error('Use an angle between −360° and 360°, excluding zero.')
    const step = r.degrees / (Math.abs(r.degrees) === 360 ? total : total - 1)
    for (let i = 1; i < total; i++) {
      const rad = (step * i * Math.PI) / 180,
        c = Math.cos(rad),
        s = Math.sin(rad)
      put(([x, y]) => [r.x + c * (x - r.x) - s * (y - r.y), r.y + s * (x - r.x) + c * (y - r.y)], step * i)
    }
  } else {
    const ref = s.curves.find((c) => c.id === r.axis)
    axis =
      r.axis === 'horizontal'
        ? line([-10000, r.y], [10000, r.y])
        : r.axis === 'vertical'
          ? line([r.x, -10000], [r.x, 10000])
          : ref?.kind === 'line'
            ? ref
            : undefined
    if (!axis) return error('Choose a mirror axis.')
    const { a, b } = axis
    const len = distance(a, b),
      u = (b[0] - a[0]) / len,
      v = (b[1] - a[1]) / len
    put(
      ([x, y]) => {
        const d = (x - a[0]) * v - (y - a[1]) * u
        return [x - 2 * d * v, y + 2 * d * u]
      },
      2 * angleOf([u, v]),
      true,
    )
  }
  if (!copies.every(validCurve)) return error('Move the copies closer to the origin.')
  return { copies, ids: [...names(src)], places, axis, center: r.mode === 'polar' ? center : undefined }
}
