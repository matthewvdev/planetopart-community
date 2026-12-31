import { type Drawing, type Feature, expand, readDrawing, round, uid } from './model.ts'
import { buildSolids } from './kernel.ts'
import { meshFaces, meshFacets } from './meshFaces.ts'
import { printMesh } from './printMesh.ts'
import { motionBetween, move, toPlane, type Plane, type Vec3 } from './planes.ts'
import { profileMetrics, profileSketch } from './faceProfile.ts'
import { pathRegions } from './paths.ts'
import { extrudeRegions } from './regionTool.ts'
import { holeLayout } from './holeSpacing.ts'
import type { Face } from './faces.ts'

const flat =
  'Choose one flat plate with straight walls and through holes. Steps, bevels, tapers and blind holes need the original mesh.'
const plain = 'Select an unmodified STL or GLB body first.'
const unsafe = 'The plate could not be rebuilt without changing its outline or openings.'
type Imported = Feature & { mesh: NonNullable<Feature['mesh']> }

/** Cheap eligibility check for the properties panel and command search. */
export function isSTLPlateCandidate(
  doc: Drawing,
  f = doc.features.find((x) => x.id === doc.selected),
): f is Imported {
  return !!(
    f?.mesh &&
    !f.hidden &&
    !f.sourceSTEP &&
    !f.mesh.layers &&
    (!f.sculpted || f.mesh.format === 'glb') &&
    f.op === 'new' &&
    f.id === f.body &&
    !f.pattern &&
    !f.edgeFinish &&
    !f.faceOperation &&
    !f.size &&
    !f.after &&
    !doc.features.some((x) => x.id !== f.id && x.body === f.id) &&
    !doc.combines?.some((c) => c.a === f.id || c.b === f.id)
  )
}
const loopsOf = (face: Face) => [face.outline, ...(face.openings ?? [])]
const rounds = (face: Face) => face.openings?.filter((loop) => loop[0]?.kind === 'circle').length ?? 0

/** Test the whole triangulation, not just a good-looking top face. Both caps
 * must account for their full material area before replacing polygons with
 * circles. Every wall triangle must be perpendicular to the cap. */
function checkPrism(f: Imported, plane: Plane, expected: number, mesh: ReturnType<typeof printMesh>) {
  const {
    center: [x, y, z],
    positions,
  } = f.mesh
  const motion = motionBetween(
    { x, y, z, rotation: 0 },
    { plane: f.plane, x: f.x, y: f.y, z: f.z + f.h / 2, rotation: f.rotation },
  )
  const points: Vec3[] = []
  let lo = Infinity,
    hi = -Infinity,
    reach = 1
  for (const i of mesh.vertices) {
    const p = toPlane(plane, move(motion, [positions[i], positions[i + 1], positions[i + 2]]))
    points.push(p)
    lo = Math.min(lo, p[2])
    hi = Math.max(hi, p[2])
    reach = Math.max(reach, Math.abs(positions[i]), Math.abs(positions[i + 1]), Math.abs(positions[i + 2]))
  }
  const eps = Math.max(0.000001, Math.min(0.00005, reach * 3e-7))
  if (hi - lo < 0.1 - eps || hi - lo > 10000 + eps) throw Error(flat)
  const caps = points.map((p) => {
    if (Math.abs(p[2] - lo) <= eps) return 0
    if (Math.abs(p[2] - hi) <= eps) return 1
    throw Error(flat)
  })
  const accumulated = [0, 0]
  const { triangles } = mesh
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i],
      b = triangles[i + 1],
      c = triangles[i + 2]
    const [u, v] = points[a],
      [s, t] = points[b],
      [l, m] = points[c]
    const area = Math.abs((s - u) * (m - v) - (l - u) * (t - v))
    if (caps[a] === caps[b] && caps[a] === caps[c]) accumulated[caps[a]] += area / 2
    else if (
      area >
      eps * Math.max(Math.hypot(s - u, t - v), Math.hypot(l - u, m - v), Math.hypot(s - l, t - m))
    )
      throw Error(flat)
  }
  if (
    !(expected > 0) ||
    accumulated.some((area) => Math.abs(area - expected) > Math.max(1e-5, expected * 1e-6))
  )
    throw Error(flat)
  return { level: lo, thickness: round(hi - lo) }
}

/** Extract only the selected body. The new design has a different id, its
 * own editable sketch and through cutters, with no dependency on the STL. */
export function recoverPlate(source: Drawing) {
  const f = source.features.find((x) => x.id === source.selected)
  if (!isSTLPlateCandidate(source, f)) throw Error(plain)
  if (f.mesh.positions.length > 9 * 20000)
    throw Error('Choose a simpler mesh plate with at most 20,000 triangles.')
  const mesh = printMesh(Float32Array.from(f.mesh.positions))
  const faces = meshFaces(f)
  // meshFaces supplies two views of each surface for hit testing. Use each
  // physical surface only once, regardless of the input winding.
  const caps = faces.slice(0, faces.length / 2).filter((c) => c.openings?.length)
  if (!caps.some(rounds))
    throw Error(
      'No round through holes found. Use a flat plate with circular openings exported at higher detail.',
    )
  if (
    caps.length !== 2 ||
    !rounds(caps[0]) ||
    rounds(caps[0]) !== rounds(caps[1]) ||
    caps[0].openings?.length !== caps[1].openings?.length
  )
    throw Error(flat)
  const face = caps[0],
    loops = loopsOf(face),
    metrics = profileMetrics(loops)
  if (metrics.count > 512 || loops.length > 101)
    throw Error('Choose a plate with up to 100 openings and 512 sketch segments.')
  const facets = meshFacets(f)[faces.indexOf(face)]
  const raw = profileMetrics(loopsOf(facets))
  const { level, thickness } = checkPrism(f, face.plane, raw.area, mesh)
  const path = profileSketch({
    name: f.name,
    loops,
    plane: face.plane,
    level,
    area: metrics.area,
    approximated: rounds(face),
  })
  const doc: Drawing = {
    name: f.name.slice(0, 36) + ' · Editable',
    id: uid(),
    selected: '',
    modified: Date.now(),
    features: [],
    paths: [path],
  }
  const draft = pathRegions(doc, path)
  const index = draft.areas.findIndex(
    (r) =>
      r.holes.length === loops.length - 1 &&
      Math.abs(r.area - metrics.area) <= Math.max(0.001, metrics.area * 1e-5),
  )
  if (index < 0 || draft.areas.length !== loops.length) throw Error(unsafe)
  const patch = extrudeRegions(doc, { ...draft, picked: new Set([index]), height: thickness, op: 'new' })
  patch.features[0] = { ...patch.features[0], name: f.name, color: f.color }
  const copy = readDrawing({ ...doc, ...patch })
  const holes = copy.features.filter((x) => x.op === 'cut' && x.through && x.shape === 'circle')
  if (
    copy.features.length !== loops.length ||
    holes.length !== rounds(face) ||
    (holes.length >= 2 && holeLayout(copy)?.holes.length !== holes.length)
  )
    throw Error(unsafe)
  const rebuilt = buildSolids(expand(copy.features))
  const volume = metrics.area * thickness
  if (rebuilt.length !== 1 || !(Math.abs(rebuilt[0].volume - volume) <= Math.max(0.001, volume * 0.005)))
    throw Error(unsafe)
  printMesh(rebuilt[0].positions)
  return { copy, loops, metrics, thickness, holes }
}
export type RecoveredPlate = ReturnType<typeof recoverPlate>
