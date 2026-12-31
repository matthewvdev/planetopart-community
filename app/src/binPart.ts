import { base, constrain, uid, type Drawing, type Feature } from './model.ts'
import { layoutBin, savedBin, type BinSpec, type BinLayout } from './binLayout.ts'

/** Plain CAD features also open in versions that predate Part builder. */
export function binFeatures(plan: BinLayout): Feature[] {
  const { spec: b, cells, innerRadius, span, freeHeight } = plan
  const disc = b.shape === 'round'
  const root: Feature = {
    ...base,
    id: 'bin-base',
    body: 'bin-base',
    name: disc ? 'Round caddy' : 'Storage bin',
    shape: disc ? 'circle' : 'rect',
    w: b.width,
    d: b.depth,
    h: b.height,
    color: '#96b5dc',
    size: 0,
    radius: b.radius,
    rim: 'top',
  }
  const pocket: Feature = {
    ...root,
    id: 'bin-well',
    op: 'cut',
    support: root.id,
    name: 'Opening',
    z: b.floor,
    h: freeHeight,
    w: span,
    d: span,
    radius: disc ? 0 : innerRadius,
  }
  if (!disc)
    return [
      root,
      ...cells.map((c) => ({
        ...pocket,
        id: 'bin-r' + (c.row + 1) + '-c' + (c.column + 1),
        name: 'Row ' + (c.row + 1) + ' · Slot ' + (c.column + 1),
        x: c.x,
        y: c.y,
        w: c.w,
        d: c.d,
      })),
    ]
  const output = [root, pocket]
  if (cells.length > 1) {
    // Overlap the center and the inner wall, with the ends buried in the
    // existing cylinder. Do not leave coincident faces between spokes.
    const end = b.width / 2 - b.wall / 2,
      start = -b.divider / 2,
      mid = (end + start) / 2
    for (const c of cells) {
      const rotation = 90 - c.start!,
        angle = (rotation * Math.PI) / 180
      output.push(
        constrain({
          ...root,
          id: 'bin-spoke-' + (c.column + 1),
          name: 'Divider ' + (c.column + 1),
          op: 'join',
          shape: 'rect',
          w: end - start,
          d: b.divider,
          x: mid * Math.cos(angle),
          y: mid * Math.sin(angle),
          rotation,
          z: b.floor / 2,
          h: b.height - b.floor / 2,
        }),
      )
    }
  }
  return output
}
export function binTitle(plan: BinLayout) {
  return (
    (plan.spec.shape === 'round' ? 'Round caddy' : 'Storage bin') +
    ' · ' +
    (plan.cells.length === 1 ? 'Open' : plan.cells.length + ' slots')
  )
}
export function binDesign(plan: BinLayout, name?: string): Drawing {
  const features = binFeatures(plan)
  return {
    id: uid(),
    name: name || binTitle(plan),
    selected: features[0].id,
    features,
    bin: plan.spec,
    modified: Date.now(),
  }
}
function identical(a: Feature, b: Feature) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)] as (keyof Feature)[])
  for (const k of keys) if (k !== 'color' && k !== 'name' && a[k] !== b[k]) return false
  return true
}
// Never replace a sketch, a manual edit or linked dimension with a template.
// If a design has moved on, its original settings can seed a new copy.
export function canRebuildBin(doc: Drawing) {
  const bin = savedBin(doc.bin)
  if (
    !bin ||
    doc.combines?.length ||
    doc.paths?.length ||
    doc.planes?.length ||
    doc.sheets?.length ||
    doc.parameters?.links.length ||
    doc.parameters?.variables.length
  )
    return false
  const expected = binFeatures(layoutBin(bin))
  return expected.length === doc.features.length && expected.every((f, i) => identical(f, doc.features[i]))
}
export function binChanges(doc: Drawing, next: BinSpec): Partial<Drawing> {
  if (!canRebuildBin(doc))
    throw Error('Keep the manual edits in this project. Create a new design for these settings.')
  const plan = layoutBin(next)
  const originals = new Map(doc.features.map((f) => [f.id, f]))
  const oldPlan = layoutBin(doc.bin!)
  const last = binFeatures(oldPlan)
  const features = binFeatures(plan).map((f) => {
    const old = originals.get(f.id)
    const before = last.find((v) => v.id === f.id)
    return old ? { ...f, color: old.color, name: before?.name === old.name ? f.name : old.name } : f
  })
  const oldTitle = binTitle(oldPlan)
  const suffix = doc.name.slice(oldTitle.length)
  const derived = doc.name.startsWith(oldTitle) && (!suffix || /^ \(\d+\)$/.test(suffix))
  return {
    features,
    bin: plan.spec,
    selected: features[0].id,
    ...(derived ? { name: binTitle(plan) + suffix } : {}),
  }
}
