import { base, readDrawing, round, uid, type Drawing, type Feature, type SolidMesh } from '../model.ts'
import { mergeBoundingBoxes, type Vec3 } from '../measurements.ts'
import { exampleSolids } from '../kernel.ts'
import { maxFile } from '../exportLimits.ts'
import { maxTriangles as brushLimit } from '../sculpt/surface.ts'
import { readScene, type SceneData, type ScenePart } from './glbImport.ts'
import { ensure } from './glbRead.ts'

export type ScenePreview = SceneData & { meshes: SolidMesh[] }
export type SceneChoices = {
  selected?: ReadonlySet<string>
  length?: number
  keepPosition?: boolean
  keepLayers?: boolean
}
export const selectionBox = (parts: ScenePart[]) => mergeBoundingBoxes(parts.map((p) => p.box))

export function placement(parts: ScenePart[], choices: SceneChoices = {}) {
  ensure(parts.length, 'Choose at least one closed body.')
  const box = selectionBox(parts)
  const scale = choices.length === undefined ? 1 : choices.length / Math.max(...box.size)
  ensure(Number.isFinite(scale) && scale > 0, 'Enter a positive length in millimeters.')
  const origin: Vec3 = choices.keepPosition === false ? [box.center[0], box.center[1], box.min[2]] : [0, 0, 0]
  for (const p of parts) {
    if (p.issue) throw Error(p.issue)
    ensure(
      p.box.size.every((v) => v * scale >= 0.1 - 0.00001 && v * scale <= 10000 + 0.00001),
      'Resize the selection so each body measures between 0.1 and 10,000 mm on every axis.',
    )
    ensure(
      p.box.center.every((x, i) => Math.abs((x - origin[i]) * scale) < 990000),
      'This selection is far from the origin. Choose Center on grid or reduce its size.',
    )
  }
  return { scale, origin, size: box.size.map((v) => v * scale) as Vec3 }
}
function body(p: ScenePart, scale: number, origin: Vec3, keepLayers: boolean): Feature {
  const size = p.box.size.map((x) => x * scale) as Vec3
  const [w, d, h] = size.map(round)
  const local = p.box.center
  const center = local.map((x, i) => (x - origin[i]) * scale)
  const layers =
    keepLayers && p.layers
      ? {
          ...p.layers,
          items: p.layers.items.map((l) => ({
            ...l,
            offsets: l.offsets.map((x, i) => {
              if (i % 4 === 0) return x
              const v = x * scale
              ensure(Math.abs(v) <= 20000, 'Reduce the size or turn off editable layers to import this shape.')
              return v
            }),
          })),
        }
      : undefined
  return {
    ...base,
    id: p.id,
    body: p.id,
    name: p.name,
    color: p.color,
    w,
    d,
    h,
    x: center[0],
    y: center[1],
    z: center[2] - h / 2,
    radius: 0,
    size: 0,
    ...(p.points.length <= brushLimit * 9 ? { sculpted: true as const } : {}),
    mesh: {
      format: 'glb',
      size,
      center: [0, 0, 0],
      positions: Array.from(p.points, (x, i) => (x - local[i % 3]) * scale),
      ...(layers ? { layers } : {}),
    },
  }
}

export async function inspectScene(file: File): Promise<ScenePreview> {
  ensure(file.size <= maxFile, 'Choose a GLB up to 16 MB.')
  const scene = readScene(await file.arrayBuffer(), file.name)
  const meshes: SolidMesh[] = []
  // Test bodies independently. A display panel or floor plane in a Blender
  // scene should not prevent someone from recovering the actual solid parts.
  for (const part of scene.parts) {
    if (part.box.size.some((v) => v < 1e-10)) {
      part.issue = 'Flat mesh'
      continue
    }
    try {
      const span = Math.max(...part.box.size)
      const scale = span > 10000 || Math.min(...part.box.size) < 0.1 ? 100 / span : 1
      const [mesh] = exampleSolids([body(part, scale, part.box.center, false)])
      if (!mesh || mesh.volume <= 0) throw Error()
      // Centered previews use the source file sizes and positions. More
      // precise double coordinates are retained for the actual import.
      for (let i = 0; i < mesh.positions.length; i++)
        mesh.positions[i] = mesh.positions[i] / scale + part.box.center[i % 3]
      for (let i = 0; i < mesh.edges.length; i++) mesh.edges[i] = mesh.edges[i] / scale + part.box.center[i % 3]
      mesh.volume /= scale ** 3
      mesh.owners = []
      delete mesh.patches
      meshes.push(mesh)
    } catch {
      part.issue = 'Open or inconsistent mesh'
    }
  }
  ensure(meshes.length, 'This GLB has no closed solids. Seal open edges and export the mesh again.')
  return { ...scene, meshes }
}

export function sceneDrawing(scene: SceneData, choices: SceneChoices = {}): Drawing {
  const parts = scene.parts.filter((p) => (choices.selected ? choices.selected.has(p.id) : !p.issue))
  const { scale, origin } = placement(parts, choices)
  const features = parts.map((p) => body(p, scale, origin, choices.keepLayers !== false))
  const doc = readDrawing({
    id: uid(),
    name: scene.name,
    modified: Date.now(),
    features,
    selected: features[0].id,
  })
  ensure(
    exampleSolids(doc.features).length === doc.features.length,
    'Check the closed bodies at the selected scale.',
  )
  return doc
}
