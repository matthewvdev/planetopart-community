import type { Feature } from './model.ts'

/** External spur gears. Lengths are millimetres, pressure angle is in degrees.
 * Backlash is the total circumferential play of the pair at the pitch circle. */
export type GearSpec = {
  pair: boolean
  teeth: number
  driven: number
  module: number
  pressure: number
  backlash: number
  width: number
  bore: number
  drivenBore: number
}
export type GearProfile = {
  x: number
  y: number
  teeth: number
  pitch: number
  outer: number
  root: number
  bore: number
  /** Already phased, in millimetres relative to the shaft. */
  points: [number, number][]
}

export const defaultGear: GearSpec = {
  pair: true,
  teeth: 20,
  driven: 40,
  module: 1.5,
  pressure: 20,
  backlash: 0.15,
  width: 8,
  bore: 5,
  drivenBore: 8,
}

const pi = Math.PI
const mm = (value: number) => Number(value.toFixed(3))
function check(s: GearSpec) {
  if (!s || typeof s.pair !== 'boolean') throw Error('Choose one gear or a gear pair.')
  function range(value: number, min: number, max: number, label: string, unit: string) {
    if (!Number.isFinite(value) || value < min || value > max)
      throw Error(label + ' must be between ' + min + ' and ' + max + unit + '.')
  }
  // Match native project dimensions and half-pitch shaft distances on reload.
  function precision(value: number, digits: number, label: string) {
    if (Math.abs(value - Number(value.toFixed(digits))) > 1e-9)
      throw Error('Use at most ' + digits + ' decimal places for ' + label + '.')
  }
  range(s.module, 0.25, 10, 'Module', ' mm')
  precision(s.module, 2, 'module')
  range(s.width, 0.1, 500, 'Face width', ' mm')
  precision(s.width, 3, 'width')
  range(s.pressure, 20, 25, 'Pressure angle', '°')
  range(s.backlash, 0, Number((0.4 * s.module).toFixed(6)), 'Backlash', ' mm')
  function wheel(n: number, bore: number, name: string, active: boolean) {
    if (!Number.isInteger(n) || n < 12 || n > 80)
      throw Error(name + ' teeth must be a whole number from 12 to 80.')
    if (!Number.isFinite(bore) || bore < 0 || (bore > 0 && bore < 0.1) || bore > 10000)
      throw Error(name + ' bore must be at least 0.1 mm. Enter 0 for a solid gear.')
    precision(bore, 3, name.toLowerCase() + ' bore')
    const max = mm((n - 2.5) * s.module - 0.5)
    if (active && bore > max)
      throw Error(name + ' bore must be ' + max + ' mm or smaller to leave a 0.25 mm rim.')
  }
  wheel(s.teeth, s.bore, 'Driver', true)
  wheel(s.driven, s.drivenBore, 'Driven', s.pair)
}

export function savedGear(value: unknown): GearSpec | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const { pair, teeth, driven, module, pressure, backlash, width, bore, drivenBore } = value as GearSpec
  const spec = { pair, teeth, driven, module, pressure, backlash, width, bore, drivenBore }
  try {
    check(spec)
    return spec
  } catch {
    return
  }
}

type Polar = [radius: number, halfAngle: number]

/** One tooth from the root to the tip. The cutter rolls along the pitch
 * circle. Its straight edge generates the involute, and its sharp corner
 * traces the trochoid at the root, including undercut on small pinions. */
function flank(s: GearSpec, n: number): Polar[] {
  const R = (n * s.module) / 2,
    tip = R + s.module,
    depth = 1.25 * s.module,
    root = R - depth
  const a = (s.pressure * pi) / 180,
    base = R * Math.cos(a),
    tangent = Math.tan(a)
  // Both gears lose half the backlash, shared equally between two flanks.
  const half = (pi * s.module - s.backlash) / (4 * R)
  const inv = (t: number) => t - Math.atan(t)
  const roll = (r: number) => Math.sqrt(Math.max(0, (r / base) ** 2 - 1))
  const side = (t: number): Polar => [base * Math.hypot(1, t), half + inv(tangent) - inv(t)]
  const corner = (u: number): Polar => [
    Math.hypot(root, u),
    half + (depth * tangent + u) / R - Math.atan2(u, root),
  ]

  // For an undercut, the cutter corner sweeps past the base circle.
  // Follow it until it meets the outward branch of the involute again.
  let end = depth / tangent
  if (depth > R * Math.sin(a) ** 2) {
    let low = Math.sqrt(Math.max(0, base * base - root * root)),
      high = Math.sqrt(R * R - root * root)
    for (let i = 0; i < 44; i++) {
      const u = (low + high) / 2,
        [r, theta] = corner(u)
      if (theta < side(roll(r))[1]) low = u
      else high = u
    }
    end = (low + high) / 2
  }

  // Include the pitch point explicitly so tooth thickness is exact there.
  // A small pinion needs more samples per tooth. Limit large profiles
  // to 1,760 vertices so both gears fit the editor's STEP import budget.
  const points: Polar[] = []
  const steps = n <= 18 ? 7 : n <= 30 ? 5 : n <= 55 ? 4 : 3
  for (let k = 0; k <= steps; k++) points.push(corner((end * k) / steps))
  function add(from: number, to: number) {
    for (let k = 1; k <= steps; k++) points.push(side(from + ((to - from) * k) / steps))
  }
  add(roll(Math.hypot(root, end)), tangent)
  add(tangent, roll(tip))
  return points
}

function profile(s: GearSpec, n: number, bore: number, x: number, phase: number): GearProfile {
  const pitch = mm(n * s.module),
    outer = mm((n + 2) * s.module),
    root = mm((n - 2.5) * s.module)
  const line = flank(s, n)
  const points: [number, number][] = []
  function polar(r: number, theta: number) {
    points.push([r * Math.cos(theta), r * Math.sin(theta)])
  }
  for (let i = 0; i < n; i++) {
    const angle = phase + (i * 2 * pi) / n
    for (const [r, theta] of line) polar(r, angle - theta)
    polar(outer / 2, angle)
    for (let k = line.length - 1; k >= 0; k--) polar(line[k][0], angle + line[k][1])
    polar(root / 2, angle + pi / n)
  }
  return { x, y: 0, teeth: n, pitch, outer, root, bore, points }
}

export function gearPlan(spec: GearSpec) {
  check(spec)
  const { pair, teeth, driven, width } = spec
  const distance = pair ? mm(((teeth + driven) * spec.module) / 2) : 0
  const gears = [profile(spec, teeth, spec.bore, 0, 0)]
  // Aim a valley at the driver's +X tooth, for either parity of driven count.
  if (pair) gears.push(profile(spec, driven, spec.drivenBore, distance, pi - pi / driven))
  const features: Feature[] = []
  gears.forEach((gear, i) => {
    const id = i ? 'gear-driven' : 'gear-driver'
    const label = i ? 'Driven' : 'Driver'
    const { outer, x, y, bore } = gear
    // Use the tip circle to locate the shaft. The center of the outline's
    // bounding box would offset the bore on an odd-toothed gear.
    const root: Feature = {
      id,
      body: id,
      name: label + ' · ' + gear.teeth + ' teeth',
      shape: 'polygon',
      op: 'new',
      x,
      y,
      z: 0,
      w: outer,
      d: outer,
      h: width,
      radius: 0,
      rotation: 0,
      points: gear.points.map(([a, b]) => [a / outer, b / outer]),
      finish: 'chamfer',
      rim: 'both',
      size: 0,
      hidden: false,
      color: i ? '#e49b42' : '#6297d1',
    }
    features.push(root)
    if (bore)
      features.push({
        ...root,
        id: id + '-bore',
        name: label + ' bore',
        support: id,
        shape: 'circle',
        op: 'cut',
        through: true,
        points: undefined,
        w: bore,
        d: bore,
      })
  })
  return { gears, features, distance, ratio: pair ? driven / teeth : 1 }
}
