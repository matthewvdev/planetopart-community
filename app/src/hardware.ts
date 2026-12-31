import { base, constrain, round, type Feature } from './model.ts'
import type { Drill } from './drill.ts'

export type HardwareSpec = {
  kind: 'socket' | 'hex' | 'nut' | 'washer'
  size: number
  /** Distance from the underside of the head to the tip, in mm. Ignored for nuts and washers. */
  length: number
}

export const defaultHardware: HardwareSpec = { kind: 'socket', size: 4, length: 16 }
export type Clearance = 'close' | 'normal' | 'loose'

/**
 * Nominal envelopes for fit studies. All sizes in mm, without threads, tolerances or edge finishes.
 * DIN 912 socket cap (OD, key flats, socket depth) https://www.wasishop.de/pdf_datenblatt/din912_en.pdf
 * DIN 933 bolt (flats, height) https://www.fasteners.eu/standards/DIN/933/
 * DIN 934 nut height https://fastenersresource.com/sites/default/files/products/kanebridge/techsheets/MetDin934.pdf
 * DIN 125 A washer (OD, ID, thickness) https://www.hastelloybolts.com/dimensions/din-125-form-a-washers/
 * ISO 273 clearances and socket seats https://calibr.pro/tables/counterbore-size-chart/
 * For M2 and M2.5 the seat depth is a design choice of head height plus 0.2 mm.
 */
const metric = [
  // Size   Socket           Hex + nut          Washer              Clearance         Seat
  [2, [3.8, 1.5, 1], [4, 1.4, 1.6], [5, 2.2, 0.3], [2.2, 2.4, 2.6], [4.4, 2.2]],
  [2.5, [4.5, 2, 1.1], [5, 1.7, 2], [6, 2.7, 0.5], [2.7, 2.9, 3.1], [5.5, 2.7]],
  [3, [5.5, 2.5, 1.3], [5.5, 2, 2.4], [7, 3.2, 0.5], [3.2, 3.4, 3.6], [6.5, 3.4]],
  [4, [7, 3, 2], [7, 2.8, 3.2], [9, 4.3, 0.8], [4.3, 4.5, 4.8], [8, 4.4]],
  [5, [8.5, 4, 2.5], [8, 3.5, 4], [10, 5.3, 1], [5.3, 5.5, 5.8], [10, 5.4]],
  [6, [10, 5, 3], [10, 4, 5], [12, 6.4, 1.6], [6.4, 6.6, 7], [11, 6.4]],
  [8, [13, 6, 4], [13, 5.3, 6.5], [16, 8.4, 1.6], [8.4, 9, 10], [15, 8.6]],
  [10, [16, 8, 5], [17, 6.4, 8], [20, 10.5, 2], [10.5, 11, 12], [18, 10.6]],
  [12, [18, 10, 6], [19, 7.5, 10], [24, 13, 2.5], [13, 13.5, 14.5], [20, 12.6]],
] as const

export const hardwareSizes: number[] = metric.map(([size]) => size)
const rowFor = (size: number) => metric.find(([key]) => key === size)
const kinds: HardwareSpec['kind'][] = ['socket', 'hex', 'nut', 'washer']
const fits: Clearance[] = ['close', 'normal', 'loose']

export function savedHardware(value: unknown): HardwareSpec | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  const { kind, size, length } = value as HardwareSpec
  if (!kinds.includes(kind) || !rowFor(size) || !Number.isFinite(length) || length < 1 || length > 1000) return
  return { kind, size, length: round(length) }
}

export function hardwareHole(size: number, fit: Clearance = 'normal') {
  const row = rowFor(size)
  if (!row || !fits.includes(fit)) throw Error('Choose a metric screw size and clearance.')
  const [, , , , holes, [head, depth]] = row
  const diameter = holes[fits.indexOf(fit)]
  return { diameter, head, depth }
}

// Reopen an existing hole using its actual geometry. Individual edited dimensions are always authoritative.
export function holePreset(diameter: number, drill: Drill) {
  if (drill.style === 'sink') return
  for (const size of hardwareSizes) {
    for (const fit of fits) {
      const hole = hardwareHole(size, fit)
      if (
        diameter === hole.diameter &&
        (drill.style === 'plain' || (drill.head === hole.head && drill.depth === hole.depth))
      )
        return { size, fit }
    }
  }
}

function hexagon(flats: number): Pick<Feature, 'shape' | 'points' | 'w' | 'd'> {
  // Keep a regular hexagon even when the editor quantizes bounding dimensions to 0.001 mm.
  const radius = flats / Math.sqrt(3)
  const w = round(radius * 2)
  const r = radius / w
  return {
    shape: 'polygon',
    w,
    d: flats,
    points: [
      [r, 0],
      [r / 2, 0.5],
      [-r / 2, 0.5],
      [-r, 0],
      [-r / 2, -0.5],
      [r / 2, -0.5],
    ],
  }
}

export function hardwarePlan(spec: HardwareSpec) {
  const part = savedHardware(spec)
  if (!part) throw Error('Choose a metric part and a length from 1 to 1,000 mm.')
  const { kind, size, length } = part
  const [, [cap, key, recess], [flats, bolt, nut], [outer, inner, thickness]] = rowFor(size)!
  const socket = kind === 'socket',
    washer = kind === 'washer',
    screw = socket || kind === 'hex'
  const head = socket ? cap : washer ? outer : flats
  const h = socket ? size : washer ? thickness : screw ? bolt : nut
  const bore = washer ? inner : screw ? 0 : size
  const name = {
    socket: 'Socket cap screw',
    hex: 'Hex bolt',
    nut: 'Hex nut',
    washer: 'Flat washer',
  }[kind]
  const id = 'hardware-' + kind
  const root: Feature = {
    ...base,
    id,
    body: id,
    name: name + ' M' + size + (screw ? ' × ' + length : ''),
    ...(socket || washer ? { shape: 'circle' as const, w: head, d: head } : hexagon(flats)),
    z: 0,
    h,
    size: 0,
    radius: 0,
    color: '#859ab8',
  }
  const features: Feature[] = [root]
  // The bearing face is always z=0. Keep the shank attached to the lower face
  // and both openings attached to the upper face when editing the source solids.
  const child: Feature = {
    ...root,
    shape: 'circle',
    points: undefined,
    op: 'cut',
    support: id,
    on: { of: id, key: 'top' },
  }
  if (screw) {
    features.push({
      ...child,
      id: id + '-shaft',
      name: 'Shank Ø' + size,
      op: 'join',
      on: { of: id, key: 'bottom' },
      w: size,
      d: size,
      z: -length,
      h: length,
    })
    if (socket)
      features.push({
        ...child,
        id: id + '-drive',
        name: 'Hex socket · ' + key + ' mm',
        ...hexagon(key),
        z: h - recess,
        h: recess,
      })
  } else {
    features.push({
      ...child,
      id: id + '-bore',
      name: 'Bore Ø' + bore,
      w: bore,
      d: bore,
      through: true,
    })
  }
  return {
    features: features.map(constrain),
    width: root.w,
    height: round(h + (screw ? length : 0)),
    bore,
    head,
  }
}
