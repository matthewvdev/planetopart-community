import { evaluate } from '../../src/variables.ts'
import { dimension } from '../../src/dimension.ts'

const portNames = {
  casePort: ['case', 'Housing opening'],
  frontPort: ['cover', 'Faceplate opening'],
  gasketHole: ['gasket', 'Trim ring opening'],
  focusHole: ['focus', 'Focus ring opening'],
  bezelHole: ['bezel', 'Front ring opening'],
}
const roots =
  'back case cover grip flash frost finder window finderEye status badge1 badge2 badge3 release button speed sleeve gasket focus bezel seat glass iris eye'.split(
    ' ',
  )
const near = (n, target) => Number.isFinite(n) && Math.abs(n - target) < 0.0005
export const maxSize = 1024 * 1024

export function predict(answer) {
  const value = dimension(answer)
  if (!Number.isFinite(value) || value <= 0)
    return { hint: 'Enter a diameter in millimeters. A calculation works too.' }
  if (near(value, 36.4))
    return { ok: true, hint: '36.4 mm. There is a 0.2 mm gap on each side. Now make the change in the editor.' }
  if (value <= 36) return { hint: 'There is no room around the barrel yet. Allow a gap on both sides.' }
  if (near(value, 36.2))
    return { hint: 'That allows 0.2 mm across the whole diameter. How many sides need that gap?' }
  return { hint: 'Start with 36 mm. Add the clearance once on the left and once on the right.' }
}

// Self-check for this exercise only. It reads the six dimension records in a
// native project and tests two independent changes with the editor's evaluator.
// It never interprets source code or presents a check as a simulation.
export function checkProject(doc) {
  const features = doc?.features
  if (!Array.isArray(features) || features.length > 500 || !features.every((f) => typeof f?.id === 'string'))
    return { message: 'Choose a saved .planetopart project from this exercise.' }
  const byId = new Map(features.map((f) => [f.id, f]))
  if (byId.size !== features.length || !byId.has('sleeve') || !byId.has('casePort'))
    return {
      message: 'Open the pocket camera as a new copy. Save the editable project and choose that file here.',
    }
  const dimensions = doc.parameters
  let current, next, gap
  try {
    current = evaluate(dimensions)
    const probe = (name, formula) =>
      evaluate({
        ...dimensions,
        variables: dimensions.variables.map((v) => (v.name.toLowerCase() === name ? { ...v, formula } : v)),
      })
    next = probe('barrel', '40 mm')
    gap = probe('clearance', '0.35 mm')
  } catch {
    return {
      message:
        'Open Variables in the editor and check the named formulas. Keep the original links and apply changes before saving.',
    }
  }
  const checked = []
  const check = (ok, yes, no) => {
    checked.push({ ok: !!ok, text: ok ? yes : no })
  }
  const bar = byId.get('sleeve')
  const circle = (f, diameter) => f?.shape === 'circle' && near(f.w, diameter) && near(f.d, diameter)
  const through = (f, parent) =>
    f?.op === 'cut' &&
    f.body === parent &&
    f.through === true &&
    !f.pattern &&
    !f.hidden &&
    near(f.x, bar.x) &&
    near(f.y, bar.y) &&
    (f.plane || 'xy') === (bar.plane || 'xy')
  const linked = (table, name, target) => near(table.links.get('part:' + name + ':w'), target)
  // A Combine consumes its tool even though both new-body features stay in history.
  const consumed = new Set(
    (Array.isArray(doc.combines) ? doc.combines : [])
      .filter((c) => c && !c.hidden && c.a !== c.b && byId.has(c.a))
      .map((c) => c.b),
  )
  const kept = roots.filter(
    (k) => byId.get(k)?.op === 'new' && byId.get(k)?.body === k && !consumed.has(k),
  ).length
  check(
    kept === 24,
    'All 24 original bodies are still separate.',
    'Found ' + kept + ' of 24 original bodies. Undo any merges or open a fresh camera copy.',
  )
  check(
    near(current.values.get('barrel'), 36) &&
      circle(bar, 36) &&
      linked(current, 'sleeve', 36) &&
      linked(next, 'sleeve', 40) &&
      linked(gap, 'sleeve', 36),
    'Lens barrel measures 36 mm and follows Barrel.',
    'Set Barrel to 36 mm in Variables. Leave Lens barrel linked, apply the change and save again.',
  )
  check(
    near(current.values.get('clearance'), 0.2) &&
      near(current.values.get('opening'), 36.4) &&
      near(next.values.get('opening'), 40.4) &&
      near(gap.values.get('opening'), 36.7),
    'Opening follows both Barrel and Clearance.',
    'Set Clearance to 0.2 mm and link Opening to Barrel + 2 × Clearance.',
  )
  const misses = [],
    fixed = []
  for (const [id, [parent, name]] of Object.entries(portNames)) {
    const f = byId.get(id)
    if (!circle(f, 36.4) || !through(f, parent)) misses.push(name)
    if (!linked(current, id, 36.4) || !linked(next, id, 40.4) || !linked(gap, id, 36.7)) fixed.push(name)
  }
  check(
    !misses.length,
    'All five centered through cuts measure 36.4 mm.',
    'Check the size, center and through cut on ' + misses.join(', ') + '.',
  )
  check(
    !fixed.length,
    'Five links respond to a new barrel and a new clearance.',
    'Use Opening for the diameter of ' + fixed.join(', ') + '. A fixed number will not follow the next change.',
  )
  const grip = byId.get('grip')
  check(
    near(grip?.w, 23) && near(grip?.d, 49) && near(grip?.h, 6),
    'The grip stayed 23 × 49 × 6 mm.',
    'Keep the grip at its original size for this check. Customize it in a second copy.',
  )
  return { checked, ok: checked.every((r) => r.ok) }
}
