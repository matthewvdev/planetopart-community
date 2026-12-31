import { packLayers, validLayers, type Layers } from './layers.ts'
import { boundingBox, type Vec3 } from '../measurements.ts'
import { base, round, uid, type Feature } from '../model.ts'
import type { SoftShape } from '../agent/recipe.ts'

export type Surface = { positions: Float32Array; triangles: Uint32Array; mask?: Float32Array; layers?: Layers }
export const maxTriangles = 60000
export const tooDense = 'Choose a simpler body with up to 60,000 triangles or start a new form.'

// A cube projected onto a sphere has no singular poles. Each edge shares
// vertices with the other side, so a brush stroke can travel across any seam.
export function seed(shape: SoftShape, size: Vec3, steps = 24): Surface {
  if (!Number.isInteger(steps) || steps < 6 || steps > 64 || steps % 2)
    throw Error('Use an even surface resolution from 6 to 64.')
  if (size.some((v) => !Number.isFinite(v) || v < 0.1 || v > 10000))
    throw Error('Use dimensions from 0.1 to 10,000 mm.')
  const points: number[] = [],
    faces: number[] = []
  const keys = new Map<number, number>()
  const index = (p: number[]) => {
    const key = p[0] + (steps + 1) * (p[1] + (steps + 1) * p[2])
    const old = keys.get(key)
    if (old !== undefined) return old
    const id = points.length / 3
    keys.set(key, id)
    const u = p.map((v) => (2 * v) / steps - 1)
    // Equal-area approximation reduces the difference in brush density at corners.
    const [a, b, c] = u.map((v, i) => {
      const r = u[(i + 1) % 3] ** 2,
        s = u[(i + 2) % 3] ** 2
      return v * Math.sqrt(1 - (r + s) / 2 + (r * s) / 3)
    })
    const power = shape === 'cushion' ? 4.8 : shape === 'pebble' ? 2.55 : 2
    const k = (Math.abs(a) ** power + Math.abs(b) ** power + Math.abs(c) ** power) ** (-1 / power)
    const bulge = shape === 'egg' ? 1 - 0.21 * c : shape === 'pebble' ? 1 - 0.1 * b : 1
    points.push(k * a * bulge, k * b * (shape === 'egg' ? bulge : 1), k * c * (shape === 'pebble' ? bulge : 1))
    return id
  }
  for (let axis = 0; axis < 3; axis++)
    for (const positive of [true, false]) {
      const at = (i: number, j: number) => {
        const p = [0, 0, 0]
        p[axis] = positive ? steps : 0
        p[(axis + 1) % 3] = i
        p[(axis + 2) % 3] = j
        return index(p)
      }
      for (let i = 0; i < steps; i++)
        for (let j = 0; j < steps; j++) {
          const a = at(i, j),
            b = at(i + 1, j),
            c = at(i + 1, j + 1),
            d = at(i, j + 1)
          if ((i + j) % 2) faces.push(...(positive ? [a, b, d, b, c, d] : [a, d, b, b, d, c]))
          else faces.push(...(positive ? [a, b, c, a, c, d] : [a, c, b, a, d, c]))
        }
    }
  const bounds = boundingBox(points)
  const positions = Float32Array.from(
    points,
    (n, i) => ((n - bounds.center[i % 3]) * size[i % 3]) / bounds.size[i % 3],
  )
  return { positions, triangles: Uint32Array.from(faces) }
}

// Flatten only at the project boundary. The modelling kernel accepts the same
// ordinary watertight triangles used by STL, 3MF and the rest of the editor.
export function triangleSoup(surface: Surface) {
  const { positions, triangles } = surface
  const result = new Float32Array(triangles.length * 3)
  for (let i = 0; i < triangles.length; i++) {
    const j = 3 * triangles[i]
    result[i * 3] = positions[j]
    result[i * 3 + 1] = positions[j + 1]
    result[i * 3 + 2] = positions[j + 2]
  }
  return result
}
export function weldSurface(p: ArrayLike<number>, origin: Vec3 = [0, 0, 0]): Surface {
  if (!p.length || p.length % 9 !== 0 || p.length > 9 * maxTriangles) throw Error(tooDense)
  const keys = new Map<string, number>()
  const points: number[] = []
  const triangles = new Uint32Array(p.length / 3)
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i] - origin[0],
      y = p[i + 1] - origin[1],
      z = p[i + 2] - origin[2]
    const key = x + ',' + y + ',' + z
    let id = keys.get(key)
    if (id === undefined) {
      id = points.length / 3
      keys.set(key, id)
      points.push(x, y, z)
    }
    triangles[i / 3] = id
  }
  return { positions: Float32Array.from(points), triangles }
}

export function formFeature(f: Feature, shape: SoftShape) {
  const body = seed(shape, [f.w, f.d, f.h])
  return {
    ...f,
    sculpted: true as const,
    mesh: {
      positions: Array.from(triangleSoup(body)),
      size: [f.w, f.d, f.h] as Vec3,
      center: [0, 0, 0] as Vec3,
    },
  }
}

export function newForm(
  name: string,
  color: string,
  surface: Surface,
  origin: Vec3,
  source?: Feature,
): Feature {
  const { positions } = surface
  const bounds = boundingBox(positions)
  const [w, d, h] = bounds.size.map(round)
  if ([w, d, h].some((v) => !Number.isFinite(v) || v < 0.1 || v > 10000))
    throw Error('Keep each dimension between 0.1 and 10,000 mm.')
  const id = source?.id || uid()
  const a = ((source?.rotation || 0) * Math.PI) / 180
  const [cx, cy, cz] = bounds.center
  const positionsForFile = Array.from(triangleSoup(surface))
  const layers = packLayers(surface)
  if (layers && !validLayers(layers, positionsForFile))
    throw Error('This shape has overlapping vertices. Undo the last edit or bake the visible shape first.')
  // Preserve the position of every untouched vertex. The editable mesh is
  // centered on its new bounds while the origin is in the feature workplane.
  return {
    ...base,
    ...source,
    id,
    body: id,
    name,
    color,
    sculpted: true,
    op: 'new',
    hidden: false,
    x: origin[0] + Math.cos(a) * cx - Math.sin(a) * cy,
    y: origin[1] + Math.sin(a) * cx + Math.cos(a) * cy,
    z: origin[2] + cz - h / 2,
    w,
    d,
    h,
    radius: 0,
    size: 0,
    mesh: {
      positions: positionsForFile,
      size: bounds.size,
      center: bounds.center,
      ...(layers ? { layers } : {}),
    },
  }
}

export function surfaceNormals(
  surface: Surface,
  out: Float32Array = new Float32Array(surface.positions.length),
) {
  const { positions: p, triangles: t } = surface
  out.fill(0)
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3,
      b = t[i + 1] * 3,
      c = t[i + 2] * 3
    const x = p[b] - p[a],
      y = p[b + 1] - p[a + 1],
      z = p[b + 2] - p[a + 2]
    const X = p[c] - p[a],
      Y = p[c + 1] - p[a + 1],
      Z = p[c + 2] - p[a + 2]
    const nx = y * Z - z * Y,
      ny = z * X - x * Z,
      nz = x * Y - y * X
    for (let j = 0; j < 3; j++) {
      const k = t[i + j] * 3
      out[k] += nx
      out[k + 1] += ny
      out[k + 2] += nz
    }
  }
  for (let i = 0; i < out.length; i += 3) {
    const d = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1
    out[i] /= d
    out[i + 1] /= d
    out[i + 2] /= d
  }
  return out
}

// Splitting shared edges preserves the original silhouette and closed topology.
export function subdivide(surface: Surface): Surface {
  if ((surface.triangles.length / 3) * 4 > maxTriangles) throw Error(tooDense)
  const { positions: p, triangles: t } = surface
  const weights = surface.mask && Array.from(surface.mask)
  const displacements = surface.layers?.items.map((row) => Array.from(row.offsets))
  const points = Array.from(p),
    faces = new Uint32Array(t.length * 4)
  const edges = new Map<number, number>()
  function midpoint(a: number, b: number) {
    const key = Math.min(a, b) * p.length + Math.max(a, b)
    const old = edges.get(key)
    if (old !== undefined) return old
    const id = points.length / 3
    if (weights) weights.push((weights[a] + weights[b]) / 2)
    for (const row of displacements || [])
      for (let i = 0; i < 3; i++) row.push((row[3 * a + i] + row[3 * b + i]) / 2)
    edges.set(key, id)
    for (let i = 0; i < 3; i++) points.push((p[3 * a + i] + p[3 * b + i]) / 2)
    return id
  }
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i],
      b = t[i + 1],
      c = t[i + 2]
    const d = midpoint(a, b),
      e = midpoint(b, c),
      f = midpoint(c, a)
    faces.set([a, d, f, d, b, e, f, e, c, d, e, f], i * 4)
  }
  return {
    positions: Float32Array.from(points),
    triangles: faces,
    mask: weights ? Float32Array.from(weights) : undefined,
    layers:
      surface.layers && displacements
        ? {
            active: surface.layers.active,
            items: surface.layers.items.map((row, i) => ({
              ...row,
              offsets: Float32Array.from(displacements[i]),
            })),
          }
        : undefined,
  }
}
