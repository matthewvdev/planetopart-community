import { advancedFinish } from './edgeProfile.ts'
import { cutGroups } from './cutGroups.ts'
import { finishFace } from './faceEngine.ts'
import type { FaceOperation } from './faceOperation.ts'
import { edgeNeighbors } from './edgeNeighbors.ts'
import { draftCap } from './extrusion.ts'
import { drillLevels } from './drill.ts'
import { operations } from './timeline.ts'
import { turnOf, type Plane as SketchPlane } from './planes.ts'
/** Imported on demand. Rebuild the design as B-rep surfaces, independent of display tessellation. */
import { validSweep, type Sweep } from './pathTypes.ts'
import { startOf, endOf, pointAt, lengthOf, distance, tangentAt, type Pt } from './sketchTools.ts'
import { inChain, trueEdges, type Edge as Exact } from './smooth.ts'
import { outlineRings, outlinesOf } from './profileOutlines.ts'
import { inRing, ringArea } from './outlines.ts'
import initOC from 'replicad-opencascadejs'
import {
  assembleWire,
  Edge,
  makeCircle,
  makeEllipseArc,
  makeLine,
  makeThreePointArc,
  Sketch,
  exportSTEP as writeSTEP,
  importSTEP as readSTEP,
  getOC,
  BoundingBox,
  makeBaseBox,
  genericSweep,
  makeSolid,
  makeFace,
  addHolesInFace,
  basicFaceExtrusion,
  revolution,
  Vector,
  Shell,
  makeCompound,
  makeCylinder,
  makePolygon,
  measureVolume,
  loft,
  type Wire,
  Plane,
  setOC,
  Sketcher,
  sketchCircle,
  sketchRoundedRectangle,
  type EdgeFinder,
  type Shape3D,
} from 'replicad'
import { expand, base, validLoft, type Loft, type EdgeFinish, type Combine, type Feature } from './model.ts'

let ready: Promise<void> | undefined
export async function loadKernel() {
  // Vite rewrites the factory's own new URL(..., import.meta.url) for both
  // PWA and single-file builds. A second wasm import duplicates the inline asset.
  ready ??= initOC({ print: () => {} }).then(setOC)
  try {
    await ready
  } catch (error) {
    ready = undefined
    throw new Error('Could not load the STEP engine. Check your connection and retry.', { cause: error })
  }
}

const maxBytes = 16 * 1024 * 1024
const maxTriangles = 150_000

// On local WebKit pages even a worker-created Blob may reject .arrayBuffer()
// and .text(). Keep the actual bytes available to the STEP reader in memory.
// The CAD library consumes the Blob interface via arrayBuffer() only.
export class StepBuffer extends Blob {
  private readonly data: ArrayBuffer
  constructor(bytes: ArrayBuffer) {
    super([bytes], { type: 'application/step' })
    this.data = bytes
  }
  override async arrayBuffer() {
    return this.data
  }
  header() {
    return new TextDecoder().decode(new Uint8Array(this.data, 0, Math.min(256, this.size)))
  }
}

// The STEP reader transfers all roots and converts their declared units to mm.
// Extract only solids, excluding construction wires or surfaces in an assembly.
async function readSolids(file: Blob) {
  if (file.size > maxBytes) throw new Error('Choose a STEP file under 16 MB.')
  const prefix = file instanceof StepBuffer ? file.header() : await file.slice(0, 256).text()
  if (!/^\s*ISO-10303-21\s*;/i.test(prefix)) {
    throw new Error('Choose a valid STEP or STP file.')
  }
  await loadKernel()
  try {
    const model = await readSTEP(file)
    try {
      const solids = model.solids
      if (!solids.length) throw new Error('No solids')
      return solids
    } finally {
      model.delete()
    }
  } catch (error) {
    throw new Error('No readable closed solids in this STEP file.', { cause: error })
  }
}

// Allowed distance in mm between a curved surface and its triangles. Up to 30 mm in
// size it is 0.01, then it grows with the part, to 0.1 at most. A smooth vase of 150 mm
// took seconds and 114,000 triangles at 0.01. At 0.05 it takes a tenth of that.
function accuracy(solid: Shape3D) {
  const box = solid.boundingBox
  try {
    return Math.min(0.1, Math.max(0.01, Math.max(box.width, box.height, box.depth) / 3000))
  } finally {
    box.delete()
  }
}

// Join copies of a seam vertex for watertight geometry while retaining its
// distinct face normals. Winding is tested on the solid, preserving cavity walls.
class TessellationLimit extends Error {}
function triangulate(
  solid: Shape3D,
  remaining: number,
  made = false,
  smoothLoft = false,
  resolution?: number,
  printAngle?: number,
) {
  const {
    vertices: v,
    triangles: t,
    normals: n,
  } = solid.mesh({
    tolerance: resolution ?? (smoothLoft ? accuracy(solid) : 0.01),
    angularTolerance: printAngle ?? (resolution ? Math.min(0.4, Math.sqrt(resolution * 2)) : 0.12),
  })
  if (t.length > 3 * remaining)
    throw new TessellationLimit(
      made
        ? 'This shape needs more than 150,000 triangles. Make it simpler or smaller.'
        : 'Import a smaller STEP model with up to 150,000 triangles.',
    )
  const positions = new Float32Array(t.length * 3)
  const normals = new Float32Array(positions.length)
  const count = v.length / 3
  const weld = new Map<string, number>()
  const ids = new Uint32Array(count)
  for (let i = 0; i < count; i++) {
    const j = 3 * i
    const key = Math.round(v[j] * 1e6) + ',' + Math.round(v[j + 1] * 1e6) + ',' + Math.round(v[j + 2] * 1e6)
    if (!weld.has(key)) weld.set(key, i)
    ids[i] = weld.get(key)!
  }
  const edges = new Set<number>()
  function pair(a: number, b: number) {
    if (edges.delete(b * count + a)) return
    if (edges.has(a * count + b)) throw new Error('The STEP solid has overlapping faces.')
    edges.add(a * count + b)
  }
  const flip = measureVolume(solid) < 0
  let out = 0
  for (let i = 0; i < t.length; i += 3) {
    const first = t[i],
      second = t[i + (flip ? 2 : 1)],
      third = t[i + (flip ? 1 : 2)]
    const a = ids[first] * 3,
      b = ids[second] * 3,
      c = ids[third] * 3
    if (a === b || b === c || c === a) continue
    const ux = v[b] - v[a],
      uy = v[b + 1] - v[a + 1],
      uz = v[b + 2] - v[a + 2]
    const vx = v[c] - v[a],
      vy = v[c + 1] - v[a + 1],
      vz = v[c + 2] - v[a + 2]
    const nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx
    const len = Math.hypot(nx, ny, nz)
    if (!len) continue
    pair(a / 3, b / 3)
    pair(b / 3, c / 3)
    pair(c / 3, a / 3)
    for (const id of [first, second, third]) {
      const p = ids[id] * 3,
        k = id * 3
      const l = Math.hypot(n[k], n[k + 1], n[k + 2])
      const aligned = nx * n[k] + ny * n[k + 1] + nz * n[k + 2]
      const smooth = Number.isFinite(l) && l > 0 && aligned > 0
      positions[out] = v[p]
      positions[out + 1] = v[p + 1]
      positions[out + 2] = v[p + 2]
      normals[out] = smooth ? n[k] / l : nx / len
      normals[out + 1] = smooth ? n[k + 1] / l : ny / len
      normals[out + 2] = smooth ? n[k + 2] / l : nz / len
      out += 3
    }
  }
  if (!out || edges.size) throw new Error('STEP tessellation left an open edge. Try a healed solid.')
  return { positions: positions.subarray(0, out), normals: normals.subarray(0, out) }
}

// Preview vertices often miss cylinder extrema. Use the source surfaces for
// dimensions, rotation pivots and assembly placement before tessellation.
export function surfaceBounds(shape: Shape3D): number[] {
  const box = new BoundingBox()
  try {
    getOC().BRepBndLib.AddOptimal(shape.wrapped, box.wrapped, false, false)
    const limits = box.bounds.flat()
    if (limits.length !== 6 || !limits.every(Number.isFinite)) throw Error('Invalid solid extent.')
    return limits
  } finally {
    box.delete()
  }
}
export async function importSTEP(
  file: Blob,
  limit = maxTriangles,
  status?: (notice: string) => void,
): Promise<{
  positions: Float32Array
  normals: Float32Array
  resolution?: number
  parts?: number[]
  bounds: number[][]
}> {
  const solids = await readSolids(file)
  try {
    const bounds = solids.map(surfaceBounds)
    // A detailed part can exceed the interactive budget even when the source
    // is small. Relax only the preview, rebuilding every solid at the same
    // resolution and retaining the original STEP for analytic operations.
    for (const resolution of [undefined, 0.02, 0.04, 0.08]) {
      try {
        status?.(resolution ? 'Adjusting preview detail · ' + resolution + ' mm' : 'Building the display mesh…')
        let length = 0
        const meshes = solids.map((solid) => {
          const mesh = triangulate(solid, Math.min(limit, maxTriangles) - length / 9, false, false, resolution)
          length += mesh.positions.length
          return mesh
        })
        if (meshes.length === 1) return { ...meshes[0], resolution, bounds }
        const positions = new Float32Array(length),
          normals = new Float32Array(length)
        let offset = 0
        for (const mesh of meshes) {
          positions.set(mesh.positions, offset)
          normals.set(mesh.normals, offset)
          offset += mesh.positions.length
        }
        return { positions, normals, resolution, bounds, parts: meshes.map((mesh) => mesh.positions.length) }
      } catch (error) {
        if (!(error instanceof TessellationLimit) || resolution === 0.08) throw error
        for (const solid of solids) getOC().BRepTools.Clean(solid.wrapped, true)
      }
    }
    throw Error('This STEP is too detailed to display.')
  } finally {
    for (const solid of solids) solid.delete()
  }
}

// Restore analytic surfaces from the saved file instead of exporting a faceted
// copy of the preview. Never dereference URLs from a project on disk.
export function sourceBlob(f: Feature): Blob {
  if (!f.sourceSTEP)
    throw new Error(`“${f.name}” is a triangle mesh. Export STL or import a STEP solid instead.`)
  if (!f.mesh) throw new Error('The imported STEP placement is missing.')
  const comma = f.sourceSTEP.indexOf(',')
  const prefix = f.sourceSTEP.slice(0, comma)
  if (
    comma < 0 ||
    !/^data:[^,]*;base64$/i.test(prefix) ||
    f.sourceSTEP.length - comma - 1 > 4 * Math.ceil(maxBytes / 3)
  ) {
    throw new Error('Invalid embedded STEP data. Import the source file again.')
  }
  const binary = atob(f.sourceSTEP.slice(comma + 1))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new StepBuffer(bytes.buffer)
}

type StepSources = Map<string, Shape3D[]>
async function originalPart(f: Feature, cache?: StepSources): Promise<Shape3D> {
  if (!f.mesh) throw Error('The imported STEP placement is missing.')
  // Reimport an assembly only once, even when exporting a collection
  // of independently repositioned components from the same document.
  if (f.sourcePart !== undefined) {
    const data = f.sourceSTEP
    if (!data || !cache) throw Error('The original STEP assembly is missing.')
    let solids = cache.get(data)
    if (!solids) {
      solids = await readSolids(sourceBlob(f))
      cache.set(data, solids)
    }
    const member = solids[f.sourcePart]
    if (!member) throw Error('Cannot find this part in the original STEP assembly.')
    return positioned(member.clone(), f)
  }
  const solids = await readSolids(sourceBlob(f))
  if (f.edgeFinish || f.faceOperation) {
    try {
      if (solids.length !== 1) throw Error('Choose a single connected solid.')
      return positioned(
        f.faceOperation ? finishFace(solids[0], f.faceOperation) : finishEdges(solids[0], f.edgeFinish!),
        f,
      )
    } finally {
      for (const solid of solids) solid.delete()
    }
  }
  return positioned(solids.length === 1 ? solids[0] : makeCompound(solids).asShape3D(), f)
}
function positioned(original: Shape3D, f: Feature) {
  if (!f.mesh) throw Error('The imported STEP placement is missing.')
  const [cx, cy, cz] = f.mesh.center
  let shape = original.translate(-cx, -cy, -cz)
  if (f.rotation) shape = shape.rotate(f.rotation)
  return onPlane(shape.translate(f.x, f.y, f.z + f.h / 2), f.plane)
}

/**
 * If the rim consumes a rounded corner, offsetting the arc would give a
 * negative radius. Stop that arc at its axis, leaving a sharp corner beyond.
 * A quarter-turn of this section cuts the exact transition out of a finished box.
 */
function cornerTool({ radius: r, size: s, h, finish, rim }: Feature) {
  const curved = finish === 'fillet'
  const angle = Math.acos(1 - r / s)
  const reach = curved ? s * Math.sin(angle) : r
  const midR = r + s * (Math.cos(angle / 2) - 1)
  const midZ = s * Math.sin(angle / 2)
  const section = new Sketcher('XZ')
  if (rim !== 'top') {
    section.movePointerTo([0, -1]).vLineTo(s - reach)
    if (curved) section.threePointsArcTo([r, s], [midR, s - midZ])
    else section.lineTo([r, s])
  } else section.movePointerTo([r, -1])
  if (rim !== 'bottom') {
    section.vLineTo(h - s)
    if (curved) section.threePointsArcTo([0, h - s + reach], [midR, h - s + midZ])
    else section.lineTo([0, h - s + reach])
  }
  return section
    .vLineTo(h + 1)
    .hLineTo(2 * r + 1)
    .vLineTo(-1)
    .close()
    .revolve('Z', { angle: 90, origin: [0, 0, 0] })
}

/** One edge for every curve that was drawn: a spline as a B-spline, an ellipse as an ellipse. */
function edgeOf(e: Exact): Edge {
  const flat = ([x, y]: Pt): [number, number, number] => [x, y, 0]
  if (e.kind === 'line') return makeLine(flat(e.a), flat(e.b))
  if (e.kind === 'circle') return makeCircle(e.r, flat(e.c))
  if (e.kind === 'arc')
    return Math.abs(e.sweep) > 359.999999
      ? makeCircle(e.r, flat(e.c))
      : makeThreePointArc(flat(startOf(e)), flat(pointAt(e, 0.5)), flat(endOf(e)))
  if (e.kind === 'ellipse') {
    // OpenCascade wants the longer half first, and counts the angle from there.
    const long = distance(e.c, e.tip),
      swap = long < e.other,
      u = tangentAt({ kind: 'line', a: e.c, b: e.tip }, 0),
      x: Pt = swap ? [-u[1], u[0]] : u,
      whole = e.from === undefined || e.to === undefined,
      // Clockwise is counterclockwise seen from below.
      side = e.back ? -1 : 1,
      angle = (deg: number) => (side * (deg - (swap ? 90 : 0)) * Math.PI) / 180,
      from = whole ? 0 : angle(e.from!)
    let to = whole ? 2 * Math.PI : angle(e.to!)
    while (to <= from + 1e-9) to += 2 * Math.PI
    while (to > from + 2 * Math.PI + 1e-9) to -= 2 * Math.PI
    return makeEllipseArc(
      Math.max(long, e.other),
      Math.min(long, e.other),
      from,
      to,
      flat(e.c),
      [0, 0, side],
      flat(x),
    )
  }
  const oc = getOC(),
    poles = new oc.NCollection_Array1_gp_Pnt(1, e.poles.length),
    knots = new oc.NCollection_Array1_double(1, e.knots.length),
    mults = new oc.NCollection_Array1_int(1, e.mults.length)
  e.poles.forEach(([x, y], i) => {
    const p = new oc.gp_Pnt(x, y, 0)
    poles.SetValue(i + 1, p)
    p.delete()
  })
  e.knots.forEach((k, i) => knots.SetValue(i + 1, k))
  e.mults.forEach((k, i) => mults.SetValue(i + 1, k))
  const curve = new oc.Geom_BSplineCurve(poles, knots, mults, 3, false),
    maker = new oc.BRepBuilderAPI_MakeEdge(curve)
  try {
    return new Edge(maker.Edge())
  } finally {
    for (const x of [maker, curve, poles, knots, mults]) x.delete()
  }
}
function smoothSketch(list: Exact[]) {
  const edges = list.map(edgeOf)
  try {
    return new Sketch(assembleWire(edges), { defaultOrigin: [0, 0, 0], defaultDirection: [0, 0, 1] })
  } finally {
    for (const e of edges) e.delete()
  }
}

function sketch(f: Feature) {
  const { w, d } = f
  const r = Math.min(f.radius, w / 2, d / 2)
  if (f.shape === 'polygon') {
    if (f.curveLoop?.some((c) => inChain(c.id))) return smoothSketch(trueEdges(f.curveLoop, f.splines))
    if (f.curveLoop?.length) {
      const start = startOf(f.curveLoop[0])
      const wire = new Sketcher('XY').movePointerTo(start)
      let prev = start
      for (const c of f.curveLoop) {
        if (c.kind === 'circle' || distance(startOf(c), prev) > 0.00001) throw Error('Open profile.')
        const pt = endOf(c)
        if (c.kind === 'line') wire.lineTo(pt)
        else wire.threePointsArcTo(pt, pointAt(c, 0.5))
        prev = pt
      }
      if (distance(prev, start) > 0.00001) throw Error('Open profile.')
      return wire.done()
    }
    if (!f.points || f.points.length < 3) throw new Error('Incomplete polygon')
    const [[x0, y0], ...remaining] = f.points
    const outline = new Sketcher('XY').movePointerTo([x0 * w, y0 * d])
    for (const [x, y] of remaining) {
      if (x !== x0 || y !== y0) outline.lineTo([x * w, y * d])
    }
    return outline.close()
  }
  if (f.shape === 'circle' || (r === w / 2 && w === d)) return sketchCircle(w / 2)
  // Begin a capsule along its long edge so the first tangent arc has a line to follow.
  if (r < w / 2) return sketchRoundedRectangle(w, d, r)
  const plane = new Plane([0, 0, 0], [0, 1, 0], [0, 0, 1])
  try {
    return sketchRoundedRectangle(d, w, r, { plane })
  } finally {
    plane.delete()
  }
}

/** A feature with several outlines: every island with the holes in it, pulled up or turned around the axis. */
function islands(f: Feature): Shape3D {
  const all = outlinesOf(f),
    rings = outlineRings(f),
    stack: { delete: () => void }[] = []
  const keep = <T extends { delete: () => void }>(x: T) => {
    stack.push(x)
    return x
  }
  const solids: Shape3D[] = []
  try {
    const wires = all.map((o) => keep(sketch({ ...f, points: o.points, curveLoop: o.curveLoop })).wire)
    // A hole belongs to the smallest island around it.
    const size = rings.map(({ ring }) => Math.abs(ringArea(ring))),
      home = rings.map(({ kind, ring }) =>
        kind === 'island'
          ? -1
          : rings.reduce(
              (best, o, i) =>
                o.kind === 'island' && inRing(ring[0], o.ring) && !(size[best] <= size[i]) ? i : best,
              -1,
            ),
      )
    all.forEach(({ kind }, i) => {
      if (kind === 'hole') return
      const plain = keep(makeFace(wires[i])),
        holes = wires.filter((_, k) => home[k] === i),
        face = holes.length ? keep(addHolesInFace(plain, holes)) : plain
      solids.push(
        f.revolve
          ? revolution(face, [-f.w / 2 - f.revolve.offset, 0, 0], [0, 1, 0], f.revolve.angle)
          : basicFaceExtrusion(face, keep(new Vector([0, 0, f.h]))),
      )
    })
    // makeCompound consumes the handles.
    return solids.length === 1 ? solids[0] : makeCompound(solids).asShape3D()
  } catch (error) {
    for (const s of solids) s.delete()
    throw error
  } finally {
    for (const item of stack.reverse()) item.delete()
  }
}

function extrusion(f: Feature): Shape3D {
  const { w, d, h, radius: r, size, rim } = f
  if (f.draft) {
    const cap = draftCap(f)
    if (f.shape === 'circle')
      return new Sketcher('XZ')
        .movePointerTo([0, 0])
        .lineTo([w / 2, 0])
        .lineTo([cap.w / 2, h])
        .lineTo([0, h])
        .close()
        .revolve('Z')
    // Real planes. A ruled loft makes spline surfaces that only look flat, and then the
    // sides cannot be pressed, hollowed out or recognized by other programs.
    const ring = (x: number, y: number, z: number): [number, number, number][] => [
      [-x / 2, -y / 2, z],
      [x / 2, -y / 2, z],
      [x / 2, y / 2, z],
      [-x / 2, y / 2, z],
    ]
    const low = ring(w, d, 0),
      high = ring(cap.w, cap.d, h),
      faces = [
        makePolygon(low.slice().reverse()),
        makePolygon(high),
        ...low.map((p, i) => makePolygon([p, low[(i + 1) % 4], high[(i + 1) % 4], high[i]])),
      ]
    try {
      return makeSolid(faces)
    } finally {
      for (const face of faces) face.delete()
    }
  }
  if (f.drill && f.drill.style !== 'plain') {
    const profile = new Sketcher('XZ').movePointerTo([0, 0])
    for (const [z, radius] of drillLevels(f)) profile.lineTo([radius, z])
    return profile.lineTo([0, f.h]).close().revolve('Z')
  }
  const trim = f.shape === 'rect' && r > 0 && r <= size
  let shape: Shape3D
  if (f.shape === 'circle') {
    shape = makeCylinder(w / 2, h)
  } else if (f.shape === 'rect' && (!r || trim)) {
    shape = makeBaseBox(w, d, h)
  } else {
    shape = sketch(f).extrude(h)
  }
  if (size > 0 && f.shape !== 'polygon') {
    const rims = (edges: EdgeFinder) =>
      rim === 'both'
        ? edges.either([(e) => e.inPlane('XY', 0), (e) => e.inPlane('XY', h)])
        : edges.inPlane('XY', rim === 'top' ? h : 0)
    const finished = shape[f.finish](size, rims)
    shape.delete()
    shape = finished
  }
  if (trim) {
    const template = cornerTool(f)
    try {
      const corners = [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ]
      for (const [i, [sx, sy]] of corners.entries()) {
        const tool = template
          .clone()
          .rotate(i * 90)
          .translate(sx * (w / 2 - r), sy * (d / 2 - r), 0)
        try {
          const next = shape.cut(tool)
          shape.delete()
          shape = next
        } finally {
          tool.delete()
        }
      }
    } finally {
      template.delete()
    }
  }
  return shape
}

function loftShape(spec: Loft): Shape3D {
  if (!validLoft(spec)) throw Error('Choose two to eight valid sections in increasing height order.')
  const wires: Wire[] = []
  try {
    for (const p of spec.sections) {
      const s = sketch({ ...base, ...p, size: 0 })
      try {
        let wire = s.wire.clone()
        if (p.rotation) wire = wire.rotate(p.rotation)
        wires.push(wire.translate(p.x, p.y, p.z))
      } finally {
        s.delete()
      }
    }
    return loft(wires, { ruled: spec.ruled })
  } finally {
    for (const w of wires) w.delete()
  }
}

// Validate and tessellate the exact same construction used by the STEP writer.
// Only the local preview cache depends on triangulation.
export async function loftGeometry(spec: Loft) {
  await loadKernel()
  const result = loftShape(spec)
  try {
    const oc = getOC()
    const check = new oc.BRepCheck_Analyzer(result.wrapped)
    try {
      if (!check.IsValid() || !(measureVolume(result) > 0.000001))
        throw Error('These sections do not form a valid solid. Adjust spacing, shape or rotation.')
    } finally {
      check.delete()
    }
    return triangulate(result, maxTriangles, true, !spec.ruled).positions
  } finally {
    result.delete()
  }
}

async function primitive(f: Feature, cache?: StepSources): Promise<Shape3D> {
  if ((f.loft || f.sweep) && f.mesh) {
    const [cx, cy, cz] = f.mesh.center
    let result = (f.sweep ? sweepShape(f.sweep) : loftShape(f.loft!)).translate(-cx, -cy, -cz)
    if (f.rotation) result = result.rotate(f.rotation)
    return onPlane(result.translate(f.x, f.y, f.z + f.h / 2), f.plane)
  }
  if (f.mesh || f.sourceSTEP) return originalPart(f, cache)
  // Build in the sketch frame first. Positive rotation about local Y sweeps
  // a point from the positive X side toward negative Z.
  let shape = f.outlines
    ? islands(f)
    : f.revolve
      ? sketch(f).revolve('Y', {
          angle: f.revolve.angle,
          origin: [-f.w / 2 - f.revolve.offset, 0, 0],
        })
      : extrusion(f)
  if (f.rotation) shape = shape.rotate(f.rotation)
  return onPlane(shape.translate(f.x, f.y, f.z), f.plane)
}
// Everything is built flat on the top plane first and then turned into its own.
function onPlane(shape: Shape3D, plane?: SketchPlane): Shape3D {
  if (!plane || plane === 'xy') return shape
  if (plane === 'xz') return shape.rotate(90, [0, 0, 0], [1, 0, 0])
  if (plane === 'yz') return shape.rotate(120, [0, 0, 0], [1, 1, 1])
  const { axis, degrees } = turnOf(plane)
  return degrees ? shape.rotate(degrees, [0, 0, 0], axis) : shape
}

export type Part = { id: string; name: string; color: string; shape: Shape3D }

function combineShapes(a: Shape3D, b: Shape3D, op: Combine['op']) {
  if (op === 'join') return a.fuse(b)
  if (op === 'cut') return a.cut(b)
  return a.intersect(b)
}

async function cutTool(group: Feature[]) {
  if (group.length === 1) return primitive(group[0])
  const shapes: Shape3D[] = []
  try {
    for (const f of group) shapes.push(await primitive(f))
  } catch (error) {
    for (const s of shapes) s.delete()
    throw error
  }
  // makeCompound consumes the handles.
  return makeCompound(shapes).asShape3D()
}

type Progress = (done: number, total: number) => void
export async function exportSTEP(
  features: Feature[],
  combines: Combine[] = [],
  progress?: Progress,
): Promise<Blob> {
  return buildParts(features, combines, progress, (parts) => writeSTEP(parts, { unit: 'MM', modelUnit: 'MM' }))
}

// Always tessellate from the solid surfaces. Tightening an imported or
// adaptive preview by dividing its triangles would preserve the same facets.
export async function printSolids(
  features: Feature[],
  combines: Combine[] = [],
  tolerance = 0.01,
  progress?: Progress,
) {
  if (!Number.isFinite(tolerance) || tolerance < 0.001 || tolerance > 0.1)
    throw Error('Choose a print tolerance from 0.001 to 0.1 mm.')
  const angular = Math.max(0.035, Math.min(0.16, Math.sqrt(tolerance * 0.64)))
  return buildParts(features, combines, progress, (parts) => {
    let remaining = 500000
    return parts.map(({ id, shape, name }) => {
      try {
        const { positions } = triangulate(shape, remaining, true, false, tolerance, angular)
        remaining -= positions.length / 9
        return { id, positions }
      } catch (error) {
        if (error instanceof TessellationLimit)
          throw Error('Over 500,000 triangles. Choose a coarser quality or export one body at a time.')
        throw new Error('Could not mesh “' + name + '”. Try another quality or export STEP.', { cause: error })
      }
    })
  })
}
export async function buildParts<T>(
  features: Feature[],
  combines: Combine[],
  progress: Progress | undefined,
  write: (parts: Part[]) => T,
): Promise<T> {
  const visible = expand(features.filter((f) => !f.hidden)).filter((f) => f.h > 0)
  const { before, steps } = operations(visible, combines)
  const roots = visible.filter((f) => f.op === 'new')
  if (!roots.length) throw new Error('Extrude a visible sketch before exporting STEP.')
  await loadKernel()

  const sources: StepSources = new Map()
  const bodies = new Map<string, Part>()
  const total = visible.length + steps.length + 1
  let done = 0
  const tick = (by: number) => progress?.((done += by), total)
  tick(0)
  try {
    for (const root of roots) {
      let active = root
      let result: Shape3D | undefined
      try {
        result = await primitive(root, sources)
        tick(1)
        for (const group of cutGroups(before.filter((f) => f.body === root.id))) {
          const f = group[0]
          if (f.op === 'new') continue
          active = f
          const tool = await cutTool(group)
          try {
            const next: Shape3D = combineShapes(result, tool, f.op)
            result.delete()
            result = next
            tick(group.length)
          } finally {
            tool.delete()
          }
        }
        bodies.set(root.id, { id: root.id, shape: result, name: root.name, color: root.color })
        result = undefined
      } catch (error) {
        if ((active.mesh || active.sourceSTEP) && error instanceof Error) throw error
        throw new Error(`STEP could not build “${active.name}”. Check edge sizes and intersections.`, {
          cause: error,
        })
      } finally {
        result?.delete()
      }
    }
    // Evaluate ordered body operations after each body's own feature history.
    // Keep even empty bodies until this pass ends, as a later union can fill one.
    for (const { step: c, children } of steps) {
      const a = bodies.get(c.a),
        b = bodies.get(c.b)
      if (c.hidden || !a || !b || a === b) continue
      try {
        const result = combineShapes(a.shape, b.shape, c.op)
        a.shape.delete()
        b.shape.delete()
        a.shape = result
        bodies.delete(c.b)
        tick(1)
        for (const group of cutGroups(children)) {
          const child = group[0]
          if (child.op === 'new') continue
          const tool = await cutTool(group)
          try {
            const next = combineShapes(a.shape, tool, child.op)
            a.shape.delete()
            a.shape = next
            tick(group.length)
          } finally {
            tool.delete()
          }
        }
      } catch (error) {
        throw new Error(`STEP could not combine “${a.name}” and “${b.name}”.`, { cause: error })
      }
    }
    const parts = Array.from(bodies.values()).filter((p) => measureVolume(p.shape) > 0)
    if (!parts.length) throw new Error('No material remains to export.')
    const oc = getOC()
    for (const { shape, name } of parts) {
      const check = new oc.BRepCheck_Analyzer(shape.wrapped)
      try {
        if (!check.IsValid())
          throw new Error(`STEP validation failed for “${name}”. Check edge sizes and intersections.`)
      } finally {
        check.delete()
      }
    }
    const result = write(parts)
    progress?.(total, total)
    return result
  } finally {
    for (const part of bodies.values()) part.shape.delete()
    for (const solids of sources.values()) for (const member of solids) member.delete()
  }
}

// Use geometry signatures across imports. OpenCascade's transient edge hash
// changes every time a STEP is loaded and must never be saved in a project.
function edgeKeys(shape: Shape3D) {
  const map = new Map<number, string>()
  const used = new Set<string>()
  const edges = shape.edges
  try {
    for (const e of edges) {
      if (e.length < 1e-6) continue
      const point = (t: number) => {
        const p = e.pointAt(t)
        try {
          return p
            .toTuple()
            .map((v) => Math.round(v * 1e5))
            .join(',')
        } finally {
          p.delete()
        }
      }
      const key = [
        e.geomType,
        Math.round(e.length * 1e5),
        point(0.5),
        ...[point(0), point(1)].sort(),
        ...[point(0.25), point(0.75)].sort(),
      ].join(':')
      if (used.has(key) || map.has(e.hashCode)) throw Error('This part has ambiguous overlapping edges.')
      used.add(key)
      map.set(e.hashCode, key)
    }
  } finally {
    for (const e of edges) e.delete()
  }
  return map
}
function finishEdges(shape: Shape3D, spec: EdgeFinish) {
  const keys = edgeKeys(shape)
  const picks = new Set(spec.keys)
  if (!picks.size || picks.size > 128 || ![...picks].every((k) => [...keys.values()].includes(k)))
    throw Error('Select one to 128 edges on the same solid.')
  const result = spec.detail
    ? advancedFinish(shape, spec, keys)
    : shape[spec.kind]((edge) => (picks.has(keys.get(edge.hashCode) || '') ? spec.size : null))
  try {
    const oc = getOC()
    const check = new oc.BRepCheck_Analyzer(result.wrapped)
    try {
      if (
        !check.IsValid() ||
        !(measureVolume(result) > 1e-6) ||
        Math.abs(measureVolume(result) - measureVolume(shape)) < 1e-9
      )
        throw Error('Invalid edge finish.')
    } finally {
      check.delete()
    }
    return result
  } catch (e) {
    result.delete()
    throw e
  }
}
export async function edgeModel(file: Blob, facesOnly = false) {
  const solids = await readSolids(file)
  const dispose = () => {
    for (const solid of solids.splice(0)) solid.delete()
  }
  try {
    if (solids.length !== 1) throw Error('Pick a single connected solid. Separate disconnected parts first.')
    const shape = solids[0]
    const positions = triangulate(shape, maxTriangles, true).positions
    const readEdges = () => {
      const keys = edgeKeys(shape)
      let adjacent: ReturnType<typeof edgeNeighbors> | undefined
      // Missing surface metadata on an import should never prevent a manual pick.
      try {
        adjacent = edgeNeighbors(shape, keys)
      } catch {}
      const { lines, edgeGroups } = shape.meshEdges({ tolerance: 0.01, angularTolerance: 0.12 })
      const edges = edgeGroups.flatMap(({ start, count, edgeId }) => {
        const key = keys.get(edgeId)
        return key && count
          ? [{ key, ...adjacent?.get(key), points: lines.slice(start * 3, (start + count) * 3) }]
          : []
      })
      if (!edges.length) throw Error('This shape has no selectable edges.')
      return edges
    }
    const edges = facesOnly ? [] : readEdges()
    return {
      positions,
      bounds: surfaceBounds(shape),
      edges,
      dispose,
      finish(spec: EdgeFinish | FaceOperation) {
        if (!solids.length) throw Error('Select the part again.')
        if (!('keys' in spec)) {
          const result = finishFace(shape, spec)
          try {
            return triangulate(result, maxTriangles, true).positions
          } finally {
            result.delete()
          }
        }
        try {
          const result = finishEdges(shape, spec)
          try {
            return triangulate(result, maxTriangles, true).positions
          } finally {
            result.delete()
          }
        } catch {
          throw Error('Try a smaller size, or select a sharp edge instead of a seam or tangent.')
        }
      },
    }
  } catch (e) {
    dispose()
    throw e
  }
}

// Sweep UI and STEP output both use one analytic path and profile.
function sweepShape(spec: Sweep): Shape3D {
  if (!validSweep(spec)) throw Error('Invalid path or sweep profile.')
  const route = () => {
    const first = spec.path[0]
    if (first.kind === 'circle' && spec.path.length === 1)
      return sketchCircle(first.r, { origin: [...first.c, 0] })
    if (spec.path.some((c) => inChain(c.id)))
      return smoothSketch(
        trueEdges(spec.path, spec.splines, distance(startOf(first), endOf(spec.path.at(-1)!)) < 1e-6),
      )
    let p = startOf(first)
    const work = new Sketcher('XY').movePointerTo(p)
    for (const c of spec.path) {
      if (c.kind === 'circle' || distance(startOf(c), p) > 0.00001) throw Error('The path has a gap.')
      p = endOf(c)
      if (c.kind === 'line') work.lineTo(p)
      else work.threePointsArcTo(p, pointAt(c, 0.5))
    }
    return work.done()
  }
  const tube = (inset: number) => {
    const w = spec.width - inset * 2,
      h = spec.depth - inset * 2
    return route().sweepSketch(
      (plane) =>
        spec.profile === 'round' ? sketchCircle(w / 2, { plane }) : sketchRoundedRectangle(w, h, 0, { plane }),
      { transitionMode: 'right' },
    )
  }
  // Sew the two pipe skins to annular end faces. Subtracting two sweeps
  // with coincident end planes is unreliable at shallow miter angles.
  if (spec.wall && distance(startOf(spec.path[0]), endOf(spec.path.at(-1)!)) > 1e-5) {
    const stack: { delete: () => void }[] = []
    const keep = <T extends { delete: () => void }>(x: T) => {
      stack.push(x)
      return x
    }
    try {
      const spine = keep(route())
      const [x, y] = tangentAt(spec.path[0], 0)
      const plane = keep(new Plane([...startOf(spec.path[0]), 0], [y, -x, 0], [-x, -y, 0]))
      const side = (inset: number) => {
        const w = spec.width - inset * 2,
          h = spec.depth - inset * 2
        const profile = keep(
          spec.profile === 'round'
            ? sketchCircle(w / 2, { plane })
            : sketchRoundedRectangle(w, h, 0, { plane }),
        )
        const [shape, start, end] = genericSweep(
          profile.wire,
          spine.wire,
          { transitionMode: 'right', forceProfileSpineOthogonality: true },
          true,
        )
        keep(shape)
        keep(start)
        keep(end)
        if (!(shape instanceof Shell)) throw Error('Expected a shell.')
        return { shape, start, end }
      }
      const a = side(0),
        b = side(spec.wall)
      const cap = (u: Wire, v: Wire) => keep(addHolesInFace(keep(makeFace(u)), [v]))
      return makeSolid([cap(a.start, b.start), a.shape, b.shape, cap(a.end, b.end)])
    } finally {
      for (const item of stack.reverse()) item.delete()
    }
  }
  const outer = tube(0)
  if (!spec.wall) return outer
  try {
    const inner = tube(spec.wall)
    try {
      return outer.cut(inner)
    } finally {
      inner.delete()
    }
  } finally {
    outer.delete()
  }
}
export async function sweepGeometry(spec: Sweep) {
  await loadKernel()
  try {
    const shape = sweepShape(spec)
    try {
      const check = new (getOC().BRepCheck_Analyzer)(shape.wrapped)
      const area = (w: number, d: number) => (spec.profile === 'round' ? (Math.PI * w * w) / 4 : w * d)
      const { width: w, depth: d, wall: t } = spec
      const expected =
        (area(w, d) - (t ? area(w - 2 * t, d - 2 * t) : 0)) * spec.path.reduce((a, c) => a + lengthOf(c), 0)
      try {
        if (!check.IsValid() || !(expected > 0) || Math.abs(measureVolume(shape) / expected - 1) > 0.001)
          throw Error('Invalid sweep ' + check.IsValid() + ' ' + measureVolume(shape) + ' expected ' + expected)
      } finally {
        check.delete()
      }
      return triangulate(shape, maxTriangles, true).positions
    } finally {
      shape.delete()
    }
  } catch (cause) {
    throw Error('Cannot sweep this profile. Try a smaller size, gentler bends or a simpler path.', { cause })
  }
}
