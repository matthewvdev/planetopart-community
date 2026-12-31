import { writeContour } from './dxfContours.ts'
import type { OutlineEdge } from './outlineGeometry.ts'
import { dxfCurve } from './dxfCurves.ts'
import { mapPart, piecesOf } from './outlines.ts'
import { bezierPath, inChain, mapSplines, ownerOf, pieceCurves, type Piece, type Splines } from './smooth.ts'
import { resolveBlocks, dxfReport, mapPoint, frameScale, skip, type Tag, type Entity } from './dxfBlocks.ts'
import { isGuide, LIMIT, validCurve, validSketch, type WireSketch } from './pathTypes.ts'
import { arcBulge, bulgeOf, endOf, reverse, startOf } from './sketchTools.ts'
import { outlinesOf } from './profileOutlines.ts'
import { newSketch, addPieces, curves as sketchCurves } from './sketch.ts'
// ASCII DXF profile interchange. Geometry is flattened onto the XY sketch plane.
// Bulge is tan(signed sweep angle / 4), attached to the segment's starting vertex.
import { base, uid, validLoop, type Feature } from './model.ts'

type Point = [number, number]
/** Where a piece begins, how much it bends, and the curve it stands for when it is an arc of a spline or an ellipse. */
type Vertex = [x: number, y: number, bulge: number, name?: string]
/** pieces: the same as the file has it, where the arcs only stand for something smoother. */
type Path = { layer: string; vertices: Vertex[]; pieces?: Piece[] }
const tau = 2 * Math.PI
const deg = tau / 360
const quarter = Math.tan(Math.PI / 8)
const eps = 1e-5
const near = (a: Vertex, b: Vertex) => Math.hypot(a[0] - b[0], a[1] - b[1]) < eps

function rectangle(w: number, d: number, r: number): Vertex[] {
  const a = w / 2,
    b = d / 2
  if (!r)
    return [
      [-a, -b, 0],
      [a, -b, 0],
      [a, b, 0],
      [-a, b, 0],
    ]
  const v: Vertex[] = [
    [-a + r, -b, 0],
    [a - r, -b, quarter],
    [a, -b + r, 0],
    [a, b - r, quarter],
    [a - r, b, 0],
    [-a + r, b, quarter],
    [-a, b - r, 0],
    [-a, -b + r, quarter],
  ]
  // At maximum radius the two tangencies coincide on the shorter sides.
  return v.filter((p, i) => p[2] || !near(p, v[i + 1]))
}

export function exportDXF(
  features: Feature[],
  paths: WireSketch[] = [],
  contours?: ReadonlyMap<string, OutlineEdge[]>,
): Blob {
  const linesets = paths.filter((s) => !s.hidden && s.curves.some((c) => !isGuide(s, c)))
  const hidden = new Set(features.filter((f) => f.hidden && f.op === 'new').map((f) => f.id))
  const visible = features.filter((f) => !f.hidden && !hidden.has(f.body))
  if (!visible.length && !linesets.length) throw Error('Show a sketch or body to export its DXF profiles.')
  const layers = new Map<string, string>()
  const layerOf = (f: Pick<Feature, 'id' | 'name'>) => {
    const key = f.id.split('~')[0]
    if (!layers.has(key)) {
      const name =
        f.name
          .replace(/[^\w -]+/g, '_')
          .trim()
          .slice(0, 48) || 'Profile'
      layers.set(key, String(layers.size + 1).padStart(2, '0') + '_' + name)
    }
    return layers.get(key)!
  }
  visible.forEach(layerOf)
  const layerFor = (s: WireSketch) => layerOf({ name: s.name, id: 'path.' + s.id })
  linesets.forEach(layerFor)
  const lines: string[] = []
  const add = (...tags: (number | string)[]) => {
    for (const v of tags) lines.push(typeof v === 'number' ? String(+v.toFixed(9)) : v)
  }
  let id = 32
  const handle = () => (id++).toString(16).toUpperCase()
  add(
    0,
    'SECTION',
    2,
    'HEADER',
    9,
    '$ACADVER',
    1,
    'AC1015',
    9,
    '$INSUNITS',
    70,
    4,
    9,
    '$MEASUREMENT',
    70,
    1,
    0,
    'ENDSEC',
  )
  add(0, 'SECTION', 2, 'TABLES', 0, 'TABLE', 2, 'LTYPE', 5, '1', 100, 'AcDbSymbolTable', 70, 1)
  add(
    0,
    'LTYPE',
    5,
    '2',
    330,
    '1',
    100,
    'AcDbSymbolTableRecord',
    100,
    'AcDbLinetypeTableRecord',
    2,
    'CONTINUOUS',
    70,
    0,
    3,
    'Solid line',
    72,
    65,
    73,
    0,
    40,
    0,
    0,
    'ENDTAB',
  )
  add(0, 'TABLE', 2, 'LAYER', 5, '3', 100, 'AcDbSymbolTable', 70, layers.size + 1)
  for (const layer of ['0', ...layers.values()]) {
    add(
      0,
      'LAYER',
      5,
      handle(),
      330,
      '3',
      100,
      'AcDbSymbolTableRecord',
      100,
      'AcDbLayerTableRecord',
      2,
      layer,
      70,
      0,
      62,
      7,
      6,
      'CONTINUOUS',
    )
  }
  add(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES')
  for (const f of visible) {
    const exact = contours?.get(f.id)
    if (exact) {
      writeContour(exact, [f.x, f.y], layerOf(f), handle, add)
      continue
    }
    const circle = f.shape === 'circle' || (f.shape === 'rect' && f.w === f.d && f.radius === f.w / 2)
    add(0, circle ? 'CIRCLE' : 'LWPOLYLINE', 5, handle(), 100, 'AcDbEntity', 8, layerOf(f))
    if (circle) {
      add(100, 'AcDbCircle', 10, f.x, 20, f.y, 30, 0, 40, f.w / 2)
      if (f.drill && f.drill.style !== 'plain') {
        add(0, 'CIRCLE', 5, handle(), 100, 'AcDbEntity', 8, layerOf(f))
        add(100, 'AcDbCircle', 10, f.x, 20, f.y, 30, 0, 40, f.drill.head / 2)
      }
    } else {
      const c = Math.cos(f.rotation * deg),
        s = Math.sin(f.rotation * deg)
      const loops =
        f.shape === 'rect'
          ? [rectangle(f.w, f.d, f.radius)]
          : outlinesOf(f).map(({ points, curveLoop }) =>
              curveLoop?.length
                ? curveLoop.map<Vertex>((curve) => [...startOf(curve), bulgeOf(curve)])
                : points.map<Vertex>(([x, y]) => [x * f.w, y * f.d, 0]),
            )
      loops.forEach((vertices, i) => {
        if (i) add(0, 'LWPOLYLINE', 5, handle(), 100, 'AcDbEntity', 8, layerOf(f))
        add(100, 'AcDbPolyline', 90, vertices.length, 70, 1)
        for (const [x, y, b] of vertices) {
          add(10, f.x + c * x - s * y, 20, f.y + s * x + c * y)
          if (b) add(42, b)
        }
      })
    }
  }
  for (const s of linesets) {
    const layer = layerFor(s)
    for (const c of s.curves) {
      if (isGuide(s, c)) continue
      add(0, c.kind.toUpperCase(), 5, handle(), 100, 'AcDbEntity', 8, layer)
      if (c.kind === 'line') add(100, 'AcDbLine', 10, c.a[0], 20, c.a[1], 30, 0, 11, c.b[0], 21, c.b[1], 31, 0)
      else {
        add(100, 'AcDbCircle', 10, c.c[0], 20, c.c[1], 30, 0, 40, c.r)
        if (c.kind === 'arc') {
          const start = c.start + Math.min(c.sweep, 0)
          const angle = (a: number) => ((a % 360) + 360) % 360
          add(100, 'AcDbArc', 50, angle(start), 51, angle(start + Math.abs(c.sweep)))
        }
      }
    }
  }
  add(0, 'ENDSEC', 0, 'EOF', '')
  return new Blob([lines.join('\r\n')], { type: 'application/dxf' })
}

// Source units per $INSUNITS, expressed as millimetres. Missing/0 means mm.
const surveyFoot = 1_200_000 / 3937
const units = [
  1,
  25.4,
  304.8,
  1609344,
  1,
  10,
  1000,
  1e6,
  0.0000254,
  0.0254,
  914.4,
  1e-7,
  1e-6,
  0.001,
  100,
  1e4,
  1e5,
  1e12,
  1.495978707e14,
  9.4607304725808e18,
  3.0856775814914e19,
  surveyFoot,
  surveyFoot / 12,
  3 * surveyFoot,
  5280 * surveyFoot,
]

function parse(text: string) {
  if (text.includes('\0')) throw Error('Save a text (ASCII) DXF and try again.')
  if (text.length > 16_000_000) throw Error('Export a smaller DXF file with only the sketch geometry.')
  const lines = text.trim().split(/\r\n|\r|\n/)
  const entities: Entity[] = [],
    definitions: Entity[] = []
  let scale = 1,
    section = '',
    current: Entity | undefined
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim()),
      value = lines[i + 1].trim()
    if (code === 0) {
      const kind = value.toUpperCase()
      current = undefined
      if (kind === 'EOF') break
      if (kind === 'SECTION') section = lines[i + 3]?.trim().toUpperCase()
      else if (kind === 'ENDSEC') section = ''
      else if (section === 'ENTITIES' || section === 'BLOCKS') {
        current = { kind, tags: [] }
        if (section === 'BLOCKS') definitions.push(current)
        else entities.push(current)
      }
    } else if (section === 'HEADER' && code === 9 && value === '$INSUNITS') {
      scale = units[Number(lines[i + 3])] ?? 1
    } else if (current) current.tags.push([code, value])
  }
  return { entities, definitions, scale }
}

function reversed(v: Vertex[]): Vertex[] {
  return v.map((_, i) => {
    const j = v.length - 1 - i,
      [, , bulge, name] = v[(j + v.length - 1) % v.length]
    return name ? [v[j][0], v[j][1], -bulge, name] : [v[j][0], v[j][1], -bulge]
  })
}

// Recognize even rotated and clockwise rectangles so dimensions and fillets
// round-trip as editable parameters instead of dozens of straight segments.
function asRectangle(vertices: Vertex[]) {
  if (vertices.length < 4 || vertices.length > 8) return
  const v = vertices.some((p) => p[2] < 0) ? reversed(vertices) : vertices
  const first = v.findIndex((p) => !p[2])
  if (first < 0) return
  const [ax, ay] = v[first],
    [bx, by] = v[(first + 1) % v.length]
  const theta = Math.atan2(by - ay, bx - ax)
  const c = Math.cos(theta),
    s = Math.sin(theta)
  const local: Vertex[] = v.map(([x, y, b]) => [c * x + s * y, c * y - s * x, b])
  const [cx, cy, w, d] = bounds(local)
  const arc = v.findIndex((p) => p[2] !== 0)
  const p = v[arc],
    q = v[(arc + 1) % v.length]
  const r = arc < 0 ? 0 : Math.min(w / 2, d / 2, Math.hypot(q[0] - p[0], q[1] - p[1]) / Math.SQRT2)
  const expected = rectangle(w, d, r)
  if (expected.length !== v.length) return
  const start = expected.findIndex((p) => !p[2])
  if (start < 0) return
  for (let i = 0; i < v.length; i++) {
    const [x, y, b] = local[(first + i) % v.length]
    const p = expected[(start + i) % v.length]
    if (!near([x - cx, y - cy, b], p) || Math.abs(b - p[2]) > 1e-6) return
  }
  return {
    shape: 'rect' as const,
    x: c * cx - s * cy,
    y: s * cx + c * cy,
    w,
    d,
    radius: r,
    rotation: theta / deg,
  }
}

function bounds(v: Vertex[]) {
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity
  for (const [x, y] of v) {
    minX = Math.min(x, minX)
    minY = Math.min(y, minY)
    maxX = Math.max(x, maxX)
    maxY = Math.max(y, maxY)
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2, maxX - minX, maxY - minY]
}

// A common CAM convention encodes a full circle as two semicircles.
function asCircle(vertices: Vertex[]) {
  if (!vertices.every((p) => Math.abs(p[2]) > 1e-8)) return
  let x = 0,
    y = 0,
    sweep = 0,
    radius = 0
  for (let i = 0; i < vertices.length; i++) {
    const [u, v, b] = vertices[i],
      [s, t] = vertices[(i + 1) % vertices.length]
    const k = (1 - b * b) / (4 * b)
    const cx = (u + s) / 2 - (t - v) * k,
      cy = (v + t) / 2 + (s - u) * k
    if (i && (b * sweep < 0 || Math.hypot(cx - x, cy - y) > eps)) return
    if (!i) {
      x = cx
      y = cy
      radius = Math.hypot(u - x, v - y)
    }
    sweep += 4 * Math.atan(b)
  }
  if (Math.abs(Math.abs(sweep) - tau) < 1e-6)
    return { shape: 'circle' as const, x, y, w: 2 * radius, d: 2 * radius }
}

function arcCount(r: number, sweep: number) {
  // Target 0.02 mm chord error and a maximum of 5 degrees per segment.
  const limit = Math.min(5 * deg, 2 * Math.acos(Math.max(-1, 1 - 0.02 / r)))
  return Math.min(2048, Math.ceil(Math.abs(sweep) / limit))
}

function flatten(v: Vertex[], stretch = 1): Vertex[] {
  const points: Vertex[] = []
  for (let i = 0; i < v.length; i++) {
    const [x, y, b] = v[i],
      [x1, y1] = v[(i + 1) % v.length]
    points.push([x, y, 0])
    if (Math.abs(b) < 1e-10) continue
    const k = (1 - b * b) / (4 * b)
    const cx = (x + x1) / 2 - (y1 - y) * k,
      cy = (y + y1) / 2 + (x1 - x) * k
    const r = Math.hypot(x - cx, y - cy),
      sweep = 4 * Math.atan(b)
    const start = Math.atan2(y - cy, x - cx),
      n = arcCount(r * stretch, sweep)
    for (let j = 1; j < n; j++) {
      const a = start + (j * sweep) / n
      points.push([cx + r * Math.cos(a), cy + r * Math.sin(a), 0])
    }
    if (points.length > 2048) break
  }
  return points
}

// Stitch unordered LINE, ARC and open polyline chains by matching endpoints.
function stitch(paths: Path[], close: (v: Vertex[], layer: string) => void) {
  type Node = { point: Vertex; links: Set<number> }
  const bins = new Map<string, Node[]>()
  function node(point: Vertex): Node {
    const x = Math.floor(point[0] / eps),
      y = Math.floor(point[1] / eps)
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const found = bins.get(x + a + ',' + (y + b))?.find((n) => near(n.point, point))
        if (found) return found
      }
    const result: Node = { point, links: new Set() }
    const key = x + ',' + y
    if (!bins.has(key)) bins.set(key, [])
    bins.get(key)!.push(result)
    return result
  }
  const used = new Set<number>()
  const ends = paths.map(({ vertices }, i) => {
    const a = node(vertices[0]),
      b = node(vertices.at(-1)!)
    a.links.add(i)
    b.links.add(i)
    return [a, b]
  })
  function remove(i: number) {
    for (const n of ends[i]) n.links.delete(i)
  }
  // Trim open construction geometry before traversing outlines.
  const loose = ends.flat().filter((n) => n.links.size === 1)
  while (loose.length) {
    const i = loose.pop()!.links.values().next().value
    if (i === undefined) continue
    remove(i)
    for (const n of ends[i]) if (n.links.size === 1) loose.push(n)
  }
  for (const [i, [start, end]] of ends.entries()) {
    if (!start.links.has(i)) continue
    remove(i)
    const group = [i]
    const v = paths[i].vertices.slice()
    let cursor = end
    while (start !== cursor) {
      const j = cursor.links.values().next().value
      if (j === undefined) break
      group.push(j)
      remove(j)
      const isForward = ends[j][0] === cursor
      const tail = isForward ? paths[j].vertices : reversed(paths[j].vertices)
      cursor = ends[j][isForward ? 1 : 0]
      v.pop()
      for (const point of tail) v.push(point)
    }
    if (start === cursor) {
      close(v.slice(0, -1), paths[i].layer)
      for (const k of group) used.add(k)
    }
  }
  return paths.filter((_, i) => !used.has(i))
}

export function importDXF(text: string, paths?: WireSketch[], report = dxfReport()): Feature[] {
  const { entities: source, definitions, scale } = parse(text)
  const entities = resolveBlocks(source, definitions, scale, report)
  const rejected = (what: string) => {
    skip(report, what)
  }
  const result: Feature[] = [],
    open: Path[] = []
  let outside = false
  function add(layer: string, data: Pick<Feature, 'shape' | 'x' | 'y' | 'w' | 'd'> & Partial<Feature>) {
    const { x, y, w, d } = data
    if (![x, y, w, d].every(Number.isFinite) || Math.min(w, d) <= 1e-8) return rejected('Empty profile')
    if (
      Math.min(w, d) < 0.1 - eps ||
      Math.max(w, d) > 10000 + eps ||
      Math.max(Math.abs(x), Math.abs(y)) >= 1e6
    ) {
      outside = true
      return
    }
    if (result.length >= 500) throw Error('Import up to 500 closed profiles at once.')
    const id = uid()
    const name =
      layer && layer !== '0' ? layer.replace(/^\d+_/, '').slice(0, 48) : 'Sketch ' + (result.length + 1)
    result.push({ ...base, id, body: id, name, h: 0, radius: 0, size: 0, ...data })
  }
  function close(v: Vertex[], layer: string) {
    if (v.length < 2) return rejected('Incomplete profile')
    const primitive = asRectangle(v) || asCircle(v)
    if (primitive) return add(layer, primitive)
    const poly = flatten(v)
    if (poly.length < 3) return rejected('Incomplete profile')
    if (poly.length > 2048) throw Error('Simplify the DXF outline to 2,048 points or fewer.')
    const [x, y, w, d] = bounds(poly)
    if (!w || !d) return rejected('Empty profile')
    const points: Point[] = poly.map(([u, v]) => [(u - x) / w, (v - y) / d])
    if (!validLoop(points)) return rejected('Invalid outline')
    // Keep circular arcs in local coordinates for CAD interchange while the
    // viewport uses a tessellated copy. Arc bulges can also be negative.
    const exact =
      v.length <= 2048 && v.some((p) => Math.abs(p[2]) > 1e-10)
        ? v.map(([u, t, b, name], i) => {
            const [a, k] = v[(i + 1) % v.length]
            return arcBulge([u - x, t - y], [a - x, k - y], b, name)
          })
        : undefined
    const curveLoop = exact?.every(validCurve) ? exact : undefined
    const names = new Set(v.map((p) => ownerOf(p[3]))),
      smooth = Object.entries(splines).filter(([k]) => names.has(k)),
      local = smooth.length ? mapSplines(Object.fromEntries(smooth), ([u, t]) => [u - x, t - y]) : undefined
    add(layer, {
      shape: 'polygon',
      x,
      y,
      w,
      d,
      points,
      ...(curveLoop ? { curveLoop, ...(local ? { splines: local } : {}) } : {}),
    })
  }

  /** The splines of the file, by the names their arcs carry. */
  const splines: Splines = {}
  let named = 0
  /** Pieces that follow each other, as an outline or as a part of one. */
  function put(pieces: Piece[], closed: boolean, layer: string) {
    if (pieces.length === 1 && pieces[0].kind === 'circle') {
      const { c, r } = pieces[0]
      return add(layer, { shape: 'circle', x: c[0], y: c[1], w: 2 * r, d: 2 * r })
    }
    const vertices: Vertex[] = []
    let last: Point | undefined
    for (const p of pieces) {
      const name = (p.kind === 'ellipse' ? 'e' : 's') + ++named,
        list = pieceCurves(p, name)
      // An ellipse is kept counterclockwise, whichever way the file goes around it.
      const back = last && p.kind === 'ellipse' && list.length && !near([...startOf(list[0]), 0], [...last, 0])
      for (const c of back ? list.reverse().map(reverse) : list) {
        vertices.push(inChain(c.id) ? [...startOf(c), bulgeOf(c), c.id] : [...startOf(c), bulgeOf(c)])
        last = endOf(c)
      }
      if (p.kind === 'bezier') splines[name] = bezierPath(p.p)
    }
    if (!last) return rejected('Empty profile')
    if (closed || near(vertices[0], [...last, 0])) return close(vertices, layer)
    vertices.push([...last, 0])
    open.push({ vertices, layer, pieces })
  }

  for (let i = 0; i < entities.length; i++) {
    const { kind, tags, layer, frame } = entities[i]
    if (['VERTEX', 'SEQEND', 'ATTRIB', 'ATTDEF'].includes(kind)) continue
    const tr = frameScale(frame)
    const get = (code: number, fallback = 0) => Number(tags.find((t) => t[0] === code)?.[1] ?? fallback)
    if (get(210) || get(220)) {
      skip(report, 'Tilted ' + kind)
      continue
    }
    const curve = dxfCurve(entities[i], scale, !tr.circle)
    if (typeof curve === 'string') {
      skip(report, curve)
      continue
    }
    if (curve) {
      put(
        piecesOf({ closed: curve.closed, parts: curve.parts.map((p) => mapPart(p, frame)) }, 0.001),
        curve.closed,
        layer,
      )
      continue
    }
    const mirror = get(230, 1) < 0 && kind !== 'LINE' ? -1 : 1
    const x = get(10) * scale,
      y = get(20) * scale,
      r = get(40) * scale
    let v: Vertex[] = []
    let closed = false
    if (kind === 'CIRCLE') {
      if (!(r > 0)) {
        skip(report, 'Invalid circle')
        continue
      }
      const [cx, cy] = mapPoint(frame, x * mirror, y)
      add(layer, { shape: 'circle', x: cx, y: cy, w: 2 * r * tr.radius, d: 2 * r * tr.radius })
      continue
    } else if (kind === 'LINE') {
      if (Math.abs(get(30) - get(31)) * scale > eps) {
        skip(report, '3D line')
        continue
      }
      v = [
        [x, y, 0],
        [get(11) * scale, get(21) * scale, 0],
      ]
    } else if (kind === 'ARC' && r > 0) {
      const a = get(50) * deg,
        b = get(51) * deg
      const sweep = (((b - a) % tau) + tau) % tau
      if (!sweep) {
        skip(report, 'Empty arc')
        continue
      }
      v = [
        [x + r * Math.cos(a), y + r * Math.sin(a), Math.tan(sweep / 4)],
        [x + r * Math.cos(b), y + r * Math.sin(b), 0],
      ]
    } else if (kind === 'LWPOLYLINE' || kind === 'POLYLINE') {
      closed = !!(get(70) & 1)
      if (kind === 'POLYLINE' && get(70) & (8 | 16 | 64)) {
        skip(report, '3D polyline')
        continue
      }
      const read = (attributes: Tag[]) => {
        for (const [code, s] of attributes) {
          if (code === 10) v.push([Number(s) * scale, NaN, 0])
          if (code === 20 && v.length) v[v.length - 1][1] = Number(s) * scale
          if (code === 42 && v.length) v[v.length - 1][2] = Number(s)
        }
      }
      if (kind === 'LWPOLYLINE') read(tags)
      else while (entities[i + 1]?.kind === 'VERTEX') read(entities[++i].tags)
    } else {
      skip(report, kind || 'Unknown')
      continue
    }
    if (!v.every((p) => p.every(Number.isFinite))) {
      skip(report, 'Invalid ' + kind)
      continue
    }
    v = v.filter((p, i) => i === v.length - 1 || !near(p, v[i + 1]))
    if (v.length < 2) {
      skip(report, 'Incomplete ' + kind)
      continue
    }
    if (mirror < 0) v = v.map(([x, y, b]) => [-x, y, -b])
    if (!tr.circle && v.some((p) => p[2])) {
      if (!closed) v[v.length - 1][2] = 0
      v = flatten(v, tr.stretch)
      report.approximated++
      if (v.length > 2048) throw Error('Simplify the stretched block to 2,048 points or fewer.')
    }
    v = v.map(([x, y, b]) => [...mapPoint(frame, x, y), tr.sign * b])
    if (near(v[0], v.at(-1)!)) {
      v.pop()
      closed = true
    }
    if (closed) close(v, layer)
    else open.push({ vertices: v, layer })
  }
  const loose = stitch(open, close)
  if (paths) {
    const layers = new Map<string, Piece[]>()
    for (const { layer, vertices, pieces } of loose) {
      const list = layers.get(layer) || []
      if (pieces) list.push(...pieces)
      else
        for (let i = 1; i < vertices.length; i++) {
          const [x, y, bulge] = vertices[i - 1],
            [a, b] = vertices[i]
          list.push(arcBulge([x, y], [a, b], bulge))
        }
      layers.set(layer, list)
    }
    for (const [layer, pieces] of layers) {
      if (pieces.length > LIMIT || paths.length >= 100) {
        if (result.length) {
          skip(report, 'Open segments over limit', pieces.length)
          continue
        }
        throw Error(`Import up to ${LIMIT} open segments per layer and 100 layers.`)
      }
      const sketch = addPieces(newSketch(), pieces, { rules: false })
      const s: WireSketch = {
        id: uid(),
        name: layer === '0' ? 'Path ' + (paths.length + 1) : layer.replace(/^\d+_/, '').slice(0, 48),
        plane: 'xy',
        level: 0,
        curves: sketchCurves(sketch),
        sketch,
        guides: [],
        hidden: false,
      }
      if (validSketch(s) && s.curves.length) paths.push(s)
      else skip(report, 'Invalid path')
    }
  }
  if (outside) throw Error('DXF profiles must be 0.1 to 10,000 mm across. Check the drawing units.')
  if (!result.length && !paths?.length)
    throw Error('No closed XY profiles found. Export circles or closed polylines in model space.')
  return result
}
