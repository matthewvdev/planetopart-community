import type { Surface } from './surface.ts'
import type { Vec3 } from '../measurements.ts'

// Positions always hold the actual deliverable mesh, including the current
// blend. A layer stores local-space displacements relative to that result.
// Changing a weight applies only its difference, so another layer's marks
// survive and an older reader can still render the visible shape.
export const maxLayers = 8
const maxVertices = 60002
type Settings = { name: string; visible: boolean; amount: number }
export type Layer = Settings & { offsets: Float32Array }
export type Layers = { active: number; items: Layer[] }
// Sparse [first-use vertex index, dx, dy, dz] tuples, in index order.
export type SavedLayers = {
  version: 1
  vertices: number
  active: number
  items: (Settings & { offsets: number[] })[]
}
export type LayerEdit =
  | { kind: 'add' }
  | { kind: 'bake' }
  | { kind: 'remove'; index: number }
  | { kind: 'rename'; index: number; name: string }
  | { kind: 'amount'; index: number; amount: number }
  | { kind: 'visibility'; index: number }

const nameOK = (name: unknown): name is string =>
  typeof name === 'string' && name.trim().length > 0 && name.length <= 40 && !/[\u0000-\u001f\u007f]/.test(name)
const amountOK = (value: number) => Number.isInteger(value) && value >= 0 && value <= 100
const gain = (layer: Settings) => (layer.visible ? layer.amount / 100 : 0)
const allowedOffset = (n: number) => Number.isFinite(n) && Math.abs(n) <= 20000

export function validLayers(saved: SavedLayers, positions: number[]) {
  if (
    !saved ||
    saved.version !== 1 ||
    positions.length > 60000 * 9 ||
    !Number.isInteger(saved.vertices) ||
    saved.vertices < 4 ||
    saved.vertices > maxVertices ||
    !Array.isArray(saved.items) ||
    !saved.items.length ||
    saved.items.length > maxLayers ||
    !Number.isInteger(saved.active) ||
    saved.active < -1 ||
    saved.active >= saved.items.length ||
    (saved.active === -1 && saved.items.length >= maxLayers)
  )
    return false
  for (const row of saved.items) {
    if (
      !row ||
      !nameOK(row.name) ||
      typeof row.visible !== 'boolean' ||
      !amountOK(row.amount) ||
      !Array.isArray(row.offsets) ||
      row.offsets.length > 4 * saved.vertices ||
      row.offsets.length % 4
    )
      return false
    let last = -1
    for (let i = 0; i < row.offsets.length; i += 4) {
      const index = row.offsets[i]
      if (
        !Number.isInteger(index) ||
        index <= last ||
        index >= saved.vertices ||
        !allowedOffset(row.offsets[i + 1]) ||
        !allowedOffset(row.offsets[i + 2]) ||
        !allowedOffset(row.offsets[i + 3])
      )
        return false
      last = index
    }
  }
  // Welding reconstructs vertices in the order first seen in triangle soup.
  const seen = new Set<string>()
  for (let i = 0; i < positions.length; i += 3) {
    seen.add(positions[i] + ',' + positions[i + 1] + ',' + positions[i + 2])
    if (seen.size > saved.vertices) return false
  }
  return seen.size === saved.vertices
}

export function packLayers(surface: Surface): SavedLayers | undefined {
  const stack = surface.layers
  if (!stack?.items.length) return
  const vertices = surface.positions.length / 3
  if (vertices > maxVertices) throw Error('Use a simpler surface to keep editable layers.')
  const order: number[] = []
  const seen = new Uint8Array(vertices)
  for (const index of surface.triangles)
    if (!seen[index]) {
      order.push(index)
      seen[index] = 1
    }
  if (order.length !== vertices) throw Error('Check the surface before saving layers.')
  const items = stack.items.map((row) => {
    const offsets: number[] = []
    for (let i = 0; i < vertices; i++) {
      const j = order[i] * 3
      const x = row.offsets[j],
        y = row.offsets[j + 1],
        z = row.offsets[j + 2]
      if (!allowedOffset(x) || !allowedOffset(y) || !allowedOffset(z))
        throw Error('A layer moved too far. Undo the edit or bake the current shape.')
      if (x !== 0 || y !== 0 || z !== 0) offsets.push(i, x, y, z)
    }
    return { ...row, offsets }
  })
  return { version: 1, vertices, active: stack.active, items }
}

export function restoreLayers(surface: Surface, saved?: SavedLayers) {
  if (!saved) return surface
  if (saved.vertices * 3 !== surface.positions.length)
    throw Error('The saved layers no longer match this surface.')
  surface.layers = {
    active: saved.active,
    items: saved.items.map((row) => {
      const offsets = new Float32Array(surface.positions.length)
      for (let i = 0; i < row.offsets.length; i += 4) {
        const index = 3 * row.offsets[i]
        for (let j = 0; j < 3; j++) offsets[index + j] = row.offsets[i + j + 1]
      }
      return { name: row.name, visible: row.visible, amount: row.amount, offsets }
    }),
  }
  return surface
}

export const layerStrength = (surface: Surface) => {
  const layers = surface.layers
  return layers && layers.active >= 0 ? gain(layers.items[layers.active]) : 1
}

function empty(surface: Surface, name?: string): Layer {
  const names = new Set(surface.layers?.items.map((l) => l.name))
  let n = 1
  while (names.has('Layer ' + n)) n++
  return {
    name: name || 'Layer ' + n,
    visible: true,
    amount: 100,
    offsets: new Float32Array(surface.positions.length),
  }
}

// The history snapshots share immutable stacks. Copy just the edited layer's
// offsets at stroke commit, never on each pointer event or slider movement.
export function recordLayer(surface: Surface, before: Float32Array, name?: string) {
  const stack = surface.layers
  const items = stack?.items.slice() || []
  const index = name || !stack || stack.active === -1 ? items.length : stack.active
  const prev = items[index]
  if (index >= maxLayers || (prev && !gain(prev))) return false
  const row = prev || empty(surface, name)
  const offsets = prev ? prev.offsets.slice() : row.offsets
  const scale = gain(row)
  let changed = false
  for (let i = 0; i < offsets.length; i++) {
    const delta = surface.positions[i] - before[i]
    if (delta !== 0) {
      changed = true
      offsets[i] += delta / scale
    }
  }
  if (!changed) return false
  items[index] = { ...row, offsets }
  surface.layers = { active: index, items }
  return true
}

export function selectLayer(surface: Surface, index: number) {
  const layers = surface.layers
  if (!layers || !Number.isInteger(index) || !layers.items[index]) return false
  surface.layers = { ...layers, active: index }
  return true
}

function adjustSurface(surface: Surface, layer: Layer, factor: number) {
  if (!factor) return
  const p = surface.positions
  const next = new Float32Array(p.length)
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity]
  for (let i = 0; i < p.length; i++) {
    next[i] = p[i] + factor * layer.offsets[i]
    min[i % 3] = Math.min(min[i % 3], next[i])
    max[i % 3] = Math.max(max[i % 3], next[i])
  }
  if (max.some((v, j) => !Number.isFinite(v) || v - min[j] < 0.0995 || v - min[j] > 10000.0005))
    throw Error('This blend would put a dimension outside the sculpt range. Try a different strength.')
  p.set(next)
}

export function editLayer(surface: Surface, edit: LayerEdit) {
  const items = surface.layers?.items.slice() || []
  let active = surface.layers?.active ?? -1
  if (edit.kind === 'bake') {
    if (!items.length) return false
    surface.layers = undefined
    return true
  }
  if (edit.kind === 'add') {
    if (items.length >= maxLayers)
      throw Error('Use up to eight layers. Bake the shape or remove a layer first.')
    active = items.length
    items.push(empty(surface))
  } else {
    const index = edit.index
    const row = items[index]
    if (!row || !Number.isInteger(index)) throw Error('Select a layer first.')
    if (edit.kind === 'remove') {
      adjustSurface(surface, row, -gain(row))
      items.splice(index, 1)
      if (index < active) active--
      else if (index === active) active = Math.min(index, items.length - 1)
    } else {
      let next: Layer
      if (edit.kind === 'rename') {
        if (!nameOK(edit.name)) throw Error('Give the layer a name of up to 40 characters.')
        if (row.name === edit.name.trim()) return false
        next = { ...row, name: edit.name.trim() }
      } else if (edit.kind === 'amount') {
        if (!amountOK(edit.amount)) throw Error('Choose a layer strength from 0 to 100%.')
        if (row.amount === edit.amount) return false
        next = { ...row, amount: edit.amount }
      } else next = { ...row, visible: !row.visible }
      adjustSurface(surface, row, gain(next) - gain(row))
      items[index] = next
    }
  }
  surface.layers = items.length ? { active, items } : undefined
  return true
}

export function scaleLayers(surface: Surface, scale: Vec3) {
  const layers = surface.layers
  if (!layers) return
  surface.layers = {
    active: layers.active,
    items: layers.items.map((row) => ({
      ...row,
      offsets: row.offsets.map((x, i) => x * scale[i % 3]),
    })),
  }
}
