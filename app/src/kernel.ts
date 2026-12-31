import { faceNormal } from './printMesh.ts'
export { exportSTL } from './printFile.ts'
import { SurfaceGroups, surfaceClass } from './selection.ts'
import { insetAtTop } from './extrusion.ts'
import { drillLevels } from './drill.ts'
import { operations } from './timeline.ts'
import { isMain, toWorld } from './planes.ts'
import { sectionMesh, type CutPlane } from './section.ts'
import ManifoldModule, {
  type Manifold,
  type ManifoldToplevel,
  type Mesh,
  type Mesh64,
  type Vec2,
  type Vec3,
} from 'manifold-3d'
import type { Combine, Feature, SolidMesh } from './model'

let kernel: ManifoldToplevel
let ready: Promise<void> | undefined
export function initKernel(wasmURL?: string): Promise<void> {
  return (ready ??= ManifoldModule(wasmURL ? { locateFile: () => wasmURL } : undefined).then((module) => {
    module.setup()
    kernel = module
  }))
}

// Reuse the initialized kernel to merge coplanar triangles into a face with
// interior loops. Only plain lists cross the boundary, with no leaked WASM handles.
export function flatPatch(triangles: Vec2[][]): Vec2[][] {
  const patch = kernel.CrossSection.nonZero(triangles)
  try {
    return patch.toPolygons()
  } finally {
    patch.delete()
  }
}
export function coverageOf(footprint: Vec2[][], face: Vec2[][]) {
  const ink = kernel.CrossSection.nonZero(footprint)
  try {
    const common = ink.intersect(face)
    try {
      return ink.area() > 0 ? common.area() / ink.area() : 0
    } finally {
      common.delete()
    }
  } finally {
    ink.delete()
  }
}

// Target 8 microns of chord error, relaxed while dragging an edit handle.
function divisions(radius: number, min: number, max: number, preview: boolean) {
  const error = preview ? 0.12 : 0.008
  const count = Math.ceil(Math.PI / 4 / Math.acos(1 - Math.min(error / radius, 1)))
  return Math.min(preview ? max / 2 : max, Math.max(preview ? min / 2 : min, count))
}

type Section = { z: number; inset: number }

// Describe the outside profile along the build axis. Split the sweep precisely
// where an inset consumes a rounded corner and the remaining profile is square.
function sections(f: Feature, radius: number, preview: boolean): Section[] {
  if (f.draft)
    return [
      { z: 0, inset: 0 },
      { z: f.h, inset: insetAtTop(f) },
    ]
  const size = Math.max(0, Math.min(f.size, Math.min(f.w, f.d, f.h) * 0.49))
  if (!size)
    return [
      { z: 0, inset: 0 },
      { z: f.h, inset: 0 },
    ]
  const bevel: Section[] = [
    { z: 0, inset: size },
    { z: size, inset: 0 },
  ]
  if (f.finish === 'fillet') {
    const n = divisions(size, 8, 24, preview)
    for (let i = 1; i < n; ++i) {
      const angle = (Math.PI * i) / (2 * n)
      bevel.push({ z: size * (1 - Math.sin(angle)), inset: size * (1 - Math.cos(angle)) })
    }
  }
  if (radius > 0 && radius < size) {
    const z = f.finish === 'fillet' ? size - Math.sqrt(size * size - (size - radius) ** 2) : size - radius
    // At angles such as 60° the arc sample can miss the exact transition
    // by one ULP. Snap it or we'd emit many copies of the same corner point.
    const atCorner = bevel.find((b) => Math.abs(b.inset - radius) < 1e-10)
    if (atCorner) atCorner.inset = radius
    else bevel.push({ z, inset: radius })
  }
  bevel.sort((a, b) => a.z - b.z)
  const bottom = f.rim === 'top' ? [{ z: 0, inset: 0 }] : bevel
  const top =
    f.rim === 'bottom' ? [{ z: f.h, inset: 0 }] : bevel.map((b) => ({ z: f.h - b.z, inset: b.inset })).reverse()
  if (top[0].z === bottom[bottom.length - 1].z) top.shift()
  return bottom.concat(top)
}

function polygon(f: Feature, points = f.points ?? []): Vec2[] {
  const path: Vec2[] = []
  for (const [x, y] of points) {
    const last = path[path.length - 1]
    if (!last || last[0] !== x * f.w || last[1] !== y * f.d) path.push([x * f.w, y * f.d])
  }
  const last = path[path.length - 1]
  if (last && last[0] === path[0][0] && last[1] === path[0][1]) path.pop()
  let area = 0
  for (let i = 0; i < path.length; ++i) {
    const [x, y] = path[i],
      [u, v] = path[(i + 1) % path.length]
    area += x * v - y * u
  }
  if (path.length < 3 || Math.abs(area) < 1e-10) throw new Error('Draw a closed polygon with a nonzero area.')
  if (area < 0) path.reverse()
  return path
}

// Keep the same number of samples on all sections of a loft, including
// coincident samples where a corner has tapered to a point.
function profile(f: Feature, radius: number, preview: boolean) {
  if (f.shape === 'polygon') {
    const path = polygon(f)
    return (_inset: number) => path
  }
  const halfX = f.w / 2,
    halfY = f.shape === 'circle' ? halfX : f.d / 2
  const n = radius
    ? divisions(
        f.drill ? Math.max(radius, f.drill.head / 2) : radius - Math.min(0, insetAtTop(f)),
        f.drill ? 20 : 12,
        64,
        preview,
      )
    : 0
  const arc = Array.from({ length: n + 1 }, (_, k) =>
    k === 0
      ? [1, 0]
      : k === n
        ? [0, 1]
        : [Math.cos((k * Math.PI) / (2 * n)), Math.sin((k * Math.PI) / (2 * n))],
  )
  return (inset: number) => {
    if (f.draft && f.shape === 'rect') {
      const x = halfX - inset,
        y = halfY - inset
      return [
        [x, y],
        [-x, y],
        [-x, -y],
        [x, -y],
      ] as Vec2[]
    }
    const r = Math.max(0, radius - inset)
    const dx = halfX - Math.max(inset, radius)
    const dy = halfY - Math.max(inset, radius)
    const path: Vec2[] = []
    for (let q = 0; q < 4; ++q) {
      const sx = q === 0 || q === 3 ? 1 : -1
      const sy = q < 2 ? 1 : -1
      for (const p of arc) {
        path.push([sx * (dx + r * p[q % 2]), sy * (dy + r * p[1 - (q % 2)])])
      }
    }
    return path
  }
}

// Each workplane is an orthonormal, right-handed local frame.
const world = (f: Feature, x: number, y: number, z: number): Vec3 => toWorld(f.plane, [x, y, z])

// On a square part two faces that touch have the very same numbers, and the solids join cleanly. On a sloped or
// turned one the last digits differ, which now and then leaves a wall without thickness between them. So what
// stands on it reaches a hair further at both ends, in mm: more than the noise and less than anything can show.
// A cutter reaches further than what it cuts. The corners of an imported mesh are only good to 7 digits.
function overlap(f: Feature, under?: Feature) {
  const square = isMain(f.plane)
  if (f.op === 'new') return square ? 0 : 1e-8
  const k = f.op === 'join' ? 1 : 2
  if (under?.mesh) return k * (square ? 1e-7 : 1e-4)
  return square && (!under || (isMain(under.plane) && under.rotation % 90 === 0)) ? 0 : k * 4e-8
}

function revolve(f: Feature, paths: Vec2[][], originalID: number, preview: boolean) {
  const { offset, angle } = f.revolve!
  const radius = f.w / 2 + offset
  const profile = paths.map((path) => {
    const radial: Vec2[] = []
    for (const [x, y] of path) {
      const r = Math.max(0, x + radius)
      const last = radial[radial.length - 1]
      if (!last || last[0] !== r || last[1] !== y) radial.push([r, y])
    }
    const last = radial[radial.length - 1]
    if (last[0] === radial[0][0] && last[1] === radial[0][1]) radial.pop()
    return radial
  })
  const segments = 4 * divisions(f.w + offset, 12, 64, preview)
  const tool = kernel.Manifold.revolve(profile, segments, angle)
  try {
    // Manifold places the axis on +Z. Return it to local +Y, starting at
    // the sketch itself and sweeping toward local -Z for positive angles.
    const { c, s } = rotation(f)
    const placed = tool.transform([
      ...world(f, c, s, 0),
      0,
      ...world(f, 0, 0, -1),
      0,
      ...world(f, -s, c, 0),
      0,
      ...world(f, f.x - c * radius, f.y - s * radius, f.z),
      1,
    ])
    try {
      return placed.asOriginal(originalID)
    } finally {
      placed.delete()
    }
  } finally {
    tool.delete()
  }
}

function rotation(f: Feature) {
  const angle = (f.rotation * Math.PI) / 180
  // Cardinal rotations must preserve coincident planes through booleans.
  const c = f.rotation % 90 === 0 ? Math.round(Math.cos(angle)) : Math.cos(angle)
  const s = f.rotation % 90 === 0 ? Math.round(Math.sin(angle)) : Math.sin(angle)
  return { c, s }
}

function operand(f: Feature, originalID: number, preview: boolean, extra: number): Manifold {
  const radius = f.shape === 'circle' ? f.w / 2 : Math.max(0, Math.min(f.radius, f.w / 2, f.d / 2))
  const at = profile(f, radius, preview)
  // Several outlines in one feature: islands run counterclockwise and holes the other way.
  const rings = f.outlines && [
    at(0),
    ...f.outlines.map((o) => (o.kind === 'hole' ? polygon(f, o.points).reverse() : polygon(f, o.points))),
  ]
  if (f.revolve) return revolve(f, rings ?? [at(0)], originalID, preview)
  if (rings) return prism(f, rings, originalID, extra)

  const { c, s } = rotation(f)
  const positions: number[] = []
  const indices: number[] = []
  function triangle(a: number, b: number, c: number) {
    if (a !== b && b !== c && a !== c) indices.push(a, b, c)
  }

  const levels = f.drill
    ? drillLevels(f).map(([z, r]) => ({ z, inset: radius - r }))
    : f.shape === 'polygon'
      ? [
          { z: 0, inset: 0 },
          { z: f.h, inset: 0 },
        ]
      : sections(f, radius, preview)
  let prev: number[] = []
  for (let l = 0; l < levels.length; ++l) {
    const { inset } = levels[l]
    const z = levels[l].z + (l === 0 ? -extra : l === levels.length - 1 ? extra : 0)
    const path = at(inset)
    const first = positions.length / 3
    const points: Vec2[] = []
    const ring: number[] = []
    // Shared indices for adjacent duplicate points or the closing vertex keep
    // the mesh watertight, including capsule ends and sharp corners.
    for (const p of path) {
      const [x, y] = p
      const last = points[points.length - 1]
      if (last && x === last[0] && y === last[1]) {
        ring.push(ring[ring.length - 1])
      } else if (last && x === points[0][0] && y === points[0][1]) {
        ring.push(first)
      } else {
        ring.push(first + points.length)
        points.push(p)
        positions.push(...world(f, f.x + c * x - s * y, f.y + s * x + c * y, f.z + z))
      }
    }
    // A balanced cap avoids a dense fan of intersections when cutting a bore.
    if (l === 0 || l === levels.length - 1) {
      for (const [a, b, c] of kernel.triangulate([points])) {
        if (l) triangle(first + a, first + b, first + c)
        else triangle(first + a, first + c, first + b)
      }
    }
    if (l) {
      for (let i = 0; i < ring.length; ++i) {
        const j = (i + 1) % ring.length
        triangle(prev[i], prev[j], ring[j])
        triangle(prev[i], ring[j], ring[i])
      }
    }
    prev = ring
  }

  return new kernel.Manifold(
    new kernel.Mesh64({
      numProp: 3,
      vertProperties: Float64Array.from(positions),
      triVerts: Uint32Array.from(indices),
      runOriginalID: Uint32Array.of(originalID),
      runIndex: Uint32Array.of(0, indices.length),
    }),
  )
}

/** Straight walls on all outlines at once, between two caps that leave the holes out. */
function prism(f: Feature, rings: Vec2[][], originalID: number, extra: number): Manifold {
  const { c, s } = rotation(f)
  const count = rings.reduce((n, r) => n + r.length, 0)
  const positions: number[] = []
  const indices: number[] = []
  for (const z of [f.z - extra, f.z + f.h + extra])
    for (const ring of rings)
      for (const [x, y] of ring) positions.push(...world(f, f.x + c * x - s * y, f.y + s * x + c * y, z))
  for (const [i, j, k] of kernel.triangulate(rings)) indices.push(i, k, j, count + i, count + j, count + k)
  let first = 0
  for (const { length } of rings) {
    for (let i = 0; i < length; ++i) {
      const a = first + i,
        b = first + ((i + 1) % length)
      indices.push(a, b, count + b, a, count + b, count + a)
    }
    first += length
  }
  return new kernel.Manifold(
    new kernel.Mesh64({
      numProp: 3,
      vertProperties: Float64Array.from(positions),
      triVerts: Uint32Array.from(indices),
      runOriginalID: Uint32Array.of(originalID),
      runIndex: Uint32Array.of(0, indices.length),
    }),
  )
}

type Imported = NonNullable<Feature['mesh']>
const sourceIDs = new WeakMap<Imported, number>()
let nextSource = 0
const closureError = 'This mesh is open or inconsistent. Import a closed, watertight solid.'

// Some STL writers flip a few faces. Orient each connected shell by matching
// opposite half-edges. Never cap gaps or discard non-manifold edges.
function orientShells(mesh: Mesh64) {
  const ids = mesh.triVerts
  const weld = Uint32Array.from({ length: mesh.numVert }, (_, i) => i)
  for (let i = 0; i < mesh.mergeFromVert.length; ++i) weld[mesh.mergeFromVert[i]] = mesh.mergeToVert[i]
  const edges = new Map<number, number>()
  const links = new Int32Array(ids.length)
  for (let e = 0; e < ids.length; ++e) {
    const a = weld[ids[e]],
      b = weld[ids[e % 3 === 2 ? e - 2 : e + 1]]
    if (a === b) throw new Error(closureError)
    const key = Math.min(a, b) * weld.length + Math.max(a, b)
    const other = edges.get(key)
    if (other === undefined) {
      edges.set(key, e)
    } else {
      if (other < 0) throw new Error(closureError)
      const flip = a === weld[ids[other]]
      links[e] = flip ? ~other : other
      links[other] = flip ? ~e : e
      edges.set(key, -1)
    }
  }
  for (const e of edges.values()) if (e >= 0) throw new Error(closureError)
  const direction = new Int8Array(mesh.numTri)
  const queue = new Uint32Array(mesh.numTri)
  for (let root = 0; root < direction.length; ++root) {
    if (direction[root]) continue
    direction[root] = 1
    queue[0] = root
    let end = 1,
      vote = 0
    for (let head = 0; head < end; ++head) {
      const i = queue[head]
      vote += direction[i]
      for (let e = 3 * i; e < 3 * i + 3; ++e) {
        const pair = links[e]
        const j = Math.floor((pair < 0 ? ~pair : pair) / 3)
        const sign = pair < 0 ? -direction[i] : direction[i]
        if (direction[j] && direction[j] !== sign) throw new Error(closureError)
        if (!direction[j]) {
          direction[j] = sign
          queue[end++] = j
        }
      }
    }
    // Preserve a cavity's inward-facing wall by following the majority winding.
    for (let i = 0; i < end; ++i) {
      if (direction[queue[i]] === (vote < 0 ? -1 : 1)) continue
      const j = queue[i] * 3
      const tmp = ids[j]
      ids[j] = ids[j + 1]
      ids[j + 1] = tmp
    }
  }
}

function importSolid(data: Imported, originalID: number): Manifold {
  const { positions, center, size } = data
  if (positions.length < 36 || positions.length % 9 || !size.every((x) => Number.isFinite(x) && x > 0))
    throw new Error(closureError)
  // Weld in a centered coordinate system. The original triangle list stays
  // immutable for project saves, undo, duplication and later placement edits.
  const p = new Float64Array(positions.length)
  for (let i = 0; i < p.length; ++i) {
    p[i] = positions[i] - center[i % 3]
    if (!Number.isFinite(p[i])) throw new Error('Invalid coordinates in the imported mesh.')
  }
  const indices = Uint32Array.from({ length: p.length / 3 }, (_, i) => i)
  const welded = new kernel.Mesh64({
    numProp: 3,
    vertProperties: p,
    triVerts: indices,
    runOriginalID: Uint32Array.of(originalID),
    runIndex: Uint32Array.of(0, indices.length),
  }).merge(1e-6)
  let solid: Manifold
  try {
    solid = new kernel.Manifold(welded)
  } catch {
    orientShells(welded)
    solid = new kernel.Manifold(welded)
  }
  if (solid.volume() < 0) {
    solid.delete()
    welded.triVerts.reverse()
    solid = new kernel.Manifold(welded)
  }
  if (solid.status() !== 'NoError' || !Number.isFinite(solid.volume()) || solid.volume() <= 0) {
    solid.delete()
    throw new Error(closureError)
  }
  return solid
}

const sharpAngle = 23

// Derive display edges from geometric dihedral angles. Comparing directions
// avoids wire lines on flat triangulated faces and curved tangent transitions.
function sharpEdges(
  mesh: Mesh,
  positions: Float32Array,
  shading: Float32Array,
  flat: Uint8Array,
  owners: string[],
  classes: ReturnType<typeof surfaceClass>[],
  angle = sharpAngle,
) {
  const patches = new SurfaceGroups(mesh.numTri)
  const bands = new Uint8Array(mesh.numTri)
  const minDot = Math.cos((angle * Math.PI) / 180)
  const flatDot = Math.cos((0.5 * Math.PI) / 180)
  const lookup = new Map<number, number>()
  const vert = Uint32Array.from({ length: mesh.numVert }, (_, i) => i)
  for (let i = 0; i < mesh.mergeFromVert.length; ++i) vert[mesh.mergeFromVert[i]] = mesh.mergeToVert[i]
  const normals = new Float32Array(mesh.triVerts.length)
  const lines: number[] = []
  const ids = mesh.triVerts
  for (let i = 0; i < ids.length; i += 3) {
    const v = i * 3
    faceNormal(positions, v, normals, i)
    bands[i / 3] = classes[i / 3]?.(normals, i) ?? 0
    // Small turns in a user-drawn polygon are precise facets. Only curved
    // profiles should smooth transitions between the corresponding triangles.
    if (flat[i / 3]) {
      for (let k = v; k < v + 9; k += 3) {
        shading[k] = normals[i]
        shading[k + 1] = normals[i + 1]
        shading[k + 2] = normals[i + 2]
      }
    }
    for (let k = 0; k < 3; ++k) {
      const start = i + k,
        end = i + ((k + 1) % 3)
      const a = vert[ids[start]],
        b = vert[ids[end]]
      const key = a < b ? a * vert.length + b : b * vert.length + a
      const j = lookup.get(key)
      if (j === undefined) {
        lookup.set(key, i)
        continue
      }
      lookup.delete(key)
      const dot = normals[i] * normals[j] + normals[i + 1] * normals[j + 1] + normals[i + 2] * normals[j + 2]
      const m = i / 3,
        n = j / 3
      const sharp = dot < (flat[m] || flat[n] ? flatDot : minDot)
      if (!sharp && (dot > 0.99999965 || (owners[m] === owners[n] && bands[m] !== 1 && bands[m] === bands[n])))
        patches.join(m, n)
      if (sharp) {
        const u = 3 * start,
          w = 3 * end
        lines.push(
          positions[u],
          positions[u + 1],
          positions[u + 2],
          positions[w],
          positions[w + 1],
          positions[w + 2],
        )
      }
    }
  }
  return { edges: Float32Array.from(lines), patches: patches.finish() }
}

function renderMesh(solid: Manifold, id: string, sources: Map<number, Feature>): SolidMesh {
  // Soft forms should not show a wire around each steep brush stroke.
  // Keep actual hard cuts separate from the surrounding clay.
  const angle = [...sources.values()].some((f) => f.sculpted && f.id === id) ? 48 : sharpAngle
  const shaded = solid.calculateNormals(angle)
  try {
    const mesh = shaded.getMesh()
    const { triVerts, vertProperties: props, runOriginalID, runIndex } = mesh
    const positions = new Float32Array(triVerts.length * 3)
    const normals = new Float32Array(positions.length)
    for (let i = 0; i < triVerts.length; ++i) {
      const j = triVerts[i] * mesh.numProp,
        k = 3 * i
      positions[k] = props[j]
      positions[k + 1] = props[j + 1]
      positions[k + 2] = props[j + 2]
      normals[k] = props[j + 3]
      normals[k + 1] = props[j + 4]
      normals[k + 2] = props[j + 5]
    }
    const owners = new Array<string>(mesh.numTri)
    const classes = new Array<ReturnType<typeof surfaceClass>>(mesh.numTri)
    const flat = new Uint8Array(mesh.numTri)
    for (let r = 0; r < runOriginalID.length; ++r) {
      const source = sources.get(runOriginalID[r])
      owners.fill(source?.id ?? id, runIndex[r] / 3, runIndex[r + 1] / 3)
      if (source) classes.fill(surfaceClass(source), runIndex[r] / 3, runIndex[r + 1] / 3)
      const curved = source?.curveLoop || source?.outlines?.some((o) => o.curveLoop)
      if (source?.shape === 'polygon' && !curved && !source.revolve && !source.mesh)
        flat.fill(1, runIndex[r] / 3, runIndex[r + 1] / 3)
    }
    return {
      id,
      positions,
      normals,
      owners,
      volume: solid.volume(),
      ...sharpEdges(mesh, positions, normals, flat, owners, classes, angle),
    }
  } finally {
    shaded.delete()
  }
}

type Tree = Feature | { operation: Combine['op']; inputs: Tree[] }
type Build = { revision: number; solid: Manifold; mesh?: SolidMesh | null }
let previous = new Map<string, Build>()

/** Small, synchronous tool examples need a separate lifetime. Do not evict
 * the active model's cached solids or leave a preview on the WASM heap. */
export function exampleSolids(features: Feature[]): SolidMesh[] {
  const active = previous
  previous = new Map()
  try {
    return buildSolids(features)
  } finally {
    for (const item of previous.values()) item.solid.delete()
    previous = active
  }
}

// Collapsing consecutive operations is safe on the left only. In particular,
// (A - B) - C = A - (B ∪ C), whereas A - (B - C) must keep its nested tool.
function append(a: Tree, b: Tree, operation: Combine['op']): Tree {
  if (!('op' in a) && a.operation === operation) {
    a.inputs.push(b)
    return a
  }
  return { operation, inputs: [a, b] }
}

export function buildSolids(
  features: Feature[],
  combines: Combine[] = [],
  preview = false,
  section?: CutPlane,
  visit?: { id?: string; read: (part: Manifold, id: string) => void },
): SolidMesh[] {
  const roots = new Map<string, Tree>()
  const parts = new Map(features.map((f) => [f.id.split('~')[0], f]))
  for (const f of features) {
    if (f.op === 'new' && !f.hidden && f.h > 0) roots.set(f.id, f)
  }
  const { before, steps } = operations(features, combines)
  for (const f of before) {
    const parent = roots.get(f.body)
    if (parent && f.op !== 'new' && !f.hidden && f.h > 0) roots.set(f.body, append(parent, f, f.op))
  }
  for (const { step: combine, children } of steps) {
    if (combine.hidden || combine.a === combine.b) continue
    const a = roots.get(combine.a),
      b = roots.get(combine.b)
    if (!a || !b) continue
    let result = append(a, b, combine.op)
    for (const child of children) if (child.op !== 'new') result = append(result, child, child.op)
    roots.set(combine.a, result)
    roots.delete(combine.b)
  }

  // Reuse only the live construction tree. A change to e.g. the extrusion of
  // a flange can reuse its entire pattern of bores as a single cutting tool.
  const current = new Map<string, Build>()
  const sources = new Map<number, Feature>()
  function reuse(key: string, make: (revision: number) => Manifold): Build {
    let item = previous.get(key) ?? current.get(key)
    if (!item) {
      const revision = kernel.Manifold.reserveIDs(1)
      item = { revision, solid: make(revision) }
    }
    current.set(key, item)
    return item
  }
  function evaluate(tree: Tree): Build {
    if ('op' in tree) {
      const data = tree.mesh
      if (data) {
        // Reuse the welded solid independently from its position. Avoid
        // serializing a large immutable triangle list on every drag frame.
        if (!sourceIDs.has(data)) sourceIDs.set(data, ++nextSource)
        const key = 'import' + JSON.stringify([tree.id, sourceIDs.get(data)])
        const source = reuse(key, (revision) => importSolid(data, revision))
        sources.set(source.revision, tree)
        const { c, s } = rotation(tree)
        const z = tree.z + tree.h / 2
        const placement = 'place' + JSON.stringify([source.revision, c, s, tree.x, tree.y, z, tree.plane])
        return reuse(placement, () =>
          source.solid.transform([
            ...world(tree, c, s, 0),
            0,
            ...world(tree, -s, c, 0),
            0,
            ...world(tree, 0, 0, 1),
            0,
            ...world(tree, tree.x, tree.y, z),
            1,
          ]),
        )
      }
      const extra = overlap(tree, tree.support ? parts.get(tree.support) : undefined)
      const key =
        (preview ? 'preview' : '') +
        (extra || '') +
        JSON.stringify(tree, [
          'id',
          'shape',
          'points',
          'plane',
          'revolve',
          'angle',
          'offset',
          'x',
          'y',
          'z',
          'w',
          'd',
          'h',
          'rotation',
          'radius',
          'draft',
          'finish',
          'size',
          'rim',
          'drill',
          'style',
          'depth',
          'head',
          'side',
          'entry',
          'curveLoop',
          'outlines',
          'kind',
          'start',
          'sweep',
        ])
      const leaf = reuse(key, (revision) => operand(tree, revision, preview, extra))
      sources.set(leaf.revision, tree)
      return leaf
    }
    const { operation, inputs } = tree
    const built =
      operation === 'cut' && inputs.length > 2
        ? [evaluate(inputs[0]), evaluate({ operation: 'join', inputs: inputs.slice(1) })]
        : inputs.map(evaluate)
    const key = operation + built.map((p) => p.revision).join(',')
    return reuse(key, () => {
      const tools = built.map((p) => p.solid)
      if (operation === 'cut') return tools[0].subtract(tools[1])
      if (operation === 'join') return kernel.Manifold.union(tools)
      return kernel.Manifold.intersection(tools)
    })
  }
  const result: SolidMesh[] = []
  try {
    for (const [id, tree] of roots) {
      if (section?.split && id !== section.split.id) continue
      const part = evaluate(tree)
      if (visit) {
        if (!visit.id || id === visit.id) visit.read(part.solid, id)
        continue
      }
      if (section) {
        const sides = section.split?.both ? [section.flip, !section.flip] : [section.flip]
        for (const flip of sides) {
          const cut = sectionMesh(part.solid, { ...section, flip }, (solid) => renderMesh(solid, id, sources))
          if (cut) {
            if (section.split) cut.otherSide = flip !== section.flip
            result.push(cut)
          }
        }
        continue
      }
      if (part.mesh === undefined) {
        const status = part.solid.status()
        if (status !== 'NoError') throw new Error('Geometry error (' + status + ')')
        part.mesh = part.solid.isEmpty() ? null : renderMesh(part.solid, id, sources)
      }
      if (part.mesh) result.push(part.mesh)
    }
    return result
  } finally {
    for (const [key, item] of previous) if (!current.has(key)) item.solid.delete()
    previous = current
  }
}
