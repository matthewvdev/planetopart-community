import { copyParts } from './mechanicalRecords.ts'
import { artworkFile, type ArtworkOptions } from './artwork.ts'
import { isPicture } from './pictureFile.ts'
import type { DxfReport } from './dxfBlocks.ts'
import { encodeBytes } from './edgeFinish.ts'
import { maxProjectBytes, projectBlob, projectText, packedDrawing } from './projectIO.ts'
import { mergeParameters } from './variables.ts'
import type { WireSketch } from './pathTypes.ts'
import { STLLoader } from 'three/addons/loaders/STLLoader.js'
import { type Feature, type Drawing, uid, base, readDrawing, round } from './model.ts'
import { importDXF } from './dxf.ts'
import { buildSolids } from './kernel.ts'
import { boundingBox } from './measurements.ts'

import { maxFile, maxTriangles } from './exportLimits.ts'
type ReadSTEP = (
  file: Blob,
) => Promise<{ positions: Float32Array; resolution?: number; parts?: number[]; bounds?: number[][] }>
export type ImportOptions = {
  keepPosition?: boolean
  separate?: boolean
  dxf?: DxfReport
  svg?: ArtworkOptions
}
async function solids(
  file: File,
  name: string,
  step: boolean,
  options: ImportOptions,
  read?: ReadSTEP,
): Promise<Feature[]> {
  let lengths: number[] | undefined, bounds: number[][] | undefined
  let positions: Float32Array, sourceSTEP: string | undefined, resolution: number | undefined
  if (step) {
    const preview = await (read ?? (await import('./step.ts')).importSTEP)(file)
    positions = preview.positions
    lengths = preview.parts
    bounds = preview.bounds
    resolution = preview.resolution
    sourceSTEP = 'data:application/step;base64,' + encodeBytes(new Uint8Array(await file.arrayBuffer()))
  } else {
    const bytes = await file.arrayBuffer()
    if (bytes.byteLength < 15) throw Error('The STL file is incomplete.')
    const n = bytes.byteLength >= 84 ? new DataView(bytes).getUint32(80, true) : 0
    const binary = n * 50 + 84 === bytes.byteLength
    if (!binary && !/^\s*solid/i.test(new TextDecoder().decode(bytes.slice(0, 160))))
      throw Error('Invalid binary STL. Re-export the model and try again.')
    if (binary && n > maxTriangles) throw Error('Choose an STL with fewer than 150,000 triangles.')
    const geometry = new STLLoader().parse(bytes)
    positions = Float32Array.from(geometry.getAttribute('position').array)
    geometry.dispose()
  }
  if (
    !positions.length ||
    positions.length > 9 * maxTriangles ||
    positions.length % 9 !== 0 ||
    !positions.every(Number.isFinite)
  )
    throw Error('Choose a closed solid with at most 150,000 triangles.')
  const pieces = options.separate !== false && lengths && lengths.length > 1 ? lengths : [positions.length]
  if (pieces.length > 500)
    throw Error('Over 500 solids. Turn off Separate STEP solids to import this as one body.')
  const all = boundingBox(bounds?.flat() ?? positions)
  const original = options.keepPosition !== false
  const shift = original ? [0, 0, 0] : [all.center[0], all.center[1], all.min[2]]
  let start = 0
  const features = pieces.map((n, i): Feature => {
    const chunk = positions.subarray(start, start + n)
    start += n
    const { center, size } = pieces.length === 1 ? all : boundingBox(bounds?.[i] ?? chunk)
    if (size.some((d) => d < 0.1 - 0.00001 || d > 10000))
      throw Error('Supported dimensions range from 0.1 to 10,000 mm.')
    if (center.some((x, k) => Math.abs(x - shift[k]) >= 990000))
      throw Error('Too far from origin. Choose Center on grid when importing.')
    const id = uid()
    const h = round(size[2])
    const partName = pieces.length > 1 ? name.slice(0, 41) + ' · ' + (i + 1) : name.slice(0, 48)
    return {
      ...base,
      id,
      body: id,
      name: partName,
      x: center[0] - shift[0],
      y: center[1] - shift[1],
      z: center[2] - shift[2] - h / 2,
      w: round(size[0]),
      d: round(size[1]),
      h,
      radius: 0,
      size: 0,
      mesh: { positions: Array.from(chunk), center, size, ...(resolution ? { resolution } : {}) },
      sourceSTEP,
      ...(pieces.length > 1 ? { sourcePart: i } : {}),
    }
  })
  if (start !== positions.length || buildSolids(features).length !== features.length)
    throw Error('A body has no visible material. Choose a closed solid.')
  return features
}
export function exportProject(doc: Drawing) {
  // Refuse a broken model before prompting the OS for a destination.
  readDrawing(doc)
  return projectBlob(doc)
}
export async function openFile(file: File, read?: ReadSTEP, options: ImportOptions = {}): Promise<Drawing> {
  const name = file.name.replace(/\.[^.]*$/, '').slice(0, 64) || 'Imported design'
  const ext = file.name.split('.').pop()!.toLowerCase()
  if (ext === 'glb') {
    const { inspectScene, sceneDrawing } = await import('./exchange/scene.ts')
    const scene = await inspectScene(file)
    if (scene.parts.some((p) => p.issue)) throw Error('Review the GLB separately to choose closed bodies.')
    return sceneDrawing(scene, options)
  }
  // A prototype backup may have a different extension. Only try it as a
  // project if it looks like JSON. Leave named interchange formats alone.
  const project =
    ext === 'json' ||
    ext === 'planetopart' ||
    (!['dxf', 'svg', 'step', 'stp', 'stl'].includes(ext) && /^\s*\{/.test(await file.slice(0, 256).text()))
  if (project) {
    const raw = JSON.parse(await projectText(file))
    const doc = readDrawing(raw)
    if (file.size > maxProjectBytes && !raw.geometryEncoding) return readDrawing(packedDrawing(doc))
    return doc
  }
  if (file.size > maxFile) throw Error('Model files can be up to 16 MB.')
  if (ext === 'svg' || isPicture(file.name)) return artworkFile(file, options.svg || {})
  const paths: WireSketch[] = []
  const features =
    ext === 'dxf'
      ? importDXF(await file.text(), paths, options.dxf)
      : await solids(file, name, ext === 'step' || ext === 'stp', options, read)
  return {
    id: uid(),
    name,
    features,
    ...(paths.length ? { paths } : {}),
    modified: Date.now(),
    selected: features[0]?.id || '',
  }
}
// Load all files before committing any change. When requested, center the
// complete set once so separate documents keep the same coordinate frame.
export async function openFiles(
  files: File[],
  options: ImportOptions = {},
  read?: ReadSTEP,
  status?: (s: string) => void,
): Promise<Drawing> {
  if (!files.length) throw Error('Choose at least one file.')
  if (files.length > 500) throw Error('Choose up to 500 files.')
  if (files.length > 1 && files.reduce((n, f) => n + f.size, 0) > maxProjectBytes)
    throw Error('The combined import exceeds 80 MB. Select fewer parts.')
  if (files.length === 1) return openFile(files[0], read, options)
  if (files.some((file) => !/[.](ste?p|stl)$/i.test(file.name)))
    throw Error('Select STEP and STL files together. Open a project or drawing separately.')
  let assembly: Drawing | undefined
  for (const [i, file] of files.entries()) {
    status?.('Reading file ' + (i + 1) + ' of ' + files.length + ' · ' + file.name)
    const part = await openFile(file, read, { ...options, keepPosition: true })
    if (!assembly) assembly = { ...part, name: (part.name + ' assembly').slice(0, 64) }
    else {
      if (assembly.features.length + part.features.length > 500)
        throw Error('These files contain more than 500 parts. Choose fewer files or group STEP solids.')
      assembly.features.push(...part.features)
    }
  }
  const doc = assembly!
  if (options.keepPosition === false) {
    const span = (axis: number, sign: 1 | -1) =>
      Math.max(...doc.features.map((f) => sign * f.mesh!.center[axis] + f.mesh!.size[axis] / 2))
    const x = (span(0, 1) - span(0, -1)) / 2,
      y = (span(1, 1) - span(1, -1)) / 2,
      z = -span(2, -1)
    doc.features = doc.features.map((f) => ({ ...f, x: f.x - x, y: f.y - y, z: f.z - z }))
  }
  return doc
}
export function appendDrawing(target: Drawing, source: Drawing): Partial<Drawing> {
  if (
    target.features.length + source.features.length > 500 ||
    (target.paths?.length || 0) + (source.paths?.length || 0) > 100
  )
    throw new Error('Open as a new project to stay within 500 items.')
  if ((target.combines?.length || 0) + (source.combines?.length || 0) > 500)
    throw new Error('Open as a new project to stay within 500 Combine operations.')
  if ((target.planes?.length || 0) + (source.planes?.length || 0) > 100)
    throw Error('This project would have more than 100 construction planes.')
  const ids = new Map(source.features.map((f) => [f.id, uid()]))
  const stepIds = new Map(source.combines?.map((c) => [c.id, uid()]))
  const pathIds = new Map(source.paths?.map((s) => [s.id, uid()]))
  const fs = source.features.map((f) => ({
    ...f,
    pathLink: f.pathLink
      ? {
          ...f.pathLink,
          path: pathIds.get(f.pathLink.path)!,
          holes: f.pathLink.holes.map((id) => ids.get(id)!),
        }
      : undefined,
    id: ids.get(f.id)!,
    after: f.after ? stepIds.get(f.after) : undefined,
    on: f.on && { ...f.on, of: f.on.of.replace(/^[^~]+/, (k) => ids.get(k)!) },
    body: ids.get(f.body)!,
    support: f.support ? ids.get(f.support) : undefined,
  }))
  const cs = (source.combines || []).map((c) => ({
    ...c,
    id: stepIds.get(c.id)!,
    a: ids.get(c.a)!,
    b: ids.get(c.b)!,
  }))
  return {
    ...copyParts(target, source, ids),
    ...mergeParameters(target, source, ids, pathIds),
    ...(source.planes?.length
      ? { planes: [...(target.planes || []), ...source.planes.map((p) => ({ ...p, id: uid() }))] }
      : {}),
    ...(source.paths?.length
      ? {
          paths: [
            ...(target.paths || []),
            ...source.paths.map((p) => ({
              ...p,
              id: pathIds.get(p.id)!,
              on: p.on && { ...p.on, of: p.on.of.replace(/^[^~]+/, (k) => ids.get(k)!) },
              support: p.support ? ids.get(p.support) : undefined,
            })),
          ],
        }
      : {}),
    features: [...target.features, ...fs],
    combines: [...(target.combines || []), ...cs],
    selected: ids.get(source.selected) || fs[0]?.id || '',
  }
}
