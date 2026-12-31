// Binary glTF 2.0. Scene export is a snapshot of visible results only.
// Layer export is a separate explicit action in Sculpt, before CAD cuts.
import { BufferAttribute, BufferGeometry } from 'three'
import type { Feature, SolidMesh } from '../model.ts'
import { boundingBox, type Vec3 } from '../measurements.ts'
import { toWorld } from '../planes.ts'
import { weldSurface } from '../sculpt/surface.ts'
import { restoreLayers } from '../sculpt/layers.ts'

type Part = {
  name: string
  color: string
  pivot: Vec3
  positions: Float32Array
  indices: Uint32Array
  smooth: boolean
  layers?: { name: string; amount: number; visible: boolean; delta: Float32Array }[]
}
const metres = ([x, y, z]: Vec3): Vec3 => [x / 1000, z / 1000, -y / 1000]
const linear = (srgb: number) => (srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4))
function colorFactors(hex: string) {
  const valid = /^#[a-f0-9]{6}$/i.test(hex) ? hex : '#759bdb'
  return [...[1, 3, 5].map((n) => linear(parseInt(valid.slice(n, n + 2), 16) / 255)), 1]
}
function normals(positions: Float32Array, indices: Uint32Array) {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(positions, 3))
  g.setIndex(new BufferAttribute(indices, 1))
  g.computeVertexNormals()
  const n = g.getAttribute('normal').array as Float32Array
  // Unused or degenerate vertices still require unit normals in a GLB.
  for (let i = 0; i < n.length; i += 3) if (!n[i] && !n[i + 1] && !n[i + 2]) n[i + 1] = 1
  g.dispose()
  return n
}

function encode(parts: Part[]) {
  if (!parts.length) throw Error('Choose a visible body to export.')
  const nodes: object[] = [],
    materials: object[] = [],
    meshes: object[] = [],
    accessors: object[] = [],
    bufferViews: object[] = []
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let offset = 0
  const write = (arr: Float32Array | Uint32Array, position = false) => {
    const index = arr instanceof Uint32Array
    if (!arr.length || (!index && arr.length % 3 !== 0) || !arr.every(Number.isFinite))
      throw Error('Check the mesh coordinates before exporting.')
    const view = bufferViews.length
    bufferViews.push({
      buffer: 0,
      byteOffset: offset,
      byteLength: arr.byteLength,
      target: index ? 34963 : 34962,
    })
    chunks.push(new Uint8Array(arr.buffer as ArrayBuffer, arr.byteOffset, arr.byteLength))
    offset += arr.byteLength
    const bounds = position ? boundingBox(arr) : undefined
    accessors.push({
      bufferView: view,
      componentType: index ? 5125 : 5126,
      count: index ? arr.length : arr.length / 3,
      type: index ? 'SCALAR' : 'VEC3',
      ...(bounds ? { min: bounds.min, max: bounds.max } : {}),
    })
    return accessors.length - 1
  }
  for (const [i, part] of parts.entries()) {
    const { name, color, positions, indices, pivot, layers = [] } = part
    const normal = part.smooth ? normals(positions, indices) : undefined
    const attributes = { POSITION: write(positions, true), ...(normal ? { NORMAL: write(normal) } : {}) }
    materials.push({
      name: color,
      pbrMetallicRoughness: { baseColorFactor: colorFactors(color), metallicFactor: 0, roughnessFactor: 0.52 },
    })
    const weights = layers.map((l) => (l.visible ? l.amount / 100 : 0))
    const targets = layers.map((l) => {
      const target = { POSITION: write(l.delta, true) }
      if (!normal) return target
      const next = normals(
        positions.map((v, j) => v + l.delta[j]),
        indices,
      )
      return { ...target, NORMAL: write(next.map((v, j) => v - normal[j])) }
    })
    meshes.push({
      name,
      primitives: [
        { attributes, indices: write(indices), material: i, ...(targets.length ? { targets } : {}) },
      ],
      ...(layers.length
        ? {
            weights,
            extras: {
              targetNames: layers.map((l) => l.name),
              // Preserve the slider position of a muted layer on direct re-import.
              planeToPartMuted: layers.map((l) => (l.visible ? null : l.amount)),
            },
          }
        : {}),
    })
    nodes.push({ name, mesh: i, translation: metres(pivot) })
  }
  const json = new TextEncoder().encode(
    JSON.stringify({
      asset: { version: '2.0', generator: 'PlaneToPart' },
      scene: 0,
      scenes: [{ nodes: nodes.map((_, i) => i) }],
      nodes,
      meshes,
      materials,
      buffers: [{ byteLength: offset }],
      bufferViews,
      accessors,
    }),
  )
  const padded = (json.length + 3) & ~3
  const header = new Uint8Array(28 + padded)
  const v = new DataView(header.buffer)
  v.setUint32(0, 0x46546c67, true)
  v.setUint32(4, 2, true)
  v.setUint32(8, header.length + offset, true)
  v.setUint32(12, padded, true)
  v.setUint32(16, 0x4e4f534a, true)
  header.set(json, 20)
  header.fill(32, 20 + json.length, 20 + padded)
  v.setUint32(20 + padded, offset, true)
  v.setUint32(24 + padded, 0x004e4942, true)
  return new Blob([header, ...chunks], { type: 'model/gltf-binary' })
}

// Blender rounds very small translation channels to zero on export.
// Put that residual in the local vertices, preserving the exact geometry.
const stablePivot = (center: Vec3) => center.map((v) => (Math.abs(v) < 0.01 ? 0 : v)) as Vec3

// Index the final tessellation by position, not face. Coincident edges
// stay connected when imported into an editor for direct manipulation.
export function exportScene(features: Feature[], meshes: SolidMesh[]) {
  const info = new Map(features.map((f) => [f.id, f]))
  if (meshes.reduce((n, m) => n + m.positions.length, 0) > 9 * 500000)
    throw Error('Select fewer bodies for a GLB of up to 500,000 triangles.')
  return encode(
    meshes.map((mesh, i): Part => {
      const feature = info.get(mesh.id)
      const p = mesh.positions
      if (!p.length || p.length % 9) throw Error('The selected body has no complete faces.')
      const pivot = stablePivot(boundingBox(p).center)
      const ids = new Map<string, number>()
      const points: number[] = []
      const indices = new Uint32Array(p.length / 3)
      for (let j = 0; j < p.length; j += 3) {
        const key = p[j] + ',' + p[j + 1] + ',' + p[j + 2]
        let id = ids.get(key)
        if (id === undefined) {
          id = ids.size
          ids.set(key, id)
          points.push(...metres([p[j] - pivot[0], p[j + 1] - pivot[1], p[j + 2] - pivot[2]]))
        }
        indices[j / 3] = id
      }
      return {
        name: feature?.name || 'Body ' + (i + 1),
        color: feature?.color || '#759bdb',
        smooth: !!feature?.sculpted,
        pivot,
        positions: Float32Array.from(points),
        indices,
      }
    }),
  )
}

export function exportLayeredSculpt(f: Feature) {
  if (!f.sculpted || !f.mesh) throw Error('Choose a sculpted body first.')
  const { mesh } = f
  const surface = restoreLayers(weldSurface(mesh.positions, mesh.center), mesh.layers)
  const { positions, triangles } = surface
  const angle = (f.rotation * Math.PI) / 180
  const c = Math.cos(angle),
    s = Math.sin(angle)
  const axes = [toWorld(f.plane, [c, s, 0]), toWorld(f.plane, [-s, c, 0]), toWorld(f.plane, [0, 0, 1])].map(
    metres,
  )
  const convert = (src: Float32Array | Float64Array) => {
    const dest = new Float32Array(src.length)
    for (let i = 0; i < src.length; i += 3)
      for (let j = 0; j < 3; j++)
        dest[i + j] = axes[0][j] * src[i] + axes[1][j] * src[i + 1] + axes[2][j] * src[i + 2]
    return dest
  }
  const basis = Float64Array.from(positions)
  const layers = (surface.layers?.items || []).map(({ name, amount, visible, offsets }) => {
    if (visible) for (let i = 0; i < basis.length; i++) basis[i] -= (offsets[i] * amount) / 100
    return { name, amount, visible, delta: convert(offsets) }
  })
  const center = toWorld(f.plane, [f.x, f.y, f.z + f.h / 2])
  const pivot = stablePivot(center)
  const shift = metres(center.map((v, i) => v - pivot[i]) as Vec3)
  const positionsForFile = convert(basis)
  for (let i = 0; i < positionsForFile.length; i++) positionsForFile[i] += shift[i % 3]
  return encode([
    {
      name: f.name,
      color: f.color,
      smooth: true,
      pivot,
      indices: triangles,
      positions: positionsForFile,
      layers,
    },
  ])
}
