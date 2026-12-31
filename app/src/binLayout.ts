/** An empty size means "share the remaining space". Lengths are in mm. */
export type Size = number | null
export type BinRow = { depth: Size; widths: Size[] }
export type BinSpec = {
  version: 1
  shape: 'rectangle' | 'rounded' | 'round'
  width: number
  depth: number
  height: number
  wall: number
  floor: number
  divider: number
  radius: number
  rows: BinRow[]
}
export type Compartment = {
  x: number
  y: number
  w: number
  d: number
  row: number
  column: number
  // For a round bin, x and y indicate a point inside the sector, w and d
  // are the angle and usable radius. Angle zero is at the back (+Y).
  start?: number
}
export interface BinLayout {
  spec: BinSpec
  cells: Compartment[]
  depths: number[]
  widths: number[][]
  innerRadius: number
  available: number
  span: number
  depth: number
  freeHeight: number
}
export const maxRows = 8
export const maxSlots = 8
export const mm = (n: number) => Math.round(n * 100) / 100
export const blankRow = (count: number): BinRow => ({ depth: null, widths: Array(count).fill(null) })
export const presets = {
  tray: 'Parts tray',
  bin: 'Open bin',
  grid: 'Equal grid',
  round: 'Round caddy',
}
export function defaultBin(key: keyof typeof presets = 'tray'): BinSpec {
  const standard: BinSpec = {
    version: 1,
    shape: 'rounded',
    width: 160,
    depth: 96,
    height: 32,
    wall: 2,
    floor: 2.4,
    divider: 2,
    radius: 7,
    rows: [blankRow(3), { depth: null, widths: [55, null] }],
  }
  if (key === 'bin') return { ...standard, width: 120, depth: 80, height: 60, rows: [blankRow(1)] }
  if (key === 'grid')
    return {
      ...standard,
      shape: 'rectangle',
      depth: 120,
      height: 24,
      rows: Array.from({ length: 3 }, () => blankRow(4)),
    }
  if (key === 'round') return { ...standard, shape: 'round', width: 108, height: 56, rows: [blankRow(4)] }
  return standard
}
const fail = (message: string): never => {
  throw new Error(message)
}
const finiteSize = (v: Size) => v === null || (Number.isFinite(v) && v > 0 && v <= 5000 && mm(v) === v)
const measure = (v: number, label: string, low: number, high = 5000) => {
  if (!Number.isFinite(v) || v < low || v > high || v !== mm(v))
    fail(label + ' must be between ' + low + ' and ' + high + ' mm, with up to two decimal places.')
  return v
}
// Work in hundredths. Tallying the rounded cuts independently would let
// the last opening consume a fraction of a divider on every round trip.
export function apportion(values: Size[], space: number, name: string, min: number, unit = 'mm') {
  const total = Math.round(space * 100),
    auto = values.filter((v) => v === null).length
  const available = total - values.reduce<number>((sum, v) => sum + Math.round((v ?? 0) * 100), 0)
  if (values.some((v) => !finiteSize(v) || (v !== null && v < min)))
    fail(name + ' must be at least ' + min + ' ' + unit + '. Enter a size or leave it on Auto.')
  if (!auto && available !== 0)
    fail(
      name + ' must add up to ' + total / 100 + ' ' + unit + '. Clear one size to fit the remaining space.',
    )
  if (available < auto * Math.round(min * 100))
    fail(
      name +
        ' need more space. Allow ' +
        min +
        ' ' +
        unit +
        ' per opening, reduce a fixed size or use fewer slots.',
    )
  let index = 0
  return values.map(
    (value) => value ?? (Math.floor(available / auto) + (index++ < available % auto ? 1 : 0)) / 100,
  )
}
export function layoutBin(input: BinSpec): BinLayout {
  if (!input || input.version !== 1 || !['rectangle', 'rounded', 'round'].includes(input.shape))
    fail('Choose a bin shape.')
  const disc = input.shape === 'round'
  const width = measure(input.width, disc ? 'Diameter' : 'Width', 5)
  const depth = disc ? width : measure(input.depth, 'Depth', 5)
  const height = measure(input.height, 'Height', 1)
  const wall = measure(input.wall, 'Wall thickness', 0.2)
  const floor = measure(input.floor, 'Floor thickness', 0.2)
  const divider = measure(input.divider, 'Divider thickness', 0.2)
  const radius = input.shape === 'rounded' ? measure(input.radius, 'Corner radius', 0.2) : 0
  if (radius * 2 >= Math.min(width, depth))
    fail('Keep the corner radius below half the smaller outside dimension.')
  const span = mm(width - 2 * wall),
    available = mm(depth - 2 * wall),
    freeHeight = mm(height - floor)
  if (Math.min(span, available) < 2)
    fail('The walls meet. Reduce wall thickness or increase the outside size.')
  if (freeHeight < 0.5) fail('The floor leaves no usable space. Leave at least 0.5 mm below the rim.')
  if (!Array.isArray(input.rows) || !input.rows.length || input.rows.length > (disc ? 1 : maxRows))
    fail('Choose between 1 and ' + (disc ? 1 : maxRows) + ' rows.')
  const rows = input.rows.map((r, i) => {
    if (!r || !Array.isArray(r.widths) || r.widths.length < 1 || r.widths.length > maxSlots)
      fail('Choose between 1 and ' + maxSlots + ' compartments in row ' + (i + 1) + '.')
    return { depth: disc ? null : r.depth, widths: r.widths.map((n) => n) }
  })
  const spec: BinSpec = {
    version: 1,
    shape: input.shape,
    width,
    depth,
    height,
    wall,
    floor,
    divider,
    radius,
    rows,
  }
  const cells: Compartment[] = []
  const innerRadius = disc ? span / 2 : mm(Math.max(0, radius - wall))
  if (disc) {
    const count = rows[0].widths.length
    const widths = apportion(rows[0].widths, 360, 'Sector angles', 10, '°')
    // A divider overlaps the wall by half its thickness without penetrating
    // the outer cylinder. Make room for both sides of even the narrowest slot.
    if (
      count > 1 &&
      (Math.hypot(width / 2 - wall / 2, divider / 2) >= width / 2 - 0.01 ||
        widths.some(
          (angle) => 2 * innerRadius * Math.sin((Math.min(90, angle / 2) * Math.PI) / 180) < divider + 1,
        ))
    )
      fail('The dividers do not fit. Try a larger diameter, a wider angle or a thinner divider.')
    let start = 0
    widths.forEach((angle, column) => {
      const mid = ((start + angle / 2) * Math.PI) / 180
      const r = count === 1 ? 0 : innerRadius * 0.65
      cells.push({
        row: 0,
        column,
        x: r * Math.sin(mid),
        y: r * Math.cos(mid),
        w: angle,
        d: innerRadius,
        start: mm(start),
      })
      start += angle
    })
    return { spec, cells, depths: [span], widths: [widths], innerRadius, available, span, depth, freeHeight }
  }
  const min = Math.max(1, mm(2 * innerRadius + 0.02))
  const room = mm(available - divider * (rows.length - 1))
  if (room < mm(min * rows.length))
    fail('The rows do not fit. Reduce the corner radius or row count, or increase the depth.')
  const depths = apportion(
    rows.map((r) => r.depth),
    room,
    'Row depths',
    min,
  )
  let top = available / 2
  const widths = rows.map(({ widths: values }, row) => {
    const run = mm(span - divider * (values.length - 1))
    if (run < mm(min * values.length))
      fail('Row ' + (row + 1) + ' is too narrow. Reduce the corner radius, divider thickness or slot count.')
    const sizes = apportion(values, run, 'Row ' + (row + 1) + ' widths', min)
    let left = -span / 2
    sizes.forEach((w, column) => {
      cells.push({
        x: Math.round((left + w / 2) * 1000) / 1000,
        y: Math.round((top - depths[row] / 2) * 1000) / 1000,
        w,
        d: depths[row],
        row,
        column,
      })
      left += w + divider
    })
    top -= depths[row] + divider
    return sizes
  })
  return { spec, cells, depths, widths, innerRadius, available, span, depth, freeHeight }
}
export function savedBin(spec: BinSpec | undefined) {
  // Invalid optional metadata must never prevent opening usable CAD features.
  if (spec)
    try {
      return layoutBin(spec).spec
    } catch {}
  return undefined
}

// Offer a one-click way out of an overconstrained layout. Leave intentional
// fixed sizes untouched until the maker chooses the correction.
export function fittingRemainder(spec: BinSpec) {
  const mismatched = (values: Size[], target: number) =>
    values.every((v) => v !== null && finiteSize(v)) &&
    Math.abs(values.reduce<number>((s, n) => s + (n ?? 0), 0) - target) > 0.005
  const round = spec.shape === 'round'
  const inner = (length: number, count: number) => length - spec.wall * 2 - (count - 1) * spec.divider
  const changeDepth =
    !round &&
    mismatched(
      spec.rows.map((r) => r.depth),
      inner(spec.depth, spec.rows.length),
    )
  let changed = changeDepth ? 1 : 0
  let label = 'Fit last row'
  const rows = spec.rows.map((r, index) => {
    const widths = r.widths.slice()
    if (mismatched(widths, round ? 360 : inner(spec.width, widths.length))) {
      widths[widths.length - 1] = null
      changed++
      label = round ? 'Fit last angle' : 'Fit last slot in row ' + (index + 1)
    }
    return { widths, depth: changeDepth && index === spec.rows.length - 1 ? null : r.depth }
  })
  if (!changed) return
  try {
    layoutBin({ ...spec, rows })
    return { rows, label: changed === 1 ? label : 'Fit last sizes automatically' }
  } catch {
    return
  }
}

// Move only the two openings on either side of a handle. One stays on Auto
// so an outside size change still has somewhere to go. Work from the plan
// at pointer-down to avoid accumulating hundredth-of-a-millimeter errors.
export type Division = 'width' | 'depth' | 'angle'
export function moveDivider(
  plan: BinLayout,
  kind: Division,
  row: number,
  index: number,
  delta: number,
): BinSpec {
  const { spec, innerRadius } = plan
  const across = kind === 'depth'
  const sizes = across ? plan.depths : plan.widths[row]
  if (
    !Number.isFinite(delta) ||
    !Number.isInteger(index) ||
    !sizes ||
    index < 0 ||
    index + 1 >= sizes.length ||
    (kind === 'angle') !== (spec.shape === 'round')
  )
    return spec
  const min =
    kind === 'angle'
      ? Math.max(
          10,
          Math.ceil((Math.asin(Math.min(1, (spec.divider + 1) / (2 * innerRadius))) * 36000) / Math.PI) / 100,
        )
      : Math.max(1, mm(2 * innerRadius + 0.02))
  const sum = mm(sizes[index] + sizes[index + 1])
  const a = mm(Math.min(sum - min, Math.max(min, sizes[index] + delta)))
  if (a === sizes[index]) return spec
  const replace = (i: number) => (i === index ? a : i === index + 1 ? null : sizes[i])
  const rows = spec.rows.map((r, i) =>
    across ? { ...r, depth: replace(i) } : i === row ? { ...r, widths: sizes.map((_, j) => replace(j)) } : r,
  )
  return { ...spec, rows }
}
