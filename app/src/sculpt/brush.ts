import { type Layers, type LayerEdit, editLayer, recordLayer, layerStrength } from './layers.ts'
import { surfaceNormals, type Surface } from './surface.ts'
import { boundingBox, type Vec3 } from '../measurements.ts'

export type Mode = 'raise' | 'carve' | 'smooth' | 'flatten' | 'grab' | 'pinch'
export type Symmetry = 'off' | 'x' | 'y' | 'z'
export type MaskAction = 'paint' | 'erase'
export type Brush = { mode: Mode; radius: number; strength: number; mirror: Symmetry; mask?: MaskAction }
export type Stamp = { point: Vec3; normal: Vec3; pressure: number; delta?: Vec3 }

function adjacent(mesh: Surface) {
  const rows = Array.from({ length: mesh.positions.length / 3 }, () => new Set<number>())
  const t = mesh.triangles
  for (let i = 0; i < t.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = t[i + k],
        b = t[i + ((k + 1) % 3)]
      rows[a].add(b)
      rows[b].add(a)
    }
  return rows.map((row) => Array.from(row))
}

// A face may move in 3D but cannot collapse or flip through itself in a
// single stroke. Back off locally if the requested strength is too large.
function stable(t: Uint32Array, p: Float32Array, next: Float32Array, touched: Uint8Array) {
  for (let i = 0; i < t.length; i += 3) {
    if (!touched[t[i]] && !touched[t[i + 1]] && !touched[t[i + 2]]) continue
    const a = t[i] * 3,
      b = t[i + 1] * 3,
      c = t[i + 2] * 3
    const x = p[b] - p[a],
      y = p[b + 1] - p[a + 1],
      z = p[b + 2] - p[a + 2]
    const u = p[c] - p[a],
      v = p[c + 1] - p[a + 1],
      w = p[c + 2] - p[a + 2]
    const nx = y * w - z * v,
      ny = z * u - x * w,
      nz = x * v - y * u
    const X = next[b] - next[a],
      Y = next[b + 1] - next[a + 1],
      Z = next[b + 2] - next[a + 2]
    const U = next[c] - next[a],
      V = next[c + 1] - next[a + 1],
      W = next[c + 2] - next[a + 2]
    const dot = nx * (Y * W - Z * V) + ny * (Z * U - X * W) + nz * (X * V - Y * U)
    if (!(dot > (nx * nx + ny * ny + nz * nz) * 0.035)) return false
  }
  return true
}

export class SculptBrush {
  surface: Surface
  mask: Float32Array
  normals: Float32Array
  private links: number[][]
  private scratch: Float32Array
  private touched: Uint8Array
  constructor(surface: Surface) {
    this.surface = surface
    this.mask = surface.mask ??= new Float32Array(surface.positions.length / 3)
    this.links = adjacent(surface)
    this.normals = surfaceNormals(surface)
    this.scratch = new Float32Array(surface.positions.length)
    this.touched = new Uint8Array(surface.positions.length / 3)
  }
  refresh() {
    surfaceNormals(this.surface, this.normals)
  }
  stamp({ mode, radius, mirror, strength, mask }: Brush, { point, normal, pressure, delta }: Stamp) {
    if (
      !(radius > 0) ||
      !(strength > 0) ||
      !(pressure > 0) ||
      ![radius, strength, pressure, ...point, ...normal, ...(delta || [])].every(Number.isFinite)
    )
      return false
    if (!mask && mode === 'grab' && !delta) return false
    const gain = Math.min(1, strength) * Math.min(1, pressure)
    const axis = { off: -1, x: 0, y: 1, z: 2 }[mirror]
    const { positions: p, triangles: t } = this.surface
    const next = this.scratch,
      n = this.normals
    const r2 = radius * radius
    const tip = (v: Vec3): Vec3 => [
      axis === 0 ? -v[0] : v[0],
      axis === 1 ? -v[1] : v[1],
      axis === 2 ? -v[2] : v[2],
    ]
    const other = tip(point),
      flip = tip(normal),
      move = delta && tip(delta)
    let changed = false
    next.set(p)
    this.touched.fill(0)
    for (let i = 0; i < p.length; i += 3) {
      // Nearest mirrored stamp wins, so a stroke over the symmetry plane
      // has the same strength as a stroke on one side.
      const mirrored = axis >= 0 && (point[axis] === 0 ? p[i + axis] < 0 : p[i + axis] * point[axis] < 0)
      const center = mirrored ? other : point,
        direction = mirrored ? flip : normal
      const x = p[i] - center[0],
        y = p[i + 1] - center[1],
        z = p[i + 2] - center[2]
      const d2 = x * x + y * y + z * z
      if (d2 >= r2) continue
      const dot = n[i] * direction[0] + n[i + 1] * direction[1] + n[i + 2] * direction[2]
      if (dot <= -0.05) continue
      const q = 1 - d2 / r2
      const vertex = i / 3
      const protection = this.mask[vertex]
      if (mask) {
        // A strong central patch remains stationary. A feathered border
        // avoids a sharp crease between protected and moving material.
        const amount = Math.min(1, 2.75 * q * q * gain * Math.min(1, (dot + 0.05) * 2.5))
        this.mask[vertex] =
          mask === 'paint' ? Math.min(1, protection + amount) : Math.max(0, protection - amount)
        if (this.mask[vertex] !== protection) changed = true
        continue
      }
      if (protection === 1) continue
      const weight = q * q * gain * Math.min(1, (dot + 0.05) * 2.5) * (1 - protection)
      const depth = x * direction[0] + y * direction[1] + z * direction[2]
      const neighbors = this.links[i / 3]
      for (let j = 0; j < 3; j++) {
        const k = i + j
        let offset = 0
        switch (mode) {
          case 'smooth': {
            let sum = 0
            for (const b of neighbors) sum += p[3 * b + j]
            if (neighbors.length) offset = (sum / neighbors.length - p[k]) * 0.95
            break
          }
          case 'flatten':
            offset = -depth * direction[j] * 0.65
            break
          case 'pinch':
            offset = (center[j] - p[k] + depth * direction[j]) * 0.18
            break
          case 'grab':
            offset = (mirrored ? move! : delta!)[j] * 1.8
            break
          default:
            offset = n[k] * radius * (mode === 'raise' ? 0.105 : -0.105)
        }
        if (axis === j) {
          // Keep the mirror seam fixed along its normal, including a Grab
          // that starts exactly on the seam.
          if (Math.abs(p[k]) < 1e-7) continue
          if (mode === 'grab' || mode === 'pinch') {
            offset *= Math.min(1, Math.abs(p[k]) / (radius * 0.18))
          }
        }
        next[k] = p[k] + offset * weight
        if (next[k] !== p[k]) {
          this.touched[i / 3] = 1
          changed = true
        }
      }
    }
    if (!changed) return false
    if (mask) return true
    let step = 0
    while (!stable(t, p, next, this.touched)) {
      if (++step > 7) return false
      for (let i = 0; i < p.length; i++) next[i] = (p[i] + next[i]) * 0.5
    }
    p.set(next)
    this.refresh()
    return true
  }
}

type State = { p: Float32Array; weights: Float32Array; layers?: Layers }
export class StrokeHistory {
  private before?: State
  private drawing = false
  private past: State[] = []
  private future: State[] = []
  brush: SculptBrush
  limit: number
  constructor(surface: Surface) {
    this.brush = new SculptBrush(surface)
    this.limit = Math.min(
      50,
      Math.max(
        5,
        Math.floor((18 * 1024 * 1024) / (surface.positions.byteLength * 2 + this.brush.mask.byteLength)),
      ),
    )
  }
  get surface() {
    return this.brush.surface
  }
  get active() {
    return !!this.before
  }
  get canUndo() {
    return this.past.length > 0
  }
  get canRedo() {
    return this.future.length > 0
  }
  private copy(): State {
    return { p: this.surface.positions.slice(), weights: this.brush.mask.slice(), layers: this.surface.layers }
  }
  private restore(state: State) {
    this.surface.positions.set(state.p)
    this.brush.mask.set(state.weights)
    this.surface.layers = state.layers
    this.brush.refresh()
  }
  begin() {
    if (!this.before) this.before = this.copy()
  }
  addMask(weights: Float32Array) {
    const mask = this.brush.mask
    if (weights.length !== mask.length || !weights.every((w) => w >= 0 && w <= 1))
      throw Error('The surface changed. Create the mask again.')
    this.cancel()
    this.begin()
    for (let i = 0; i < mask.length; i++) mask[i] = Math.max(mask[i], weights[i])
    return this.commit()
  }
  protect(action: 'base' | 'clear' | 'invert') {
    this.cancel()
    this.begin()
    const { positions } = this.surface
    const { min, size } = boundingBox(positions)
    const mask = this.brush.mask
    for (let i = 0; i < mask.length; i++) {
      if (action === 'base') {
        const z = (positions[i * 3 + 2] - min[2]) / Math.max(1e-7, size[2])
        mask[i] = Math.max(mask[i], Math.min(1, (0.16 - z) / 0.08))
      } else mask[i] = action === 'clear' ? 0 : 1 - mask[i]
    }
    return this.commit()
  }
  // One undo step for a complete slider gesture. Blend against the
  // starting mesh on every input event to avoid cumulative rounding drift.
  layer(edit: LayerEdit, preview = false) {
    if (!preview) this.cancel()
    this.begin()
    const state = this.before!
    try {
      this.surface.positions.set(state.p)
      this.surface.layers = state.layers
      editLayer(this.surface, edit)
      this.brush.refresh()
      if (!preview) return this.commit()
      return true
    } catch (error) {
      this.cancel()
      throw error
    }
  }
  apply(brush: Brush, stamp: Stamp) {
    const weight = brush.mask ? 1 : layerStrength(this.surface)
    if (!weight) return false
    this.begin()
    if (!brush.mask) this.drawing = true
    if (!brush.mask && brush.mode === 'grab') {
      this.surface.positions.set(this.before!.p)
      this.brush.refresh()
    }
    return this.brush.stamp(weight === 1 ? brush : { ...brush, strength: brush.strength * weight }, stamp)
  }
  commit() {
    const old = this.before
    this.before = undefined
    if (old && this.drawing) recordLayer(this.surface, old.p)
    this.drawing = false
    if (
      !old ||
      (old.layers === this.surface.layers &&
        !old.p.some((n, i) => n !== this.surface.positions[i]) &&
        !old.weights.some((n, i) => n !== this.brush.mask[i]))
    )
      return false
    this.past.push(old)
    if (this.past.length > this.limit) this.past.shift()
    this.future = []
    return true
  }
  cancel() {
    this.drawing = false
    if (!this.before) return
    this.restore(this.before)
    this.before = undefined
  }
  undo(redo = false) {
    this.cancel()
    const dest = redo ? this.past : this.future
    const source = redo ? this.future : this.past
    const state = source.pop()
    if (!state) return false
    dest.push(this.copy())
    this.restore(state)
    return true
  }
}
