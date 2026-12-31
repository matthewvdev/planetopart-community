import { meshFaces, islandAt } from './meshFaces.ts'
import { insetAtTop } from './extrusion.ts'
/**
 * The flat face under a finger, and how to draw on it.
 *
 *   face = faceAt(features, owner, point, normal)    what was touched, or undefined if it is round
 *   { ...drawn, ...onFace(face), body, op: 'join' }  a flat sketch lying on it
 *   { ...sketch, ...pullFrom(face, 12) }             pull 12 mm out: adds. Negative pushes in: cuts
 *   features = follow(features)                      after every edit: sketches stay on faces that moved
 *   features = resize(features, face, 95)            pull the face itself: its part becomes 95 mm wide
 *
 * Outer walls, the underside, the floor and walls inside a shell or a pocket, and straight polygon
 * edges all work the same way, whichever way the face looks. Pure functions, millimetres.
 */
import { constrain, expand, modify, type Feature, type Plane } from './model.ts'
import { outlinesOf } from './profileOutlines.ts'
import { along, dot, frameOf, isMain, opposite, planeOf, toPlane, toWorld, type Vec3 } from './planes.ts'
import {
  angleOf,
  distance,
  featureCurves,
  nearest,
  polygon,
  startOf,
  sub,
  type Curve,
  type Pt,
} from './sketchTools.ts'

export type { Vec3 } from './planes.ts'

/** Which face a sketch lies on. This is what gets saved, as on?: FaceRef next to support. Names and not numbers, so it survives every resize. */
export interface FaceRef {
  /** The part it belongs to, as the mesh names its owner: 'abc', 'abc~wall' inside a shell, 'abc~2' in a pattern. */
  of: string
  /** A subtractive Boolean can reverse the surface of an operand. */
  flipped?: boolean
  /**
   * top, bottom, a side of a rectangle (+x -x +y -y), or side number n of a polygon (e0, e1, ...). o2e5 is side 5 of the
   * second further outline of a part that has several.
   */
  key: string
}
export interface Face extends FaceRef {
  plane: Plane
  /** Height of the face in its plane, the z of a sketch on it. */
  level: number
  /** 1 when out of the material is the plane's own up, -1 when it is the other way: back, left and underside. */
  side: 1 | -1
  /** Its outline in the plane, to snap to and to highlight. */
  outline: Curve[]
  /** Interior boundaries of a reconstructed planar region, for snapping. */
  openings?: Curve[][]
  center: Pt
}

/** Within this many mm, and this close to square, a touch belongs to a face. */
const NEAR = 0.02,
  SQUARE = 0.9995

/** The same outline on the same plane seen from behind, or on any plane its points land on mirrored. */
const mirrored = (c: Curve, at: (p: Pt) => Pt): Curve =>
  c.kind === 'line'
    ? { ...c, a: at(c.a), b: at(c.b) }
    : c.kind === 'circle'
      ? { ...c, c: at(c.c) }
      : { ...c, c: at(c.c), start: angleOf(sub(at(startOf(c)), at(c.c))), sweep: -c.sweep }
/**
 * A face as a sketch on it sees it. A sketch keeps its own plane when its part is turned, and that can face the
 * other way from the plane the face now has: same place, x and level with the other sign. undefined when the
 * two do not lie parallel at all.
 */
export function facing(face: Face | undefined, plane: Plane = 'xy'): Face | undefined {
  if (!face || face.plane === plane) return face
  const way = along(face.plane, plane)
  if (way >= 0) return way ? { ...face, plane } : undefined
  const at = ([x, y]: Pt): Pt => {
    const [u, v] = toPlane(plane, toWorld(face.plane, [x, y, face.level]))
    return [u, v]
  }
  return {
    ...face,
    plane,
    level: -face.level,
    side: face.side > 0 ? -1 : 1,
    outline: face.outline.map((c) => mirrored(c, at)),
    ...(face.openings ? { openings: face.openings.map((loop) => loop.map((c) => mirrored(c, at))) } : {}),
    center: at(face.center),
  }
}

/** All flat faces of one simple part, as they show in the finished solid. */
function facesOf(f: Feature): Face[] {
  if (f.mesh) return meshFaces(f)
  if (f.revolve || f.drill || !(f.h > 0)) return []
  const list: Face[] = [],
    turn = (f.rotation * Math.PI) / 180,
    cos = Math.cos(turn),
    sin = Math.sin(turn)
  // A cutter shows from the inside, so its faces point the other way.
  const out = f.op === 'cut' ? -1 : 1
  const low = f.size > 0 && f.rim !== 'top' ? f.size : 0,
    high = f.draft ? insetAtTop(f) : f.size > 0 && f.rim !== 'bottom' ? f.size : 0
  const put = (key: string, normal: Vec3, corners: Vec3[], outline?: Curve[], others?: Curve[][]) => {
    const at = planeOf(toWorld(f.plane, [normal[0] * out, normal[1] * out, normal[2] * out]))
    const flat = corners.map((p) => toPlane(at.plane, toWorld(f.plane, p)))
    if (flat.some((p) => Math.abs(p[2] - flat[0][2]) > 1e-6)) return
    const xs = flat.map((p) => p[0]),
      ys = flat.map((p) => p[1])
    // A given outline is in the part's own plane. The far end of a part on a sloped plane faces the other way.
    const own = along(at.plane, f.plane) === 1
    const seen = ([x, y]: Pt): Pt => {
      const [u, v] = toPlane(at.plane, toWorld(f.plane, [x, y, corners[0][2]]))
      return [u, v]
    }
    list.push({
      of: f.id,
      key,
      ...at,
      level: flat[0][2],
      outline: outline
        ? own
          ? outline
          : outline.map((c) => mirrored(c, seen))
        : polygon(flat.map(([x, y]): Pt => [x, y])),
      ...(others?.length
        ? { openings: own ? others : others.map((loop) => loop.map((c) => mirrored(c, seen))) }
        : {}),
      center: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2],
    })
  }
  const place = (x: number, y: number, z: number): Vec3 => [f.x + x * cos - y * sin, f.y + x * sin + y * cos, z]
  for (const [key, z, up, inset] of [
    ['top', f.z + f.h, 1, high],
    ['bottom', f.z, -1, low],
  ] as const) {
    const small =
      f.shape === 'polygon'
        ? f
        : { ...f, w: f.w - 2 * inset, d: f.d - 2 * inset, radius: f.draft ? 0 : Math.max(0, f.radius - inset) }
    const [first, ...others] = outlinesOf(small).map(({ points, curveLoop }) =>
      featureCurves({ ...small, points, curveLoop, outlines: undefined }),
    )
    put(key, [0, 0, up], [[f.x, f.y, z]], first ?? featureCurves(small), others)
  }
  /** A flat piece of the outside from the stretch a to b at one height to c to d at another, material on its left. */
  const slope = (key: string, a: Pt, b: Pt, c: Pt, d: Pt, from: number, to: number) => {
    const u: Pt = [b[0] - a[0], b[1] - a[1]],
      n = Math.hypot(...u)
    if (n < NEAR || distance(c, d) < NEAR || to - from < NEAR) return
    const x = u[1] / n,
      y = -u[0] / n,
      // How far it steps in on the way up. That is what tilts it.
      lean = (a[0] - d[0]) * x + (a[1] - d[1]) * y,
      long = Math.hypot(to - from, lean),
      [i, k] = [(to - from) / long, lean / long]
    put(
      key,
      [(x * cos - y * sin) * i, (x * sin + y * cos) * i, k],
      [place(...a, from), place(...b, from), place(...c, to), place(...d, to)],
    )
  }
  const wall = (key: string, a: Pt, b: Pt) => slope(key, a, b, b, a, f.z + low, f.z + f.h - high)
  const w = f.w / 2,
    d = f.d / 2,
    r = Math.min(f.radius, w, d)
  if (f.shape === 'rect') {
    /** The four sides of the outline, set in by some mm. */
    const sides = (by: number): [string, Pt, Pt][] => {
      const x = w - by,
        y = d - by,
        k = Math.max(0, r - by)
      return [
        ['-y', [-x + k, -y], [x - k, -y]],
        ['+x', [x, -y + k], [x, y - k]],
        ['+y', [x - k, y], [-x + k, y]],
        ['-x', [-x, y - k], [-x, -y + k]],
      ]
    }
    const full = sides(0)
    if (f.draft) {
      const cap = sides(high)
      full.forEach(([key, a, b], i) => slope(key, a, b, cap[i][2], cap[i][1], f.z, f.z + f.h))
      return list
    }
    for (const [key, a, b] of full) wall(key, a, b)
    // The bevels of a chamfered rim, once they are wide enough to put something on.
    if (f.finish === 'chamfer' && f.size > 0) {
      const cap = sides(f.size)
      for (const [i, [key, a, b]] of full.entries()) {
        const [, c, e] = cap[i]
        if (high) slope(key + 't', a, b, e, c, f.z + f.h - f.size, f.z + f.h)
        if (low) slope(key + 'b', c, e, b, a, f.z, f.z + f.size)
      }
    }
  }
  if (f.draft) return list
  if (f.shape === 'polygon')
    outlinesOf(f).forEach(({ kind, points, curveLoop }, k) => {
      const pts = points.map(([x, y]): Pt => [x * f.w, y * f.d])
      const ccw =
        pts.reduce((sum, [x, y], i) => {
          const [u, v] = pts[(i + 1) % pts.length]
          return sum + x * v - y * u
        }, 0) > 0
      // Where the outline is an arc, its many short sides are one round wall and nothing to draw on.
      const straight = curveLoop?.filter((c) => c.kind === 'line')
      pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length],
          key = (k ? 'o' + k : '') + 'e' + i
        if (straight && !straight.some((c) => nearest(c, p).d < 1e-4 && nearest(c, q).d < 1e-4)) return
        // The material is around a hole, not in it.
        if (ccw === (kind === 'island')) wall(key, p, q)
        else wall(key, q, p)
      })
    })
  return list
}
/** The simple part an owner name stands for, with shells and patterns taken apart. */
function partOf(features: Feature[], owner: string): Feature | undefined {
  const own = features.find((f) => f.id === owner.split('~')[0]),
    part = own && expand([own]).find((f) => f.id === owner)
  if (!own || !part || !owner.endsWith('~wall')) return part
  // The cutter inside a shell sticks out of the opening. Its walls end where the part does.
  const z = Math.max(part.z, own.z)
  return { ...part, z, h: Math.min(part.z + part.h, own.z + own.h) - z }
}

/**
 * The face at a point of the solid. owner is the name the mesh gives for the touched triangle, unshortened,
 * point and normal are in world coordinates. undefined on round surfaces.
 */
export function faceAt(features: Feature[], owner: string, point: Vec3, normal: Vec3): Face | undefined {
  const part = partOf(features, owner)
  if (!part) return
  const found = facesOf(part).filter(
    (f) =>
      dot(frameOf(f.plane).z, normal) * f.side > SQUARE &&
      Math.abs(toPlane(f.plane, point)[2] - f.level) < NEAR,
  )
  if (part.mesh)
    return (
      found.find((f) => islandAt(f, ...(toPlane(f.plane, point).slice(0, 2) as Pt))) ??
      (found.length === 1 ? found[0] : undefined)
    )
  // A polygon can have two sides on one line. The nearer one is meant.
  const away = (f: Face) => {
    const [x, y] = toPlane(f.plane, point),
      ps = f.outline.flatMap((c) => (c.kind === 'line' ? [c.a] : [])),
      [xs, ys] = [ps.map((p) => p[0]), ps.map((p) => p[1])]
    return found.length < 2 || !ps.length
      ? 0
      : Math.max(0, Math.min(...xs) - x, x - Math.max(...xs)) +
          Math.max(0, Math.min(...ys) - y, y - Math.max(...ys))
  }
  return found.sort((a, b) => away(a) - away(b))[0]
}
/**
 * The face a saved reference means today. undefined when it is gone, as after a change of shape. Give the plane of
 * a sketch that lies on it to get the face in that sketch's own numbers, and undefined when it leans another way.
 */
export function faceOf(features: Feature[], ref: FaceRef | undefined, plane?: Plane): Face | undefined {
  const part = ref && partOf(features, ref.of)
  const face = part && facesOf(part).find((f) => f.key === ref.key)
  const found = face && ref?.flipped ? turnedOver(face) : face
  return plane ? facing(found, plane) : found
}
/** A face of a part that was cut out of another one, where the material is on the other side. */
function turnedOver(face: Face): Face {
  const back = { ...face, side: face.side > 0 ? -1 : 1, flipped: true } as Face
  // A sloped plane always faces out of the material. Seen from there it is the opposite one.
  return isMain(face.plane) ? back : facing(back, opposite(face.plane))!
}

/** What to call a face in the app: "Front of Box 1", "Floor of Box 1". */
export function faceName(features: Feature[], face: Face): string {
  const part = features.find((f) => f.id === face.of.split('~')[0]),
    inside = (face.of.endsWith('~wall') || part?.op === 'cut') !== !!face.flipped,
    up = face.side > 0
  const word = !isMain(face.plane)
    ? /^[+-][xy][tb]$/.test(face.key)
      ? 'Chamfer'
      : inside
        ? 'Inside wall'
        : Math.abs(frameOf(face.plane).z[2]) < 1e-9
          ? 'Wall'
          : 'Slope'
    : face.plane === 'xy'
      ? inside
        ? up
          ? 'Floor'
          : 'Ceiling'
        : up
          ? 'Top'
          : 'Underside'
      : inside
        ? 'Inside wall'
        : face.plane === 'xz'
          ? up
            ? 'Front'
            : 'Back'
          : up
            ? 'Right side'
            : 'Left side'
  return word + ' of ' + (part?.name ?? 'part')
}

export const reference = (face: FaceRef): FaceRef => ({
  of: face.of,
  key: face.key,
  ...(face.flipped ? { flipped: true } : {}),
})
export const sameFace = (a?: FaceRef, b?: FaceRef) =>
  a?.of === b?.of && a?.key === b?.key && !!a?.flipped === !!b?.flipped
export const sameSurface = (a?: FaceRef, b?: FaceRef) =>
  sameFace(a, b) ||
  (!a && b?.key === 'top' && !b.flipped && !b.of.includes('~')) ||
  (!b && a?.key === 'top' && !a.flipped && !a.of.includes('~'))
export type OnFace = Pick<Feature, 'plane' | 'z' | 'h' | 'support'> & { on: FaceRef }
/** What makes a new sketch lie on a face. */
export const onFace = (face: Face): OnFace => ({
  plane: face.plane,
  z: face.level,
  h: 0,
  support: face.of.split('~')[0],
  on: reference(face),
})
/** Pull a sketch out of its face by some mm, which adds material, or push it in with a negative number, which cuts. */
export function pullFrom(face: Pick<Face, 'level' | 'side'>, amount: number): Pick<Feature, 'z' | 'h' | 'op'> {
  const h = Math.abs(amount),
    op = amount < 0 ? 'cut' : 'join'
  // A part always grows up from its z. So whatever lies below the face in its plane starts lower by its height.
  return { h, op, z: (op === 'join') === face.side > 0 ? face.level : face.level - h }
}
/** How far a sketch is pulled out of its face now, negative when it cuts. */
export const pulled = (f: Feature) => (f.op === 'cut' ? -f.h : f.h)

/**
 * Put every sketch back on its face after an edit, wherever that face is now. Call it on the result of
 * modify(): it sets z from the face instead of adding to it, so nothing is counted twice and calling it
 * again changes nothing. x and y stay as modify() left them. Parts come before what stands on them, so a
 * stack moves along in one go, including older sketches that only name their support.
 */
export function follow<F extends Feature & { on?: FaceRef }>(features: F[]): F[] {
  let list = features
  const moved = new Map<string, number>()
  features.forEach((f, i) => {
    const plane = f.plane ?? 'xy',
      below = f.support ? features.find((s) => s.id === f.support) : undefined
    let z = f.z
    if (f.on) {
      const face = faceOf(list, f.on, plane)
      if (face && (f.op === 'join' || f.op === 'cut')) z = pullFrom(face, pulled(f)).z
    } else if (below && (below.plane ?? 'xy') === plane) z += moved.get(below.id) ?? 0
    // To the last digit. A gap of a billionth between two solids is still a gap.
    if (z === f.z) return
    moved.set(f.id, z - f.z)
    if (list === features) list = [...features]
    list[i] = { ...f, z }
  })
  return list
}
/**
 * The size that changes when a face itself is pulled: width, depth or height of its part, or the wall
 * of a shell for the faces inside it. undefined when it cannot be pulled, like the sides of a polygon.
 */
export function faceSize(features: Feature[], face: FaceRef): number | undefined {
  const own = features.find((f) => f.id === face.of.split('~')[0])
  if (!own || own.mesh || own.revolve || !(own.h > 0) || (own.through && face.key.length > 2)) return
  if (face.of.endsWith('~wall')) return own.shell?.wall
  return face.key === 'top' || face.key === 'bottom'
    ? own.h
    : own.shape !== 'rect' || face.key.length > 2
      ? undefined
      : face.key[1] === 'x'
        ? own.w
        : own.d
}
/** That size after pulling the face out of the material by some mm. In a pocket this makes it smaller. */
export function sizeAfter(features: Feature[], face: FaceRef, amount: number) {
  const own = features.find((f) => f.id === face.of.split('~')[0])
  const double = own?.symmetric && !face.of.endsWith('~wall') && ['top', 'bottom'].includes(face.key)
  // The side of a drafted part leans, so it gets wider faster than the side moves out.
  const lean = own?.draft && /^[+-]/.test(face.key) ? Math.cos((own.draft * Math.PI) / 180) : 1
  return (
    (faceSize(features, face) ?? 0) +
    (((own?.op === 'cut') !== !!face.flipped ? -amount : amount) * (double ? 2 : 1)) / lean
  )
}
/**
 * Move a face until its size is n mm. The opposite face stays where it is, and so does what was drawn on
 * other faces. What was drawn on this one comes along. Returns the same list when nothing changes.
 */
export function resize(features: Feature[], face: FaceRef, n: number): Feature[] {
  const size = faceSize(features, face),
    id = face.of.split('~')[0],
    own = features.find((f) => f.id === id)!
  if (size === undefined || !Number.isFinite(n) || Math.abs(n - size) < 1e-9) return features
  if (face.of.endsWith('~wall'))
    return follow(features.map((f) => (f === own ? constrain({ ...f, shell: { ...f.shell!, wall: n } }) : f)))
  if (face.key === 'top' || (own.symmetric && face.key === 'bottom'))
    return follow(modify(features, id, { h: n }))
  const next = { ...own },
    [sign, axis] = face.key
  if (face.key === 'bottom') {
    next.h = Math.max(0.1, n)
    next.z = own.z + own.h - next.h
  } else {
    const half = ((Math.max(0.1, n) - size) / 2) * (sign === '+' ? 1 : -1),
      turn = (own.rotation * Math.PI) / 180
    if (axis === 'x') {
      next.w = Math.max(0.1, n)
      next.x += half * Math.cos(turn)
      next.y += half * Math.sin(turn)
    } else {
      next.d = Math.max(0.1, n)
      next.x -= half * Math.sin(turn)
      next.y += half * Math.cos(turn)
    }
    // Pulling one side says that the part need not be square any more.
    next.equalSides = false
  }
  return follow(features.map((f) => (f === own ? constrain(next) : f)))
}
/** Whether a reference from a file can be trusted. known: ids of the parts read before this one. */
export const validFace = (v: unknown, known: { has(id: string): boolean }): v is FaceRef => {
  const r = v as FaceRef
  return (
    !!r &&
    typeof r === 'object' &&
    (r.flipped === undefined || typeof r.flipped === 'boolean') &&
    typeof r.of === 'string' &&
    /^[\w-]{1,64}(~(wall|\d{1,3}))?$/.test(r.of) &&
    known.has(r.of.split('~')[0]) &&
    typeof r.key === 'string' &&
    /^(top|bottom|[+-][xy][tb]?|(o\d{1,3})?e\d{1,4}|m(?:\.-?\d{1,15}){4}\.\d{1,6})$/.test(r.key)
  )
}
