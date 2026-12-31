/**
 * SVG files as sketch curves: logos, letters turned into outlines, drawings from Illustrator, Inkscape, Figma or Canva.
 *
 *   const d = readSVG(text)                  everything that is visible in the file, in mm, Y up, centered
 *   const d = readSVG(text, { width: 60 })   the same, 60 mm wide
 *   d.shapes[0].pieces                       lines, arcs, circles, ellipses and Bézier curves
 *   d.sure                                   whether the file says how large it is. If not, ask
 *   d.notes                                  what was left out, to tell the person who opened the file
 *   paint(d, areas(sketch))                  the areas of the sketch that are filled, by color
 *
 * Nothing is traced or cut into short lines. A Bézier curve stays one curve, and what was a circle before a drawing
 * program wrote it down as four Béziers is a circle again. addPieces() in sketch.ts turns the pieces into a sketch, and
 * svgSketches() in svgSketch.ts makes the paths of a design out of them.
 *
 * Pure functions without a browser, so they also run in a worker and in tests. See svgTags.ts for how the text is read.
 */
import {
  boxOf,
  corners,
  cubic,
  mapPart,
  oval,
  piecesOf,
  straight,
  TAU,
  windings,
  type Matrix,
  type Outline,
  type Part,
} from './outlines.ts'
import type { Region } from './regions.ts'
import { add, distance, sub, type Box, type Pt } from './sketchTools.ts'
import type { Piece } from './smooth.ts'
import { each, large, readTags, styler, type Style, type Tag } from './svgTags.ts'

export interface SvgOptions {
  /** mm. How wide or how high all of it should be. Left out, the size the file asks for. */
  width?: number
  height?: number
  /** Put its middle at 0, 0. On unless false: then the lower left corner of the page is there. */
  center?: boolean
  /** Keep page Y down when the working plane itself faces into a solid. */
  intoPage?: boolean
  /** Dots per inch of a file without units. Left out, what the program that wrote it uses. */
  dpi?: number
  /** Keep a plain white rectangle that fills the page. */
  background?: boolean
}
export interface SvgShape {
  /** What the file calls it, if it has a name. Plain text of up to 64 characters. */
  name: string
  pieces: Piece[]
  /** Its color, as #rrggbb. undefined for a shape that is only an outline. */
  fill?: string
  evenOdd: boolean
  stroke?: { color: string; width: number }
  /** Its outlines as corners, to find out what is inside, and the box around them. */
  rings: Pt[][]
  box: Box
}
export interface SvgDrawing {
  shapes: SvgShape[]
  /** mm, measured around the curves. */
  width: number
  height: number
  /** The file gives its size in real units. */
  sure: boolean
  /** What was left out and how often. */
  notes: Map<string, number>
}

// ---------------------------------------------------------------- numbers, colors, places

const NUMBER = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?'
const LENGTH = new RegExp('^\\s*(' + NUMBER + ')\\s*(px|mm|cm|in|pt|pc|q|r?em|ex|%)?\\s*$', 'i')
/** In px, of which an inch has 96. */
const UNITS: Record<string, number> = {
  px: 1,
  mm: 96 / 25.4,
  cm: 960 / 25.4,
  in: 96,
  pt: 4 / 3,
  pc: 16,
  q: 24 / 25.4,
  em: 16,
  rem: 16,
  ex: 8,
}
/** whole: what 100 % are. */
function lengthOf(text: string | undefined, whole: number): number | undefined {
  const m = LENGTH.exec((text ?? '').slice(0, 64))
  if (!m) return
  const unit = m[2]?.toLowerCase() ?? 'px'
  return unit === '%' ? (+m[1] * whole) / 100 : +m[1] * UNITS[unit]
}
const numbers = (text = '') => (text.match(new RegExp(NUMBER, 'g')) ?? []).map(Number)

const NAMES =
  'aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32'
let named: Map<string, string> | undefined
const hex = (list: number[]) =>
  '#' +
  list
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
/** #rrggbb, or undefined when it cannot be seen. */
function colorOf(text: string): string | undefined {
  const s = text.trim().toLowerCase().slice(0, 200),
    other = /^var\(\s*--[\w-]+\s*,(.+)\)$/.exec(s)
  if (other) return colorOf(other[1])
  if (s === 'none' || s === 'transparent') return
  if (s[0] === '#') {
    const d = s.slice(1),
      wide = d.length < 6 ? [...d].map((c) => c + c).join('') : d
    if (!/^[\da-f]{6}([\da-f]{2})?$/.test(wide)) return '#000000'
    return wide.length === 8 && wide.endsWith('00') ? undefined : '#' + wide.slice(0, 6)
  }
  const call = /^(rgb|hsl)a?\((.*)\)$/.exec(s)
  if (call) {
    const list = call[2].split(/[\s,/]+/).filter(Boolean),
      part = (i: number, whole: number) =>
        (parseFloat(list[i]) || 0) * (list[i]?.endsWith('%') ? whole / 100 : 1)
    if (list.length > 3 && part(3, 1) <= 0) return
    if (call[1] === 'rgb') return hex([part(0, 255), part(1, 255), part(2, 255)])
    const [h, sat, l] = [parseFloat(list[0]) || 0, part(1, 1), part(2, 1)],
      a = sat * Math.min(l, 1 - l)
    return hex(
      [0, 8, 4].map((n) => {
        const k = (((n + h / 30) % 12) + 12) % 12
        return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))
      }),
    )
  }
  if (!named) {
    const words = NAMES.split(' ')
    named = new Map(words.flatMap((w, i) => (i % 2 ? [] : [[w, '#' + words[i + 1]]])))
  }
  // A browser paints black where it does not know the word.
  return named.get(s) ?? '#000000'
}

const SAME: Matrix = [1, 0, 0, 1, 0, 0]
const shift = (x = 0, y = 0): Matrix => [1, 0, 0, 1, x, y]
const times = (...list: Matrix[]): Matrix =>
  list.reduce((m, n) => [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ])
const scaleOf = (m: Matrix) => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]))
function readTransform(text = ''): Matrix {
  let m = SAME
  for (const [, kind, inside] of text.slice(0, 10_000).matchAll(/([a-zA-Z]+)\s*\(([^()]*)\)/g)) {
    const v = numbers(inside),
      [a = 0, b, c] = v,
      rad = /rad/.test(inside) ? a : (a * Math.PI) / 180,
      name = kind.toLowerCase()
    if (name === 'matrix' && v.length === 6) m = times(m, v as Matrix)
    else if (name === 'translate') m = times(m, shift(a, b))
    else if (name === 'translatex') m = times(m, shift(a))
    else if (name === 'translatey') m = times(m, shift(0, a))
    else if (name === 'scale') m = times(m, [a, 0, 0, b ?? a, 0, 0])
    else if (name === 'scalex') m = times(m, [a, 0, 0, 1, 0, 0])
    else if (name === 'scaley') m = times(m, [1, 0, 0, a, 0, 0])
    else if (name === 'skewx') m = times(m, [1, 0, Math.tan(rad), 1, 0, 0])
    else if (name === 'skewy') m = times(m, [1, Math.tan(rad), 0, 1, 0, 0])
    else if (name === 'rotate')
      m = times(
        m,
        shift(b, c),
        [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad), 0, 0],
        shift(-(b ?? 0), -(c ?? 0)),
      )
  }
  return m
}

// ---------------------------------------------------------------- outlines

interface Drawn {
  outlines: Outline[]
  /** false when there was a mistake in it. */
  fine: boolean
}
/** The arc command of a path, worked out as the SVG standard says. */
function arcTo(a: Pt, rx: number, ry: number, deg: number, big: boolean, ccw: boolean, b: Pt): Part[] {
  if (a[0] === b[0] && a[1] === b[1]) return []
  rx = Math.abs(rx)
  ry = Math.abs(ry)
  if (!rx || !ry) return [straight(a, b)]
  const [cos, sin] = [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)],
    dx = (a[0] - b[0]) / 2,
    dy = (a[1] - b[1]) / 2,
    x = (cos * dx + sin * dy) / rx,
    y = (cos * dy - sin * dx) / ry,
    // Radii that are too small to reach grow until they do.
    grow = Math.max(1, Math.hypot(x, y))
  rx *= grow
  ry *= grow
  // In units of the radii: both ends on a circle of radius 1, and its middle beside the way between them.
  const [px, py] = [x / grow, y / grow],
    d = px * px + py * py,
    k = d >= 1 ? 0 : Math.sqrt(1 / d - 1) * (big === ccw ? -1 : 1),
    [qx, qy] = [k * py, -k * px],
    c: Pt = [
      cos * qx * rx - sin * qy * ry + (a[0] + b[0]) / 2,
      sin * qx * rx + cos * qy * ry + (a[1] + b[1]) / 2,
    ],
    from = Math.atan2(py - qy, px - qx)
  let sweep = Math.atan2(-py - qy, -px - qx) - from
  if (ccw && sweep <= 0) sweep += TAU
  if (!ccw && sweep >= 0) sweep -= TAU
  return [oval(c, [cos * rx, sin * rx], [-sin * ry, cos * ry], from, from + sweep, a, b)]
}
/** How many numbers each command of a path takes. */
const TAKES: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7 }
/** What a path says. A mistake in it ends the drawing there, as in a browser. */
const maxSegments = 50_000
function readPath(d: string, remaining: number): Drawn {
  const outlines: Outline[] = [],
    letter = /[\s,]*([MmLlHhVvCcSsQqTtAaZz])/y,
    number = new RegExp('[\\s,]*(' + NUMBER + ')', 'y'),
    flag = /[\s,]*([01])/y,
    end = /[\s,]*()$/y
  let i = 0,
    now: Pt = [0, 0],
    begin = now,
    hold: Pt | undefined,
    last = '',
    open: Outline | undefined
  const next = (r: RegExp) => {
    r.lastIndex = i
    const m = r.exec(d)
    if (m) i = r.lastIndex
    return m?.[1]
  }
  const put = (...parts: Part[]) => {
    // Stop as soon as this path would exceed the document budget. An exported
    // drawing can put hundreds of thousands of segments in one element.
    remaining -= parts.length
    if (remaining < 0) throw large()
    if (!open) outlines.push((open = { parts: [], closed: false }))
    open.parts.push(...parts)
  }
  const done = (): Drawn => ({
    outlines: outlines.filter((o) => o.parts.length),
    fine: next(end) !== undefined,
  })
  let command: string | undefined = next(letter)
  if (command?.toUpperCase() !== 'M') return { outlines, fine: /^\s*(none\s*)?$/.test(d) }
  for (;;) {
    const kind: string = command.toUpperCase(),
      small: boolean = command !== kind
    if (kind === 'Z') {
      if (open) {
        if (now[0] !== begin[0] || now[1] !== begin[1]) put(straight(now, begin))
        open.closed = true
      }
      open = undefined
      now = begin
      last = kind
      command = next(letter)
      if (!command) return done()
      continue
    }
    const v: number[] = []
    for (let k = 0; k < TAKES[kind]; k++) {
      const s = next(kind === 'A' && (k === 3 || k === 4) ? flag : number)
      if (s === undefined) return { ...done(), fine: false }
      v.push(+s)
    }
    const at = (k: number): Pt => (small ? [now[0] + v[k], now[1] + v[k + 1]] : [v[k], v[k + 1]]),
      // S and T go on as the curve before them came in.
      on = (kinds: string): Pt =>
        hold && kinds.includes(last) ? [2 * now[0] - hold[0], 2 * now[1] - hold[1]] : now,
      to: Pt =
        kind === 'H'
          ? [v[0] + (small ? now[0] : 0), now[1]]
          : kind === 'V'
            ? [now[0], v[0] + (small ? now[1] : 0)]
            : at(v.length - 2)
    if (kind === 'M') {
      begin = to
      open = undefined
    } else if (kind === 'C' || kind === 'S') {
      const from = kind === 'C' ? at(0) : on('CS')
      hold = at(v.length - 4)
      put(cubic([now, from, hold, to]))
    } else if (kind === 'Q' || kind === 'T') {
      hold = kind === 'Q' ? at(0) : on('QT')
      put(cubic([now, add(now, sub(hold, now), 2 / 3), add(to, sub(hold, to), 2 / 3), to]))
    } else if (kind === 'A') put(...arcTo(now, v[0], v[1], v[2], !!v[3], !!v[4], to))
    else put(straight(now, to))
    now = to
    last = kind
    // More numbers mean the same command again. After a move they are lines.
    const again = next(letter)
    if (again) command = again
    else if (next(end) !== undefined) return done()
    else if (kind === 'M') command = small ? 'l' : 'L'
  }
}
function readShape(tag: Tag, style: Style, [w, h]: Pt, remaining = maxSegments): Drawn {
  const size = Math.hypot(w, h) / Math.SQRT2,
    get = (k: string, whole: number) => lengthOf(style.get(k), whole),
    drawn = (parts: Part[], closed: boolean): Drawn => ({
      outlines: parts.length ? [{ parts, closed }] : [],
      fine: true,
    }),
    sides = (points: Pt[], closed: boolean) =>
      drawn(
        points
          .slice(closed ? 0 : 1)
          .map((p, i) => (closed ? straight(p, points[(i + 1) % points.length]) : straight(points[i], p))),
        closed,
      )
  if (tag.name === 'path')
    return readPath((style.get('d') ?? '').replace(/^path\(\s*["']|["']\s*\)$/g, ''), remaining)
  if (tag.name === 'line')
    return sides(
      [
        [get('x1', w) ?? 0, get('y1', h) ?? 0],
        [get('x2', w) ?? 0, get('y2', h) ?? 0],
      ],
      false,
    )
  if (tag.name === 'polyline' || tag.name === 'polygon') {
    const points: Pt[] = []
    const closed = tag.name === 'polygon'
    const limit = remaining + (closed ? 0 : 1)
    let x: number | undefined
    for (const token of (tag.attrs.get('points') ?? '').matchAll(new RegExp(NUMBER, 'g'))) {
      if (x === undefined) x = +token[0]
      else {
        points.push([x, +token[0]])
        if (points.length > limit && points.length >= 2) throw large()
        x = undefined
      }
    }
    return points.length < 2 ? drawn([], false) : sides(points, closed)
  }
  if (tag.name === 'circle' || tag.name === 'ellipse') {
    const c: Pt = [get('cx', w) ?? 0, get('cy', h) ?? 0],
      round = tag.name === 'circle' ? (get('r', size) ?? 0) : undefined,
      rx = round ?? get('rx', w) ?? get('ry', h) ?? 0,
      ry = round ?? get('ry', h) ?? get('rx', w) ?? 0
    return drawn(rx > 0 && ry > 0 ? [oval(c, [rx, 0], [0, ry])] : [], true)
  }
  const x = get('x', w) ?? 0,
    y = get('y', h) ?? 0,
    [wide, high] = [get('width', w) ?? 0, get('height', h) ?? 0]
  if (!(wide > 0) || !(high > 0)) return drawn([], true)
  // Round corners. One radius stands for both, and none is larger than half the side.
  const rx = Math.min(Math.max(0, get('rx', w) ?? get('ry', h) ?? 0), wide / 2),
    ry = Math.min(Math.max(0, get('ry', h) ?? get('rx', w) ?? 0), high / 2),
    [r, b] = [x + wide, y + high]
  if (!rx || !ry)
    return sides(
      [
        [x, y],
        [r, y],
        [r, b],
        [x, b],
      ],
      true,
    )
  const turns: Part[] = [
    oval([r - rx, y + ry], [0, -ry], [rx, 0], 0, TAU / 4, [r - rx, y], [r, y + ry]),
    oval([r - rx, b - ry], [rx, 0], [0, ry], 0, TAU / 4, [r, b - ry], [r - rx, b]),
    oval([x + rx, b - ry], [0, ry], [-rx, 0], 0, TAU / 4, [x + rx, b], [x, b - ry]),
    oval([x + rx, y + ry], [-rx, 0], [0, -ry], 0, TAU / 4, [x, y + ry], [x + rx, y]),
  ]
  return drawn(
    turns.flatMap((k, i) => [straight(turns[(i + 3) % 4].b, k.a), k]),
    true,
  )
}

// ---------------------------------------------------------------- the file

interface Found {
  name: string
  outlines: Outline[]
  fill?: string
  evenOdd: boolean
  stroke?: { color: string; width: number }
  /** How far its places can be from where they were meant: the last digit in the file, as a length. */
  grain: number
}
/** What draws nothing itself. Definitions are drawn where something uses them. */
const QUIET = new Set(
  (
    'defs style title desc metadata script linearGradient radialGradient pattern clipPath mask marker filter symbol view set ' +
    'animate animateTransform animateMotion solidcolor cursor font font-face color-profile hatch mesh meshgradient'
  ).split(' '),
)
const SHAPES = new Set('path rect circle ellipse line polyline polygon'.split(' '))
/** What cannot be a curve of a sketch, and what to call it. */
const LEFT: Record<string, string> = {
  text: 'Text',
  flowRoot: 'Text',
  image: 'Picture',
  foreignObject: 'Embedded page',
}
const linkOf = (tag: Tag) => (tag.attrs.get('href') ?? tag.attrs.get('xlink:href') ?? '').trim()
const target = (url = '') => /^url\(\s*["']?#([^"')]+)["']?\s*\)/.exec(url.trim().slice(0, 200))?.[1]
const frameOf = (tag: Tag): number[] | undefined => {
  const box = numbers(tag.attrs.get('viewBox')?.slice(0, 200))
  return box.length === 4 && box[2] > 0 && box[3] > 0 ? box : undefined
}
/** How what is inside a frame of this size sits in it. */
function fit(tag: Tag, wide?: number, high?: number): Matrix {
  const box = frameOf(tag)
  if (!box) return SAME
  const [x, y, w, h] = box,
    how = tag.attrs.get('preserveAspectRatio') ?? '',
    sx = (wide ?? 0) / w || (high ?? 0) / h || 1,
    sy = (high ?? 0) / h || sx
  if (/^\s*(defer\s+)?none/.test(how)) return [sx, 0, 0, sy, -x * sx, -y * sy]
  const s = /slice/.test(how) ? Math.max(sx, sy) : Math.min(sx, sy),
    room = (k: string, all: number) =>
      all * (new RegExp(k + 'Min').test(how) ? 0 : new RegExp(k + 'Max').test(how) ? 1 : 0.5)
  return [s, 0, 0, s, room('x', (sx - s) * w) - x * s, room('Y', (sy - s) * h) - y * s]
}
/** The last digit a file writes. Whole numbers are meant as they are, unless there are so many of them that they stand for fractions. */
function grainOf(text: string): number {
  const some = text.slice(0, 20_000),
    digits = Math.max(0, ...(some.match(/\.\d+/g) ?? []).map((s) => s.length - 1))
  return digits ? 10 ** -digits : /\d{4}/.test(some) ? 1 : 0
}
const partsOf = (list: { outlines: Outline[] }[]) => list.flatMap((f) => f.outlines.flatMap((o) => o.parts))

/** Everything visible in the file, in px, Y down. page: how large what is inside of it says it is. */
function collect(root: Tag, page: Pt, notes: Map<string, number>): Found[] {
  const ids = new Map<string, Tag>(),
    styleOf = styler(root),
    found: Found[] = []
  each(root, (t) => {
    const id = t.attrs.get('id')
    if (id && !ids.has(id)) ids.set(id, t)
  })
  let visited = 0,
    count = 0
  const note = (what: string) => {
    notes.set(what, (notes.get(what) ?? 0) + 1)
  }

  function colorIn(style: Style, k: 'fill' | 'stroke', usual: string): string | undefined {
    if (parseFloat(style.get(k + '-opacity') ?? '1') === 0) return
    const value = style.get(k) ?? usual,
      id = target(value)
    if (!id) return colorOf(/^currentcolor$/i.test(value) ? (style.get('color') ?? 'black') : value)
    // A gradient stands for the color in the middle of it. Its colors may be kept in another gradient.
    let from = ids.get(id)
    for (let n = 0; from && n < 5 && !from.kids.some((s) => s.name === 'stop'); n++)
      from = ids.get(linkOf(from).slice(1))
    const stops = (from?.kids ?? []).flatMap((s) =>
      s.name === 'stop' ? (colorOf(styleOf(s, new Map()).get('stop-color') ?? 'black') ?? []) : [],
    )
    if (stops.length) return stops[stops.length >> 1]
    const other = value.slice(value.indexOf(')') + 1).trim()
    return other ? colorOf(other) : ids.has(id) ? '#808080' : undefined
  }
  function shape(tag: Tag, style: Style, m: Matrix, page: Pt) {
    if (/^(hidden|collapse)$/.test(style.get('visibility') ?? '')) return
    const fill = tag.name === 'line' ? undefined : colorIn(style, 'fill', 'black'),
      width = lengthOf(style.get('stroke-width'), Math.hypot(...page) / Math.SQRT2) ?? 1,
      color = width > 0 ? colorIn(style, 'stroke', 'none') : undefined
    if (!fill && !color) return
    const { outlines, fine } = readShape(tag, style, page, maxSegments - count)
    if (!fine) note('Damaged path')
    for (const outline of outlines) count += outline.parts.length
    if (count > maxSegments) throw large()
    const moved = outlines
      .map((o) => ({ ...o, parts: o.parts.map((p) => mapPart(p, m)) }))
      .filter((o) => boxOf(o.parts).every((n) => Math.abs(n) < 1e9))
    if (!moved.length) return
    const name = ['inkscape:label', 'data-name', 'id'].map((k) => tag.attrs.get(k)).find(Boolean) ?? ''
    found.push({
      name: name.replace(/\s+/g, ' ').trim().slice(0, 64),
      outlines: moved,
      fill,
      evenOdd: style.get('fill-rule') === 'evenodd',
      stroke: color ? { color, width: width * scaleOf(m) } : undefined,
      grain:
        grainOf(tag.name === 'path' ? (style.get('d') ?? '') : (tag.attrs.get('points') ?? '')) * scaleOf(m),
    })
  }
  /** Clipping only matters when something sticks out of a plain frame. */
  function clipped(by: Tag, m: Matrix, page: Pt, from: number): boolean {
    const kids = by.kids.filter((k) => SHAPES.has(k.name))
    if (by.attrs.get('clipPathUnits') === 'objectBoundingBox' || kids.length !== 1) return true
    const parts = partsOf([readShape(kids[0], styleOf(kids[0], new Map()), page)])
    if (parts.length !== 4 || parts.some((p) => p.kind !== 'line')) return true
    const at = times(
        m,
        readTransform(by.attrs.get('transform')),
        readTransform(kids[0].attrs.get('transform')),
      ),
      [a, b, c, d] = boxOf(parts.map((p) => mapPart(p, at))),
      [e, f, g, h] = boxOf(partsOf(found.slice(from))),
      spare = 1e-3 * Math.max(c - a, d - b)
    return e < a - spare || f < b - spare || g > c + spare || h > d + spare
  }
  /** as: the size a copy of a symbol asks for. inside: the copies this one is in, so that none can hold itself. */
  function walk(
    tag: Tag,
    given: Style,
    m: Matrix,
    page: Pt,
    inside: Tag[],
    as?: { wide?: string; high?: string },
  ): void {
    if (++visited > 100_000) throw large()
    if (LEFT[tag.name]) return note(LEFT[tag.name])
    if (QUIET.has(tag.name) && !(as && tag.name === 'symbol')) return
    const style = styleOf(tag, given),
      from = found.length
    if (style.get('display') === 'none' || parseFloat(style.get('opacity') ?? '1') === 0) return
    const has = (k: string) => (style.get(k) ?? 'none') !== 'none',
      place = shift(lengthOf(tag.attrs.get('x'), page[0]), lengthOf(tag.attrs.get('y'), page[1]))
    if (has('mask')) note('Mask')
    if (['marker', 'marker-start', 'marker-mid', 'marker-end'].some(has)) note('Arrowhead or marker')
    let at = times(m, readTransform(style.get('transform')))
    if (SHAPES.has(tag.name)) shape(tag, style, at, page)
    else if (tag === root || tag.name === 'g' || tag.name === 'a')
      for (const k of tag.kids) walk(k, style, at, page, inside)
    else if (tag.name === 'switch') {
      const k = tag.kids.find(
        (k) =>
          k.name !== 'foreignObject' &&
          !k.attrs.has('requiredExtensions') &&
          !/^(?!en)\w/.test(k.attrs.get('systemLanguage') ?? ''),
      )
      if (k) walk(k, style, at, page, inside)
    } else if (tag.name === 'svg' || tag.name === 'symbol') {
      const wide = lengthOf(as?.wide ?? tag.attrs.get('width'), page[0]) ?? page[0],
        high = lengthOf(as?.high ?? tag.attrs.get('height'), page[1]) ?? page[1],
        box = frameOf(tag)
      at = times(at, tag.name === 'svg' ? place : SAME, fit(tag, wide, high))
      for (const k of tag.kids) walk(k, style, at, box ? [box[2], box[3]] : [wide, high], inside)
    } else if (tag.name === 'use') {
      const link = linkOf(tag),
        to = link[0] === '#' ? ids.get(link.slice(1)) : undefined
      if (!to) note(link && link[0] !== '#' ? 'Link to another file' : 'Missing copy')
      else if (!inside.includes(to) && inside.length < 20)
        walk(to, style, times(at, place), page, [...inside, to], {
          wide: tag.attrs.get('width'),
          high: tag.attrs.get('height'),
        })
    }
    const by = ids.get(target(style.get('clip-path')) ?? '')
    if (by && found.length > from && clipped(by, at, page, from)) note('Clipping')
  }
  walk(root, new Map(), SAME, page, [])
  return found
}
/** Dots per inch of a file that has no units. */
function dotsOf(root: Tag, comments: string): number {
  // Illustrator draws in points. What it exports for the web says so only by the names it uses.
  if (
    /Adobe Illustrator|SVG Export Plug-In/i.test(comments) ||
    root.attrs.has('data-name') ||
    root.attrs.has('xmlns:i')
  )
    return 72
  const inkscape = /^0\.(\d+)/.exec(root.attrs.get('inkscape:version') ?? '')
  return inkscape && +inkscape[1] < 92 ? 90 : 96
}
/** Whether this is a plain white rectangle as large as the page: the paper, not a part of the drawing. */
function isPaper({ outlines, fill, stroke }: Found, [x, y, w, h]: number[]): boolean {
  const parts = partsOf([{ outlines }]),
    [a, b, c, d] = boxOf(parts)
  if (
    fill !== '#ffffff' ||
    stroke ||
    parts.length > 5 ||
    a > x + 0.01 * w ||
    b > y + 0.01 * h ||
    c < x + 0.99 * w ||
    d < y + 0.99 * h
  )
    return false
  return parts.every(
    (p) => p.kind === 'line' && (Math.abs(p.a[0] - p.b[0]) < 1e-6 * w || Math.abs(p.a[1] - p.b[1]) < 1e-6 * h),
  )
}
const meets = (a: Box, b: number[]) =>
  a[0] <= b[0] + b[2] && a[2] >= b[0] && a[1] <= b[1] + b[3] && a[3] >= b[1]

export function readSVG(text: string, options: SvgOptions = {}): SvgDrawing {
  const { root, comments } = readTags(text)
  if (root.name !== 'svg') throw Error('This is not an SVG drawing.')
  const notes = new Map<string, number>(),
    dpi = options.dpi ?? dotsOf(root, comments),
    // Its size in mm, where it has one. A share of something else is none.
    asked = ['width', 'height'].map((k) => {
      const text = root.attrs.get(k) ?? '',
        px = /%/.test(text) ? undefined : lengthOf(text, 0),
        real = /(mm|cm|in|pt|pc|q)\s*$/i.test(text)
      return { real, mm: px && px > 0 ? (px * 25.4) / (real ? 96 : dpi) : undefined }
    }),
    [wide, high] = asked.map((a) => a.mm),
    box = frameOf(root),
    page = box ?? [
      0,
      0,
      lengthOf(root.attrs.get('width'), 300) || 300,
      lengthOf(root.attrs.get('height'), 150) || 150,
    ],
    // From px of the page to mm, still Y down.
    dot = 25.4 / dpi,
    base: Matrix = box
      ? wide || high
        ? fit(root, wide, high)
        : [dot, 0, 0, dot, -box[0] * dot, -box[1] * dot]
      : [dot, 0, 0, dot, 0, 0]
  let found = collect(root, [page[2], page[3]], notes)
  if (!options.background && found.length > 1 && isPaper(found[0], page)) {
    found = found.slice(1)
    notes.set('White background', 1)
  }
  // What lies completely beside the page is not in the picture.
  const on = found.filter((f) => meets(boxOf(partsOf([f])), page))
  if (on.length && on.length < found.length) {
    notes.set('Outside the page', found.length - on.length)
    found = on
  }
  const parts = partsOf(found)
  if (!parts.length) {
    if (notes.has('Text'))
      throw Error(
        'This SVG file only has text. Turn it into outlines in the program it comes from, then save it again.',
      )
    if (notes.has('Picture'))
      throw Error('This SVG file only holds a picture. Only drawn outlines can become a sketch.')
    throw Error('There is nothing visible in this SVG file.')
  }
  const all = boxOf(parts.map((p) => mapPart(p, base))),
    [w, h] = [all[2] - all[0], all[3] - all[1]],
    k = options.width && w > 0 ? options.width / w : options.height && h > 0 ? options.height / h : 1
  if (!(Math.max(w, h) * k > 0.01)) throw Error('This drawing is too small. Choose a larger size.')
  if (Math.max(w, h) * k > 10_000) throw Error('This drawing is larger than 10 meters. Choose a smaller size.')
  const [x, y] =
      options.center === false
        ? [0, high ?? (box ? page[3] * base[3] : all[3])]
        : [(all[0] + all[2]) / 2, (all[1] + all[3]) / 2],
    vertical = options.intoPage ? k : -k,
    place = times([k, 0, 0, vertical, -x * k, -y * vertical], base),
    scale = scaleOf(place)
  const shapes = found.flatMap((f): SvgShape[] => {
    const outlines = f.outlines.map((o) => {
      const parts = o.parts.map((p) => mapPart(p, place)),
        [a, b] = [parts[0].a, parts.at(-1)!.b]
      // A filled shape is closed even where its outline is not.
      return f.fill && !o.closed && distance(a, b) > 0
        ? { closed: true, parts: [...parts, straight(b, a)] }
        : { closed: o.closed || (parts.length > 1 && distance(a, b) < 1e-9), parts }
    })
    const pieces = outlines.flatMap((o) => piecesOf(o, f.grain * scale))
    if (!pieces.length) return []
    return [
      {
        name: f.name,
        pieces,
        fill: f.fill,
        evenOdd: f.evenOdd,
        stroke: f.stroke && { color: f.stroke.color, width: f.stroke.width * scale },
        rings: f.fill ? outlines.map((o) => o.parts.flatMap(corners)) : [],
        box: boxOf(partsOf([{ outlines }])),
      },
    ]
  })
  return {
    shapes,
    width: w * k,
    height: h * k,
    sure: options.dpi !== undefined || asked.some((a) => a.real),
    notes,
  }
}

// ---------------------------------------------------------------- what is filled

/** The color at a place, seen from above. undefined where nothing is painted. */
export function colorAt({ shapes }: Pick<SvgDrawing, 'shapes'>, p: Pt): string | undefined {
  for (let i = shapes.length - 1; i >= 0; i--) {
    const { fill, box, rings, evenOdd } = shapes[i]
    if (!fill || p[0] < box[0] || p[0] > box[2] || p[1] < box[1] || p[1] > box[3]) continue
    const n = windings(rings, p)
    if (evenOdd ? n % 2 : n) return fill
  }
}
export interface Painted {
  color: string
  areas: Region[]
  /** mm² */
  size: number
}
/** The areas of a sketch that the file fills, by color, the largest color first. What it leaves empty is not in it. */
export function paint(d: Pick<SvgDrawing, 'shapes'>, areas: Region[]): Painted[] {
  const colors = new Map<string, Painted>()
  for (const r of areas) {
    const color = colorAt(d, r.inside)
    if (!color) continue
    const own = colors.get(color) ?? { color, areas: [], size: 0 }
    own.areas.push(r)
    own.size += r.area
    colors.set(color, own)
  }
  return [...colors.values()].sort((a, b) => b.size - a.size)
}
