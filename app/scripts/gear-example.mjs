import { base } from '../src/model.ts'
import { emptyDesign, mechanicalChange } from '../src/mechanical.ts'
import { defaultGear, gearPlan } from '../src/gearPart.ts'

// One base with two integral shoulders and pins. The gear faces sit 1 mm
// above the base, with 0.25 mm radial space on each pin.
export function gearExample() {
  const doc = emptyDesign('Gear stand · 2 to 1')
  doc.id = 'ptp-preview18-gears'
  const { gears } = gearPlan(defaultGear)
  const plate = {
    ...base,
    name: 'Gear stand',
    x: 30,
    w: 106,
    d: 70,
    h: 4,
    size: 0.6,
    radius: 8,
    color: '#93acc6',
  }
  doc.features.push(plate)
  for (const { x, bore, teeth } of gears) {
    const shoulder = {
      ...plate,
      name: teeth + 'T shoulder',
      id: 'pad-' + teeth,
      op: 'join',
      shape: 'circle',
      x,
      w: bore + 4,
      d: bore + 4,
      radius: 0,
      size: 0,
      z: plate.h,
      h: 1,
      support: plate.id,
    }
    const pin = {
      ...shoulder,
      name: teeth + 'T pin',
      id: 'pin-' + teeth,
      z: shoulder.z + shoulder.h,
      h: defaultGear.width + 1,
      support: shoulder.id,
      w: bore - 0.5,
      d: bore - 0.5,
      size: 0.35,
      rim: 'top',
    }
    doc.features.push(shoulder, pin)
  }
  return {
    ...doc,
    ...mechanicalChange(
      doc,
      { kind: 'gear', spec: defaultGear },
      [{ name: 'Driver pin', x: 0, y: 0, z: plate.h + 1 }],
      0,
    ),
  }
}

// Lay all three parts flat with space between them so slicers that preserve
// placement won't accidentally fuse the gears to the stand.
export function gearPrintLayout(meshes) {
  if (meshes[0].id !== base.id || meshes.length !== 3) throw Error('Unexpected gear stand geometry')
  const { distance } = gearPlan(defaultGear)
  const layout = meshes.map((m, i) => {
    const shift = [
      [23, 35, 0],
      [18, 109, -5],
      [74 - distance, 109, -5],
    ][i]
    return { ...m, positions: m.positions.map((n, k) => n + shift[k % 3]) }
  })
  const footprints = layout.map(({ positions }) => {
    const bounds = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    positions.forEach((v, i) => {
      const axis = i % 3
      bounds[axis] = Math.min(v, bounds[axis])
      bounds[axis + 3] = Math.max(v, bounds[axis + 3])
    })
    if (Math.abs(bounds[2]) > 1e-5) throw Error('Part is off the build plate')
    if (bounds[0] < 0 || bounds[1] < 0 || bounds[3] > 106 || bounds[4] > 141)
      throw Error('The complete stand should fit within 106 × 141 mm')
    return bounds
  })
  for (const [i, a] of footprints.entries())
    for (const b of footprints.slice(i + 1))
      if (Math.max(b[0] - a[3], a[0] - b[3], b[1] - a[4], a[1] - b[4]) < 6)
        throw Error('Leave 6 mm between printed parts')
  return layout
}
