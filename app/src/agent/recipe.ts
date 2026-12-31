import type { Mode, Symmetry } from '../sculpt/brush.ts'
import type { Vec3 } from '../measurements.ts'
import { validLoop } from '../validLoop.ts'
import { checkDrill } from '../drill.ts'
import { dimension } from '../dimension.ts'
import type { Drawing, Feature, Loft, Plane } from '../model.ts'
import { dimensionKey, evaluate, type Parameters, type Variable } from '../variables.ts'

// A recipe is data, never an editor script or a serialized project. This module
// and the arithmetic parser run unchanged in the Worker, the browser and stdio.
// Solid generation is deliberately local, after these limits have been applied.
export const limits = {
  bytes: 32768,
  variables: 32,
  features: 64,
  bodies: 32,
  expanded: 144,
  forms: 5,
  lofts: 3,
  sections: 6,
} as const

type Scalar = number | string
export type SoftShape = 'sphere' | 'pebble' | 'cushion' | 'egg'
export type Stroke = {
  layer?: string
  mode: Mode
  direction: Vec3
  radius: number
  strength?: number
  mirror?: Symmetry
  repeat?: number
  delta?: Vec3
}
export type InputFeature = {
  id: string
  name: string
  shape: 'box' | 'cylinder' | 'hole' | 'loft' | 'form' | 'profile'
  points?: [number, number][]
  revolve?: { angle?: number; offset?: number }
  op?: Feature['op']
  body?: string
  onTopOf?: string
  plane?: 'xy' | 'xz' | 'yz'
  x?: Scalar
  y?: Scalar
  z?: Scalar
  rotation?: number
  color?: string
  width?: Scalar
  depth?: Scalar
  diameter?: Scalar
  height?: Scalar
  corner?: Scalar
  wall?: Scalar
  open?: Feature['rim']
  edge?: { kind: Feature['finish']; size: Scalar; rim?: Feature['rim'] }
  through?: boolean
  grid?: { dx: Scalar; dy: Scalar }
  boltCircle?: { count: Scalar; pitchDiameter: Scalar }
  recess?: { kind: 'counterbore' | 'countersink'; diameter: Scalar; depth?: Scalar; angle?: number }
  form?: SoftShape
  strokes?: Stroke[]
  ruled?: boolean
  sections?: {
    z: number
    x?: number
    y?: number
    width?: number
    depth?: number
    diameter?: number
    corner?: number
    rotation?: number
  }[]
}
export type Recipe = { name: string; units?: 'mm'; variables?: Variable[]; features: InputFeature[] }
export type Plan = {
  recipe: Recipe
  doc: Drawing
  values: Map<string, number>
  lofts: Map<string, Loft>
  forms: Map<string, SoftShape>
  strokes: Map<string, Stroke[]>
  bodies: number
  operations: number
}
type RecordData = Record<string, unknown>
export function record(v: unknown, at: string, keys?: string[]): RecordData {
  if (!v || typeof v !== 'object' || Array.isArray(v) || Object.getPrototypeOf(v) !== Object.prototype)
    throw Error(at + ' must be an object.')
  for (const k of Object.keys(v)) {
    if (['__proto__', 'constructor', 'prototype'].includes(k) || (keys && !keys.includes(k)))
      throw Error(at + ' has an unsupported field “' + k.slice(0, 44) + '”.')
  }
  return v as RecordData
}
function list(v: unknown, at: string, min: number, max: number) {
  if (!Array.isArray(v) || v.length < min || v.length > max)
    throw Error(at + ' needs ' + min + ' to ' + max + ' entries.')
  return v as unknown[]
}
export function label(v: unknown, at: string, max = 64) {
  if (typeof v !== 'string' || v.length > max || !v.trim() || /[\p{Cc}\p{Cf}<>]/u.test(v))
    throw Error(at + ' needs a plain name from 1 to ' + max + ' characters.')
  return v.trim()
}
function number(v: unknown, at: string, min = 0.1, max = 10000) {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max)
    throw Error(at + ' must be between ' + min + ' and ' + max + '.')
  return Math.round(v * 1000) / 1000
}
function pick<T extends string>(v: unknown, at: string, options: readonly T[]): T {
  if (!options.includes(v as T)) throw Error(at + ' must be one of ' + options.join(', ') + '.')
  return v as T
}
function flag(v: unknown, at: string, fallback = false) {
  if (v === undefined) return fallback
  if (typeof v !== 'boolean') throw Error(at + ' must be true or false.')
  return v
}
function ref(v: unknown, at: string) {
  if (
    typeof v !== 'string' ||
    !/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/.test(v) ||
    ['constructor', 'prototype', 'toString', 'valueOf'].includes(v)
  )
    throw Error(at + ' needs an ID starting with a letter, up to 32 letters, digits, underscores or dashes.')
  return v
}
const palette = ['#4876df', '#f1ac54', '#5ebbb3', '#283e5c', '#e17a67', '#c8d5e6']
const rims = ['top', 'bottom', 'both'] as const
function loftOf(input: RecordData, at: string): Loft {
  let previous = -1
  const sections = list(input.sections, at + ' sections', 2, limits.sections).map((value, i) => {
    const here = at + ' section ' + (i + 1)
    const part = record(value, here, ['z', 'x', 'y', 'width', 'depth', 'diameter', 'corner', 'rotation'])
    const z = number(part.z, here + ' z', 0)
    const x = number(part.x === undefined ? 0 : part.x, here + ' x', -10000)
    const y = number(part.y === undefined ? 0 : part.y, here + ' y', -10000)
    if (i === 0 && (z || x || y)) throw Error(here + ' must be centered at x, y and z of 0.')
    if (z - previous < 0.099999) throw Error(here + ' must rise at least 0.1 mm above the previous section.')
    previous = z
    const circle = part.diameter !== undefined
    if (circle && (part.width !== undefined || part.depth !== undefined || part.corner !== undefined))
      throw Error(here + ' needs either a diameter or a width and depth.')
    const w = number(circle ? part.diameter : part.width, here + ' width or diameter')
    const d = circle ? w : number(part.depth, here + ' depth')
    const radius = number(part.corner === undefined ? 0 : part.corner, here + ' corner', 0, Math.min(w, d) / 2)
    const rotation = number(part.rotation === undefined ? 0 : part.rotation, here + ' rotation', -360, 360)
    return { shape: circle ? ('circle' as const) : ('rect' as const), w, d, x, y, z, radius, rotation }
  })
  return { sections, ruled: flag(input.ruled, at + ' ruled') }
}

function outline(value: unknown, at: string) {
  const points = list(value, at + ' profile', 3, 64).map((tile, i): [number, number] => {
    const pair = list(tile, at + ' point ' + (i + 1), 2, 2)
    return [number(pair[0], at + ' point X', -10000), number(pair[1], at + ' point Y', -10000)]
  })
  const first = points[0],
    last = points.at(-1)!
  if (first[0] === last[0] && first[1] === last[1]) points.pop()
  if (!validLoop(points))
    throw Error(at + ' needs one closed outline. Remove duplicate corners and crossing edges.')
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  const w = number(Math.max(...xs) - Math.min(...xs), at + ' profile width')
  const d = number(Math.max(...ys) - Math.min(...ys), at + ' profile depth')
  const x = (Math.min(...xs) + Math.max(...xs)) / 2,
    y = (Math.min(...ys) + Math.max(...ys)) / 2
  return { x, y, w, d, points: points.map(([u, v]): [number, number] => [(u - x) / w, (v - y) / d]) }
}

// Keep one blank slot for the first hand edit. Older links can carry
// twelve unlabeled brush groups and keep all their marks in the same order.
export function strokeGroups(strokes: Stroke[]) {
  const groups: { name: string; end: number }[] = []
  const named = strokes.some((s) => s.layer)
  for (const [i, stroke] of strokes.entries()) {
    const label = stroke.layer?.trim()
    if (i > 0 && label && strokes[i - 1].layer?.trim() === label) {
      groups.at(-1)!.end = i
      continue
    }
    if (groups.length === 7) {
      if (named)
        throw Error('Use up to seven sculpt layers. Give adjacent marks the same layer name to group them.')
      groups[6] = { name: 'Finishing marks', end: i }
      continue
    }
    const { mode, mirror } = stroke
    const base =
      label ||
      mode[0].toUpperCase() +
        mode.slice(1) +
        (mirror && mirror !== 'off' ? ' · ' + mirror.toUpperCase() + ' mirror' : '')
    let name = base,
      copy = 2
    while (groups.some((group) => group.name === name)) name = base.slice(0, 36) + ' ' + copy++
    groups.push({ name, end: i })
  }
  return groups
}
function brushInstructions(value: unknown, id: string, size: number): Stroke[] {
  const triple = (v: unknown, limit: number) =>
    list(v, 'A brush vector', 3, 3).map((n) => number(n, 'Brush coordinate', -limit, limit)) as Vec3
  return list(value, id + ' strokes', 1, 12).map((el, i) => {
    const at = id + ' stroke ' + (i + 1)
    const b = record(el, at, ['layer', 'mode', 'direction', 'radius', 'strength', 'mirror', 'repeat', 'delta'])
    const mode = pick(b.mode, at + ' mode', ['raise', 'carve', 'pinch', 'smooth', 'flatten', 'grab'] as const)
    const direction = triple(b.direction, 1)
    if (Math.hypot(...direction) < 0.01) throw Error(at + ' needs a nonzero direction from the center.')
    const radius = number(b.radius, at + ' radius', size * 0.03, size * 0.75)
    const strength = b.strength === undefined ? 0.5 : number(b.strength, at + ' strength', 0.05, 1)
    const mirror = pick(b.mirror === undefined ? 'off' : b.mirror, at + ' mirror', [
      'off',
      'x',
      'y',
      'z',
    ] as const)
    const repeat = b.repeat === undefined ? 1 : number(b.repeat, at + ' repeat', 1, mode === 'grab' ? 1 : 10)
    if (!Number.isInteger(repeat)) throw Error('Use a whole number of brush marks.')
    if (mode !== 'grab' && b.delta !== undefined) throw Error('Only a Grab stroke uses delta.')
    const delta = mode === 'grab' ? triple(b.delta, radius) : undefined
    const layer = b.layer === undefined ? undefined : label(b.layer, at + ' layer', 40)
    return { layer, mode, direction, radius, strength, mirror, repeat, delta }
  })
}

export function compileRecipe(input: unknown): Plan {
  const raw = record(input, 'Model', ['name', 'features', 'variables', 'units'])
  const name = label(raw.name, 'Model')
  if (raw.units !== undefined && raw.units !== 'mm') throw Error('Use millimeters for model dimensions.')
  const variables =
    raw.variables === undefined
      ? []
      : list(raw.variables, 'Variables', 0, limits.variables).map((v, i) => {
          const data = record(v, 'Variable ' + (i + 1), ['name', 'formula'])
          return {
            name: label(data.name, 'Variable ' + (i + 1), 24),
            formula: label(data.formula, 'Expression ' + (i + 1), 100),
          }
        })
  const params: Parameters = { variables, links: [] }
  const { values } = evaluate(params)
  const features: Feature[] = []
  const lofts = new Map<string, Loft>(),
    forms = new Map<string, SoftShape>()
  const seen = new Map<string, Feature>()
  const strokes = new Map<string, Stroke[]>()
  let bodies = 0,
    operations = 0,
    turns = 0,
    marks = 0
  for (const value of list(raw.features, 'Features', 1, limits.features)) {
    const at = 'Feature ' + (features.length + 1)
    const v = record(value, at)
    const id = ref(v.id, at)
    if (seen.has(id)) throw Error('Give each feature a unique ID. “' + id + '” appears twice.')
    const title = label(v.name, id)
    const shape = pick(v.shape, id + ' shape', ['box', 'cylinder', 'hole', 'loft', 'form', 'profile'] as const)
    const hole = shape === 'hole',
      box = shape === 'box',
      form = shape === 'form',
      loft = shape === 'loft'
    const free = form || loft
    const profile = shape === 'profile'
    const path = profile ? outline(v.points, id) : undefined
    const lathe = v.revolve !== undefined
    const op = pick(v.op === undefined ? (hole ? 'cut' : 'new') : v.op, id + ' operation', [
      'new',
      'join',
      'cut',
      'intersect',
    ] as const)
    const root = op === 'new'
    if (hole && op !== 'cut') throw Error(id + ' holes must cut an existing body.')
    if (free && !root) throw Error(id + ' needs a separate body. Use Combine after opening the design.')
    const baseKeys = ['id', 'name', 'shape', 'op', 'x', 'y', 'rotation', 'plane', 'onTopOf']
    record(v, id, [
      ...baseKeys,
      ...(root ? ['color'] : ['body']),
      ...(!hole ? ['z'] : []),
      ...(profile
        ? ['points', 'width', 'depth']
        : box
          ? ['width', 'depth', 'corner']
          : form
            ? ['width', 'depth', 'form', 'strokes']
            : loft
              ? ['sections', 'ruled']
              : ['diameter']),
      ...(!loft && !lathe ? ['height'] : []),
      ...(!free && !hole && !profile && !lathe ? ['edge'] : []),
      ...(root && !hole && !free ? ['revolve'] : []),
      ...(op === 'cut' ? ['through'] : []),
      ...(hole ? ['recess', 'boltCircle', 'grid'] : []),
      ...(root && !free && !profile && !lathe ? ['wall', 'open'] : []),
    ])
    if (root && ++bodies > limits.bodies) throw Error('Use at most ' + limits.bodies + ' bodies per model.')
    const parent = root ? undefined : seen.get(ref(v.body, id + ' target body'))
    if (!root && (!parent || parent.op !== 'new')) throw Error(id + ' needs the ID of a previous new body.')
    // A cut with an explicit base uses world coordinates. Otherwise holes and
    // face operations start at the top of the support and point into the part.
    const implicitTop = parent && v.z === undefined && op !== 'intersect'
    const support =
      v.onTopOf !== undefined ? seen.get(ref(v.onTopOf, id + ' support')) : implicitTop ? parent : undefined
    if (v.onTopOf !== undefined && (!support || v.z !== undefined))
      throw Error(id + ' needs an earlier support and no z when using onTopOf.')
    if (
      support &&
      ((parent && parent.body !== support.body) ||
        !['new', 'join'].includes(support.op) ||
        support.revolve ||
        forms.has(support.id) ||
        lofts.has(support.id))
    )
      throw Error(id + ' needs a flat support on its own body or an explicit base z.')
    if (parent?.revolve && v.z === undefined) throw Error(id + ' needs an explicit base z on a turned target.')
    if (parent && (forms.has(parent.id) || lofts.has(parent.id)) && (v.z === undefined || op !== 'cut'))
      throw Error(id + ' needs a cut with an explicit z for curved bodies.')
    const inherited = support?.plane || parent?.plane || 'xy'
    const plane: Plane = pick(v.plane === undefined ? inherited : v.plane, id + ' plane', [
      'xy',
      'xz',
      'yz',
    ] as const)
    if ((support || parent) && plane !== inherited) throw Error(id + ' and its target need the same workplane.')
    const measure = (raw: unknown, field: string, caption: string, min = 0.1, max = 10000) => {
      let n = raw
      if (typeof raw === 'string') {
        const expr = label(raw, id + ' ' + caption, 100)
        if (free || !field) throw Error(id + ' ' + caption + ' needs a number in millimeters.')
        n = dimension(expr, 'mm', (key) => {
          const value = values.get(key)
          if (value === undefined) throw Error('Unknown variable “' + key + '” on ' + id + '.')
          return value
        })
        params.links.push({ target: dimensionKey(id, field), formula: expr })
      }
      return number(n, id + ' ' + caption, min, max)
    }
    const color = v.color === undefined ? parent?.color || palette[(bodies - 1) % palette.length] : v.color
    if (typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color))
      throw Error(id + ' needs a six-digit hex color like #4070ce.')
    const spec = loft ? loftOf(v, id) : undefined
    if (spec) lofts.set(id, spec)
    if (form)
      forms.set(
        id,
        pick(v.form === undefined ? 'pebble' : v.form, id + ' form', [
          'sphere',
          'pebble',
          'cushion',
          'egg',
        ] as const),
      )
    if (forms.size > limits.forms || lofts.size > limits.lofts)
      throw Error('Use at most five sculpted forms and three lofts per draft.')
    const w = spec
      ? spec.sections[0].w
      : path && v.width === undefined
        ? path.w
        : box || form || profile
          ? measure(v.width, 'w', 'width')
          : measure(v.diameter, 'w', 'diameter')
    const d = spec
      ? spec.sections[0].d
      : path && v.depth === undefined
        ? path.d
        : box || form || profile
          ? measure(v.depth, 'd', 'depth')
          : w
    const through = flag(v.through, id + ' through', hole && v.height === undefined)
    if (through && (v.height !== undefined || v.z !== undefined || v.edge !== undefined))
      throw Error(id + ' through cuts need no height, z or edge.')
    const h = lathe
      ? 1
      : spec
        ? spec.sections.at(-1)!.z
        : through
          ? parent!.h
          : measure(v.height, 'h', 'height')
    const x = v.x === undefined ? number(path?.x || 0, id + ' x', -10000) : measure(v.x, 'x', 'x', -10000)
    const y = v.y === undefined ? number(path?.y || 0, id + ' y', -10000) : measure(v.y, 'y', 'y', -10000)
    const z = support
      ? number(Math.round((support.z + support.h - (op === 'cut' ? h : 0)) * 1000) / 1000, id + ' base', -10000)
      : v.z === undefined
        ? 0
        : measure(v.z, 'z', 'z', -10000)
    const rotation = v.rotation === undefined ? 0 : number(v.rotation, id + ' rotation', -359.999, 359.999)
    const radius = v.corner === undefined ? 0 : measure(v.corner, 'radius', 'corner', 0, Math.min(w, d) / 2)
    const f: Feature = {
      id,
      name: title,
      op,
      body: parent?.id || id,
      shape: profile ? 'polygon' : box || free ? 'rect' : 'circle',
      x,
      y,
      z,
      w,
      d,
      h,
      rotation,
      radius,
      finish: 'chamfer',
      rim: 'both',
      size: 0,
      color,
      hidden: false,
      plane,
    }
    if (v.strokes !== undefined) {
      const guide = brushInstructions(v.strokes, id, Math.max(w, d, h))
      for (const b of guide) marks += b.repeat || 1
      if (marks > 96) throw Error('Use up to 96 brush marks across all forms.')
      strokeGroups(guide)
      strokes.set(id, guide)
    }
    if (path) f.points = path.points
    if (lathe) {
      if (++turns > 8) throw Error('Limit a draft to eight revolved profiles.')
      const turn = record(v.revolve, id + ' revolve', ['angle', 'offset'])
      const offset = turn.offset === undefined ? 0 : number(turn.offset, id + ' axis offset', 0)
      if (f.shape === 'circle' && !offset)
        throw Error(id + ' needs a positive axis offset for a revolved circle.')
      f.revolve = {
        angle: turn.angle === undefined ? 360 : number(turn.angle, id + ' sweep angle', 1, 360),
        offset,
      }
    }
    if (support) f.support = support.id
    if (through) f.through = true
    if (v.open !== undefined && v.wall === undefined)
      throw Error(id + ' needs a wall thickness for an opening.')
    if (v.wall !== undefined)
      f.shell = {
        wall: measure(v.wall, 'wall', 'wall', 0.1, Math.min((Math.min(w, d) - 0.1) / 2, h - 0.1)),
        open: pick(v.open === undefined ? 'top' : v.open, id + ' opening', rims),
      }
    if (v.edge !== undefined) {
      const edge = record(v.edge, id + ' edge', ['kind', 'size', 'rim'])
      f.finish = pick(edge.kind, id + ' edge kind', ['chamfer', 'fillet'] as const)
      f.rim = pick(edge.rim === undefined ? 'both' : edge.rim, id + ' rim', rims)
      const max = Math.floor(Math.min(w, d, h) * 490) / 1000
      f.size = measure(
        edge.size,
        'size',
        'edge size',
        0.001,
        Math.min(max, f.shell ? f.shell.wall * 0.95 : Infinity),
      )
    }
    if (hole) {
      f.drill = { style: 'plain', side: 1, head: w, depth: 1, angle: 90 }
      if (v.recess !== undefined) {
        const r = record(v.recess, id + ' recess')
        const bore = pick(r.kind, id + ' recess kind', ['counterbore', 'countersink']) === 'counterbore'
        record(r, id + ' recess', ['kind', 'diameter', bore ? 'depth' : 'angle'])
        f.drill = {
          style: bore ? 'bore' : 'sink',
          side: 1,
          head: measure(r.diameter, 'head', 'head diameter'),
          depth: bore ? measure(r.depth, 'recess', 'recess depth') : 1,
          angle: r.angle === undefined ? 90 : number(r.angle, id + ' angle', 15, 165),
        }
      }
      if (v.boltCircle !== undefined && v.grid !== undefined) throw Error(id + ' needs just one hole pattern.')
      if (v.boltCircle !== undefined) {
        const ring = record(v.boltCircle, id + ' bolt circle', ['count', 'pitchDiameter'])
        f.pattern = {
          count: measure(ring.count, 'holeCount', 'hole count', 2, 32),
          diameter: measure(ring.pitchDiameter, 'pitchDiameter', 'pitch diameter'),
        }
      }
      if (v.grid !== undefined) {
        const grid = record(v.grid, id + ' grid', ['dx', 'dy'])
        const spacing = (f.drill.style === 'plain' ? w : f.drill.head) + 0.001
        f.pattern = {
          dx: measure(grid.dx, 'dx', 'horizontal spacing', spacing),
          dy: measure(grid.dy, 'dy', 'vertical spacing', spacing),
        }
      }
      const problem = checkDrill(f)
      if (problem) throw Error(id + ' · ' + problem)
    }
    operations += f.pattern ? (f.pattern.count ?? 4) : f.shell ? 2 : 1
    if (operations > limits.expanded)
      throw Error('Reduce pattern counts or split the design into smaller drafts.')
    if (
      parent &&
      !parent.revolve &&
      f.op !== 'join' &&
      !through &&
      (z >= parent.z + parent.h || z + h <= parent.z) &&
      !features.some((a) => a.body === parent.id && a.op === 'join')
    )
      throw Error(id + ' misses its target along the height axis. Check z and height.')
    features.push(f)
    seen.set(id, f)
  }
  const doc: Drawing = { name, id: 'review', modified: 0, selected: features[0].id, features }
  if (params.variables.length || params.links.length) doc.parameters = params
  const recipe = input as Recipe
  if (new TextEncoder().encode(JSON.stringify(recipe)).length > limits.bytes)
    throw Error('Keep the model under 32 KiB.')
  return { recipe, doc, bodies, forms, strokes, lofts, values, operations }
}
