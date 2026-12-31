import type { Feature } from './model.ts'
import type { Face } from './faces.ts'
import {
  dot,
  frameOf,
  isMain,
  landing,
  motionBetween,
  opposite,
  planeFacing,
  planeOf,
  toPlane,
  type Plane,
  type Vec3,
} from './planes.ts'
import { circleThrough, distance, polygon, type Curve, type Pt } from './sketchTools.ts'

// The shape saved with an import or edge feature is immutable. Reconstruct the
// workplanes from it, independently of the triangles produced by later cuts.
// The saved key identifies an oriented plane in *source* coordinates plus
// the island on that plane. It survives a translation, re-triangulation or copy.
type Mesh = NonNullable<Feature['mesh']>
type Segment = { a: Pt; b: Pt; keyA: number; keyB: number }
/** One flat piece of the surface in source coordinates. Its loops lie in the plane that faces out of it. */
type Island = { out: Vec3; plane: Plane; level: number; loops: Pt[][]; min: Vec3; index: number }
const cache = new WeakMap<Mesh, Island[]>()
const placed = new WeakMap<Feature, Face[]>()
const precision = 1e5
const q = (n: number) => Math.round(n * precision)

function contours(boundary: Segment[]) {
  const links = new Map<number, Set<Segment>>()
  for (const s of boundary)
    for (const k of [s.keyA, s.keyB]) {
      let ns = links.get(k)
      if (!ns) links.set(k, (ns = new Set()))
      ns.add(s)
    }
  // Stitch either winding. A repaired STL can have mixed input orientation.
  const loops: { ps: Pt[]; area: number }[] = []
  for (const first of boundary) {
    if (!links.get(first.keyA)?.has(first)) continue
    let at = first.keyA
    const loop: Pt[] = []
    do {
      const next = links.get(at)?.values().next().value
      if (!next) return []
      const forward = at === next.keyA
      loop.push(forward ? next.a : next.b)
      links.get(next.keyA)!.delete(next)
      links.get(next.keyB)!.delete(next)
      at = forward ? next.keyB : next.keyA
    } while (at !== first.keyA)
    const n = loop.length
    let area = 0
    const ps = loop.filter(([x, y], i) => {
      const [a, b] = loop[(i + n - 1) % n],
        [u, v] = loop[(i + 1) % n]
      area += x * v - u * y
      return Math.abs((x - a) * (v - b) - (y - b) * (u - a)) > 1e-6 * Math.hypot(u - a, v - b)
    })
    if (ps.length >= 3 && Math.abs(area) > 1e-6)
      loops.push({ ps: area < 0 ? ps.reverse() : ps, area: Math.abs(area) })
  }
  return loops.sort((a, b) => b.area - a.area).map((l) => l.ps)
}

/** The number of every corner, the same for corners at the same place. */
function weld(pos: ArrayLike<number>) {
  const n = pos.length / 3,
    size = 2 ** Math.ceil(Math.log2(n * 2 + 1)),
    table = new Int32Array(size).fill(-1),
    grid = new Float64Array(pos.length),
    ids = new Uint32Array(n)
  for (let i = 0; i < pos.length; i++) grid[i] = q(pos[i])
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [grid[3 * i], grid[3 * i + 1], grid[3 * i + 2]]
    let slot =
      (Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791)) & (size - 1)
    for (;;) {
      const k = table[slot]
      if (k < 0) {
        table[slot] = i
        ids[i] = i
        break
      }
      if (grid[3 * k] === x && grid[3 * k + 1] === y && grid[3 * k + 2] === z) {
        ids[i] = k
        break
      }
      slot = (slot + 1) & (size - 1)
    }
  }
  return ids
}

const SMOOTH = Math.cos((25 * Math.PI) / 180)
function reconstruct({ positions: pos }: Mesh): Island[] {
  const count = pos.length / 9,
    ids = weld(pos),
    normal = new Float64Array(count * 3),
    area = new Float64Array(count)
  let reach = 0
  for (let i = 0; i < pos.length; i++) reach = Math.max(reach, Math.abs(pos[i]))
  // Saved corners come from 32 bit numbers. Two of their steps are still flat.
  const flat = Math.max(2e-5, reach * 2.4e-7)
  for (let t = 0; t < count; t++) {
    const i = 9 * t,
      [ux, uy, uz] = [pos[i + 3] - pos[i], pos[i + 4] - pos[i + 1], pos[i + 5] - pos[i + 2]],
      [vx, vy, vz] = [pos[i + 6] - pos[i], pos[i + 7] - pos[i + 1], pos[i + 8] - pos[i + 2]],
      [x, y, z] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx],
      l = Math.hypot(x, y, z)
    if (l < 1e-12) continue
    area[t] = l / 2
    normal[3 * t] = x / l
    normal[3 * t + 1] = y / l
    normal[3 * t + 2] = z / l
  }
  // The triangle on the other side of every edge.
  const across = new Int32Array(count * 3).fill(-1),
    open = new Map<number, number>()
  for (let e = 0; e < across.length; e++) {
    const a = ids[e],
      b = ids[e % 3 === 2 ? e - 2 : e + 1]
    if (a === b) continue
    const key = Math.min(a, b) * ids.length + Math.max(a, b),
      other = open.get(key)
    if (other === undefined) open.set(key, e)
    else {
      across[e] = Math.floor(other / 3)
      across[other] = Math.floor(e / 3)
      open.delete(key)
    }
  }
  // Grow flat pieces from their biggest triangles, whose direction is known best.
  const piece = new Int32Array(count).fill(-1),
    pieces: { out: Vec3; level: number; triangles: number[]; area: number }[] = []
  const order = Uint32Array.from({ length: count }, (_, i) => i).sort((a, b) => area[b] - area[a])
  for (const seed of order) {
    if (piece[seed] >= 0 || !area[seed]) continue
    const out: Vec3 = [normal[3 * seed], normal[3 * seed + 1], normal[3 * seed + 2]],
      at = (k: number) => out[0] * pos[k] + out[1] * pos[k + 1] + out[2] * pos[k + 2],
      level = at(9 * seed),
      triangles = [seed],
      id = pieces.length
    let sum = 0
    piece[seed] = id
    for (let head = 0; head < triangles.length; head++) {
      const t = triangles[head]
      sum += area[t]
      for (let k = 0; k < 3; k++) {
        const n = across[3 * t + k]
        if (n < 0 || piece[n] >= 0) continue
        const way = out[0] * normal[3 * n] + out[1] * normal[3 * n + 1] + out[2] * normal[3 * n + 2]
        if (area[n] && way < 0.99) continue
        if ([0, 3, 6].some((j) => Math.abs(at(9 * n + j) - level) > flat)) continue
        piece[n] = id
        triangles.push(n)
      }
    }
    pieces.push({ out, level, triangles, area: sum })
  }
  // The strips a round wall is made of are flat too, but nothing to draw on. A strip turns as much from its
  // neighbour as that one turns from the next. A real flat side that runs into a fillet turns half as much.
  const around = pieces.map(({ out, triangles }, id) => {
    const near = new Map<number, number>()
    for (const t of triangles)
      for (let k = 0; k < 3; k++) {
        const n = across[3 * t + k]
        if (n < 0 || piece[n] === id || piece[n] < 0) continue
        const way = dot(out, pieces[piece[n]].out)
        if (way > SMOOTH) near.set(piece[n], Math.acos(Math.min(1, way)))
      }
    return near
  })
  const round = around.map((near, id) =>
    [...near].some(([n, turn]) => {
      let next = 0
      for (const [other, angle] of around[n]) if (other !== id) next = Math.max(next, angle)
      return next > 1e-4 && turn > next * 0.7
    }),
  )
  const islands: Island[] = [],
    planes = new Map<string, Island[]>()
  for (const [id, { out, level, triangles }] of pieces.entries()) {
    if (round[id]) continue
    // A direction this close to an axis is that axis.
    const n = out.map((v) => (Math.abs(v) < 1e-7 ? 0 : v)) as Vec3,
      plane = planeFacing(n),
      z = isMain(plane) || isMain(opposite(plane)) ? toPlane(plane, corner(pos, 3 * triangles[0]))[2] : level,
      boundary: Segment[] = [],
      min: Vec3 = [Infinity, Infinity, Infinity]
    for (const t of triangles)
      for (let k = 0; k < 3; k++) {
        const e = 3 * t + k,
          other = across[e]
        for (let j = 0; j < 3; j++) min[j] = Math.min(min[j], pos[3 * e + j])
        if (other >= 0 && piece[other] === id) continue
        const f = k === 2 ? e - 2 : e + 1
        if (ids[e] === ids[f]) continue
        const [a, b] = [e, f].map((c) => toPlane(plane, corner(pos, ids[c])))
        boundary.push({ a: [a[0], a[1]], b: [b[0], b[1]], keyA: ids[e], keyB: ids[f] })
      }
    const loops = contours(boundary)
    if (!loops.length) continue
    const island: Island = { out: frameOf(plane).z, plane, level: z, loops, min, index: 0 }
    islands.push(island)
    // Islands are counted per plane, whichever side of it the material is on.
    const both = [island.out, island.out.map((v) => -v) as Vec3].map((v, i) =>
      [...v, i ? -z : z].map((c) => q(c)).join('.'),
    )
    const key = both.sort()[0],
      same = planes.get(key)
    if (same) same.push(island)
    else planes.set(key, [island])
  }
  for (const same of planes.values())
    same
      .sort((a, b) => a.min[0] - b.min[0] || a.min[1] - b.min[1] || a.min[2] - b.min[2])
      .forEach((island, i) => (island.index = i))
  return islands
}
const corner = (pos: ArrayLike<number>, i: number): Vec3 => [pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]]

function curves(ps: Pt[]): Curve[] {
  const n = ps.length
  if (n >= 24) {
    const circle = circleThrough(ps[0], ps[Math.floor(n / 3)], ps[Math.floor((2 * n) / 3)])
    if (
      circle &&
      ps.every(
        (p, i) =>
          Math.abs(distance(p, circle.c) - circle.r) < Math.max(0.00001, circle.r * 1e-6) &&
          distance(p, ps[(i + 1) % n]) < circle.r * 0.32,
      )
    )
      return [circle]
  }
  return polygon(ps)
}
export function meshFaces(f: Feature): Face[] {
  const existing = placed.get(f)
  if (existing) return existing
  const list = placedFaces(f, curves)
  placed.set(f, list)
  return list
}

/** The same faces in the same order, before fitting circular edges. This
 * lets plate recovery check the actual cap area against all STL triangles. */
export function meshFacets(f: Feature): Face[] {
  return placedFaces(f, polygon)
}

function placedFaces(f: Feature, outline: (points: Pt[]) => Curve[]): Face[] {
  const mesh = f.mesh!
  let islands = cache.get(mesh)
  if (!islands) cache.set(mesh, (islands = reconstruct(mesh)))
  const [x, y, z] = mesh.center
  const motion = motionBetween(
    { x, y, z, rotation: 0 },
    { plane: f.plane, x: f.x, y: f.y, z: f.z + f.h / 2, rotation: f.rotation },
  )
  const list: Face[] = []
  // Pick the side from the real, oriented display hit. An imported STL can
  // initially be inside out and a cutter can invert it once more.
  for (const inside of [false, true])
    for (const { out, plane, level, loops, index } of islands) {
      const there = landing(plane, motion),
        from = frameOf(there.plane).z
      const { plane: at, side } = planeOf(inside ? [-from[0], -from[1], -from[2]] : from)
      const flat = (p: Pt): Vec3 => {
        const here = there.at([p[0], p[1], level])
        return (at === there.plane ? here : back(there.plane, at, here)).map((n) => n + 0) as Vec3
      }
      const outlines = loops.map((ps) => ps.map(flat))
      const [outer, ...openings] = outlines.map((ps) =>
        outline(counterclockwise(ps.map(([u, v]): Pt => [u, v]))),
      )
      const xs = outlines[0].map((p) => p[0]),
        ys = outlines[0].map((p) => p[1])
      const limit = (all: number[], pick: (...n: number[]) => number) => all.reduce((a, b) => pick(a, b))
      const sign = inside ? -1 : 1
      list.push({
        of: f.id,
        plane: at,
        level: outlines[0][0][2],
        side,
        key: 'm.' + [...out, level].map((n) => q(sign * n)).join('.') + '.' + index,
        outline: outer,
        openings,
        center:
          outer[0].kind === 'circle'
            ? outer[0].c
            : [
                (limit(xs, Math.min) + limit(xs, Math.max)) / 2,
                (limit(ys, Math.min) + limit(ys, Math.max)) / 2,
              ],
      })
    }
  return list
}
/** From a plane to the same one seen from behind. */
function back(from: Plane, to: Plane, p: Vec3): Vec3 {
  const a = frameOf(from),
    b = frameOf(to)
  return [p[0] * Math.sign(Math.round(dot(a.x, b.x))), p[1] * Math.sign(Math.round(dot(a.y, b.y))), -p[2]]
}
const counterclockwise = (ps: Pt[]) =>
  ps.reduce((sum, [x, y], i) => sum + x * ps[(i + 1) % ps.length][1] - ps[(i + 1) % ps.length][0] * y, 0) < 0
    ? ps.reverse()
    : ps

// A plane can contain multiple disconnected pads or one pad inside another
// pad's bore. Resolve the pick inside its material, including interior loops.
function inside(loop: Curve[], x: number, y: number) {
  const first = loop[0]
  if (first?.kind === 'circle') return distance(first.c, [x, y]) <= first.r + 0.0001
  let within = false
  for (const line of loop)
    if (line.kind === 'line') {
      const {
        a: [u, v],
        b: [p, r],
      } = line
      if (v > y !== r > y && x < u + ((p - u) * (y - v)) / (r - v)) within = !within
    }
  return within
}
export function islandAt(f: Face, x: number, y: number) {
  return inside(f.outline, x, y) && !f.openings?.some((loop) => inside(loop, x, y))
}
