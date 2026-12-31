import { Page, ink, accent, slate, pale, white, textWidth } from './vectorPage.ts'
import { distance, type Pt } from './sketchTools.ts'
import type { ViewName, ViewGeometry, DrawingRing, Stroke } from './orthographic.ts'

export const papers = { A4: [297, 210], A3: [420, 297], Letter: [279.4, 215.9] } as const
export type SheetOptions = {
  title: string
  number: string
  revision: string
  note: string
  paper: keyof typeof papers
  unit: 'mm' | 'in'
  scale: number
  hidden: boolean
  centers: boolean
  dimensions: boolean
}
export const sheetDefaults = (title: string): SheetOptions => ({
  title,
  number: '001',
  revision: 'A',
  note: '',
  paper: 'A4',
  unit: 'mm',
  scale: 0,
  hidden: true,
  centers: true,
  dimensions: true,
})
export type Projection = ViewGeometry & {
  showHidden: boolean
  at: Pt
  scale: number
  toPaper: (p: Pt) => Pt
  box: [number, number, number, number]
}
export type Mark = { view: ViewName; a: Pt; b: Pt; pos: Pt; axis: 'x' | 'y' | 'aligned' | 'diameter' }
export const ratios = [
  5,
  2,
  1,
  1 / 1.5,
  0.5,
  0.4,
  0.25,
  0.2,
  0.1,
  0.05,
  0.02,
  0.01,
  0.005,
  0.002,
  0.001,
  0.0005,
  0.0002,
  0.0001,
]
export const ratioLabel = (k: number) =>
  k >= 1 ? Number(k.toFixed(3)) + ' : 1' : '1 : ' + Number((1 / k).toFixed(3))
const arrow = (p: Page, tip: Pt, d: Pt, color: string) => {
  const [x, y] = tip,
    [u, v] = d
  p.path(
    [tip, [x + u * 2.5 + v * 0.44, y + v * 2.5 - u * 0.44], [x + u * 2.5 - v * 0.44, y + v * 2.5 + u * 0.44]],
    color,
    0.12,
    [],
    color,
  )
}
const label = (value: number, o: SheetOptions) =>
  String(+(value / (o.unit === 'mm' ? 1 : 25.4)).toFixed(o.unit === 'mm' ? 3 : 4))

function dim(
  p: Page,
  a: Pt,
  b: Pt,
  place: Pt,
  axis: Mark['axis'],
  value: number,
  settings: SheetOptions,
  color = accent,
) {
  const len = distance(a, b)
  if (len < 0.0001) return
  let u = axis === 'x' ? 1 : axis === 'y' ? 0 : (b[0] - a[0]) / len
  let v = axis === 'x' ? 0 : axis === 'y' ? -1 : (b[1] - a[1]) / len
  if (u < -0.00001 || (Math.abs(u) < 0.00001 && v > 0)) {
    u = -u
    v = -v
  }
  const left: Pt = [-v, u]
  const shift = (q: Pt, s: number, t: number): Pt => [q[0] + s * u - t * v, q[1] + s * v + t * u]
  const project = (point: Pt) => {
    const off = axis === 'diameter' ? 0 : (place[0] - point[0]) * left[0] + (place[1] - point[1]) * left[1]
    const end = shift(point, 0, off)
    if (Math.abs(off) > 1)
      p.line(shift(point, 0, Math.sign(off) * 0.7), shift(end, 0, Math.sign(off) * 1.6), color, 0.16)
    return end
  }
  const points = [project(a), project(b)].sort((A, B) => (A[0] - B[0]) * u + (A[1] - B[1]) * v)
  const [a0, b0] = points
  const gap = distance(a0, b0)
  if (gap < 1e-6) return
  const short = gap < 7
  const text = (axis === 'diameter' ? 'Ø' : '') + label(value, settings)
  const width = textWidth(text, true) * 3 + 2.1
  const outside = width + 6 > gap || axis === 'diameter'
  const tail = outside ? width + 3 : 0
  const before = (place[0] - a0[0]) * u + (place[1] - a0[1]) * v < gap / 2
  const pad = short ? 4.2 : 0
  const sign = short ? -1 : 1
  p.line(shift(a0, -pad - (before ? tail : 0), 0), shift(b0, pad + (before ? 0 : tail), 0), color, 0.18)
  arrow(p, a0, [u * sign, v * sign], color)
  arrow(p, b0, [-u * sign, -v * sign], color)
  const center = shift(a0, outside ? (before ? -pad - tail / 2 : gap + pad + tail / 2) : gap / 2, -2.15)
  const corners = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ].map(([x, y]) => shift(center, (x * width) / 2, y * 1.75))
  p.path(corners, white, 0.05, [], white)
  p.text(shift(center, 0, 1), text, 3, 'middle', color, true, (Math.atan2(v, u) * 180) / Math.PI)
}

export function sheetLayout(views: ViewGeometry[], options: SheetOptions) {
  const [w, h] = papers[options.paper]
  const [top, front, right, iso] = views
  const x = 11,
    y = 12,
    bottom = h - 38
  const cw = (w - 2 * x) / 2,
    area = bottom - y
  const cap = Math.min(
    (cw - 19) / Math.max(top.size[0], right.size[0]),
    (area - 40) / (top.size[1] + front.size[1]),
    (area * 0.66 - 19) / Math.max(top.size[1], front.size[1]),
  )
  const k = options.scale || ratios.find((v) => v <= cap + 1e-7) || cap
  if (k > cap + 0.00005) throw Error('That scale exceeds the sheet. Try Auto or use a larger sheet.')
  const topH = area / 2 + ((top.size[1] - front.size[1]) * k) / 2
  const cx = x + cw / 2,
    rx = cx + cw
  const items: Projection[] = []
  for (const view of views) {
    const upper = view === top || view === iso
    const height = upper ? topH : area - topH
    const x0 = view === top || view === front ? cx : rx,
      y0 = upper ? y : y + topH
    const scale = view === iso ? Math.min(k, (cw - 14) / view.size[0], (height - 14) / view.size[1]) : k
    const at: Pt = [x0, y0 + height / 2 - 3]
    const toPaper = ([a, b]: Pt): Pt => [
      at[0] + scale * (a - view.center[0]),
      at[1] - scale * (b - view.center[1]),
    ]
    items.push({ ...view, showHidden: options.hidden, at, scale, toPaper, box: [x0 - cw / 2, y0, cw, height] })
  }
  return { w, h, k, items, bottom }
}

export function markValue(m: Mark) {
  return m.axis === 'x'
    ? Math.abs(m.b[0] - m.a[0])
    : m.axis === 'y'
      ? Math.abs(m.b[1] - m.a[1])
      : distance(m.a, m.b)
}

export function makeSheet(views: ViewGeometry[], o: SheetOptions, marks: Mark[] = []) {
  const layout = sheetLayout(views, o)
  const { w, h, k, items, bottom } = layout
  // Keep export, preview and the annotation list on the same set of references.
  const live: Mark[] = [],
    suppressed: Mark[] = []
  for (const m of marks) {
    const view = items.find((v) => v.name === m.view)
    if (!view) continue
    if (validMark(view, m)) live.push(m)
    else if (!o.hidden && validMark(view, m, true)) suppressed.push(m)
  }
  const p = new Page(w, h)
  p.box(0, 0, w, h, white, 0.01, white)
  p.box(8, 8, w - 16, h - 16, ink, 0.38)
  // Drawing zones correspond to the same labels at opposite edges.
  for (let i = 1; i < 6; i++) {
    const x = 8 + (i * (w - 16)) / 6
    p.line([x, 8], [x, 10], slate, 0.18)
    p.line([x, h - 8], [x, h - 6], slate, 0.18)
  }
  for (let i = 0; i < 6; i++) {
    const x = 8 + ((i + 0.5) * (w - 16)) / 6
    for (const y of [6, h - 3.8]) p.text([x, y], String(i + 1), 2.25, 'middle', slate)
  }
  for (let i = 0; i < 4; i++) {
    const y = 8 + ((i + 0.5) * (h - 16)) / 4
    for (const x of [4.2, w - 4.2]) p.text([x, y + 1], String.fromCharCode(65 + i), 2.25, 'middle', slate)
    if (i) {
      for (const x of [8, w - 10]) p.line([x, y - (h - 16) / 8], [x + 2, y - (h - 16) / 8], slate, 0.18)
    }
  }
  for (const v of items) {
    const at = v.toPaper
    const [x, y, cw, ch] = v.box
    if (o.hidden) for (const [a, b] of v.hidden) p.line(at(a), at(b), slate, 0.17, [2.4, 1.25])
    for (const [a, b] of v.lines) p.line(at(a), at(b), ink, v.name === 'iso' ? 0.26 : 0.34)
    if (o.centers) {
      const seen = new Set<string>()
      for (const { c, r } of v.rings.filter((r) => o.hidden || r.visible.length).sort((a, b) => b.r - a.r)) {
        const key = c.map((n) => n.toFixed(3)).join(',')
        if (seen.has(key) || r * v.scale < 0.5) continue
        seen.add(key)
        const [u, z] = at(c),
          span = r * v.scale + 1.6
        p.line([u - span, z], [u + span, z], accent, 0.14, [3.5, 1, 0.6, 1])
        p.line([u, z - span], [u, z + span], accent, 0.14, [3.5, 1, 0.6, 1])
        p.line([u - 1, z], [u + 1, z], accent, 0.17)
        p.line([u, z - 1], [u, z + 1], accent, 0.17)
      }
    }
    const [x1, y1] = at(v.min),
      [x2, y2] = at(v.max)
    if (o.dimensions) {
      if (v.name === 'top') {
        dim(p, [x1, y2], [x2, y2], [(x1 + x2) / 2, y2 - 5.5], 'x', v.size[0], o)
        dim(p, [x2, y1], [x2, y2], [x2 + 6, (y1 + y2) / 2], 'y', v.size[1], o)
      }
      if (v.name === 'front') dim(p, [x1, y1], [x1, y2], [x1 - 6, (y1 + y2) / 2], 'y', v.size[1], o)
    }
    for (const mark of live.filter((m) => m.view === v.name))
      dim(p, at(mark.a), at(mark.b), at(mark.pos), mark.axis, markValue(mark), o)
    const title =
      v.name === 'iso' ? 'ISOMETRIC' + (v.scale < k - 0.000001 ? '  /  NTS' : '') : v.name.toUpperCase()
    p.text([x + cw / 2, y + ch - 3], title, 2.55, 'middle', slate, true)
  }
  const base = h - 8,
    top = bottom + 2
  const split = w - 122
  p.line([8, top], [w - 8, top], ink, 0.34)
  p.line([split, top], [split, base], ink, 0.32)
  const text = (x: number, y: number, s: string, max: number, height: number, bold = true) =>
    p.text([x, y], s, Math.min(height, max / (textWidth(s, bold) || 1)), 'start', ink, bold)
  p.text([12, top + 5], 'PART / ASSEMBLY', 2.3, 'start', accent, true)
  text(12, top + 13, o.title || 'Untitled', split - 18, 5.8)
  text(12, top + 20, o.note || 'Verify critical dimensions before fabrication.', split - 18, 3, false)
  p.text(
    [12, base - 3],
    'PLANETOPART     /     THIRD-ANGLE PROJECTION     /     MESH REFERENCE',
    2.3,
    'start',
    slate,
    true,
  )
  p.line([split, top + 14], [w - 8, top + 14], ink, 0.23)
  const cell = (x: number, y: number, width: number, key: string, value: string) => {
    if (x !== split) p.line([x, y], [x, y + 14], ink, 0.23)
    p.text([x + 3, y + 4.5], key, 2.1, 'start', accent, true)
    text(x + 3, y + 10.9, value, width - 6, 3.8)
  }
  cell(split, top, 69, 'DRAWING NO.', o.number || '—')
  cell(split + 69, top, 20, 'REV', o.revision || '—')
  cell(split + 89, top, 25, 'SHEET', '1 / 1')
  cell(split, top + 14, 35, 'SCALE', ratioLabel(k))
  cell(split + 35, top + 14, 34, 'UNITS', o.unit)
  cell(split + 69, top + 14, 45, 'PAPER', o.paper + ' landscape')
  return { ...layout, page: p, live, suppressed }
}

export function pickView(items: Projection[], q: Pt) {
  return items.find(
    (v) =>
      v.name !== 'iso' &&
      q[0] >= v.box[0] &&
      q[1] >= v.box[1] &&
      q[0] < v.box[0] + v.box[2] &&
      q[1] < v.box[1] + v.box[3],
  )
}
export function fromPaper(v: Projection, p: Pt): Pt {
  return [v.center[0] + (p[0] - v.at[0]) / v.scale, v.center[1] - (p[1] - v.at[1]) / v.scale]
}
export function snapDimension(v: Projection, p: Pt, tol: number, hidden: boolean) {
  let best = tol,
    hit: Pt | undefined
  const test = (candidate: Pt) => {
    const d = distance(p, candidate)
    if (d < best) {
      best = d
      hit = candidate
    }
  }
  for (const [a, b] of v.lines) {
    test(a)
    test(b)
  }
  if (hidden)
    for (const [a, b] of v.hidden) {
      test(a)
      test(b)
    }
  for (const { c, visible } of v.rings) if (hidden || visible.length) test(c)
  return hit
}
// Test the ray against short visible chords, so a partial occlusion cannot
// leave either arrow of a diameter floating on blank paper.
function supported(ring: DrawingRing, a: Pt, b: Pt) {
  const [cx, cy] = ring.c
  const covers = ([px, py]: Pt) => {
    const x = px - cx,
      y = py - cy
    const eps = ring.r * 1e-6
    return ring.visible.some(([[ax, ay], [bx, by]]) => {
      const u = ax - cx,
        v = ay - cy,
        s = bx - cx,
        t = by - cy
      if ((u + s) * x + (v + t) * y <= 0) return false
      const left = u * y - v * x,
        right = s * y - t * x
      return (left <= eps && right >= -eps) || (right <= eps && left >= -eps)
    })
  }
  return covers(a) && covers(b)
}
function nearStroke(list: Stroke[], [x, y]: Pt, threshold: number) {
  if (threshold <= 0) return false
  return list.some(([[a, b], [c, d]]) => {
    const u = c - a,
      v = d - b
    const t = Math.min(1, Math.max(0, ((x - a) * u + (y - b) * v) / (u * u + v * v || 1)))
    return (a + u * t - x) ** 2 + (b + v * t - y) ** 2 < threshold ** 2
  })
}
export function diameter(v: Projection, p: Pt, tol: number): Mark | undefined {
  let best = tol,
    item: ViewGeometry['rings'][number] | undefined
  for (const ring of v.rings) {
    const d = Math.abs(distance(ring.c, p) - ring.r)
    if (d < best) {
      best = d
      item = ring
    }
  }
  if (!item) return
  const { c, r } = item
  // Never jump from an unrelated edge or a disabled hidden rim to
  // another circle within the same touch target.
  if (
    best > 0.48 * r ||
    nearStroke(v.lines, p, best - 0.002 * r) ||
    (v.showHidden && nearStroke(v.hidden, p, best - 0.002 * r))
  )
    return
  const length = distance(p, c)
  const dir: Pt = length > 1e-8 ? [(p[0] - c[0]) / length, (p[1] - c[1]) / length] : [1, 0]
  const mark: Mark = {
    view: v.name,
    axis: 'diameter',
    a: [c[0] - r * dir[0], c[1] - r * dir[1]],
    b: [c[0] + r * dir[0], c[1] + r * dir[1]],
    pos: p,
  }
  return v.showHidden || supported(item, mark.a, mark.b) ? mark : undefined
}

export type SavedSheet = { scope: string; options: SheetOptions; marks: Mark[] }
export function validSheets(data: SavedSheet[]) {
  const str = (v: unknown, n: number) => typeof v === 'string' && v.length <= n
  const point = (p: Pt) =>
    Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n) && Math.abs(n) <= 500000)
  return (
    Array.isArray(data) &&
    data.length <= 100 &&
    new Set(data.map((s) => s?.scope)).size === data.length &&
    data.every((s) => {
      const o = s?.options
      return (
        str(s?.scope, 64) &&
        o &&
        str(o.title, 80) &&
        str(o.number, 30) &&
        str(o.revision, 12) &&
        str(o.note, 100) &&
        Object.hasOwn(papers, o.paper) &&
        typeof o.paper === 'string' &&
        ['mm', 'in'].includes(o.unit) &&
        [0, ...ratios].includes(o.scale) &&
        [o.hidden, o.centers, o.dimensions].every((v) => typeof v === 'boolean') &&
        Array.isArray(s.marks) &&
        s.marks.length <= 100 &&
        s.marks.every(
          (m) =>
            m &&
            ['front', 'top', 'right'].includes(m.view) &&
            ['x', 'y', 'aligned', 'diameter'].includes(m.axis) &&
            point(m.a) &&
            point(m.b) &&
            point(m.pos) &&
            markValue(m) > 0.00001,
        )
      )
    })
  )
}
export function validMark(v: Projection, m: Mark, hidden = v.showHidden) {
  if (m.view !== v.name) return false
  if (m.axis === 'diameter') {
    const center: Pt = [(m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2]
    return v.rings.some(
      (r) =>
        distance(r.c, center) < 0.0001 &&
        Math.abs(2 * r.r - markValue(m)) < 0.0001 &&
        (hidden || supported(r, m.a, m.b)),
    )
  }
  return !!snapDimension(v, m.a, 0.0001, hidden) && !!snapDimension(v, m.b, 0.0001, hidden)
}
