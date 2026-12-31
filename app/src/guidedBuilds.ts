import type { Pt } from './sketchTools.ts'
import { base, modify, type Drawing, type Feature } from './model.ts'
import { blankRow, layoutBin } from './binLayout.ts'
import { binFeatures, canRebuildBin } from './binPart.ts'
import { defaultGear, type GearSpec } from './gearPart.ts'
import { holePlan, placeCenter, startHoles } from './holes.ts'
import { canUpdatePart, emptyDesign, mechanicalChange, partDesign } from './mechanical.ts'

export const builds = [
  {
    id: 'tag',
    title: 'Key tag',
    description: 'Round a pocket-sized tag, drill a ring hole and bevel the rim.',
    steps: ['tag-start', 'tag-corners', 'tag-hole', 'tag-bevel'],
  },
  {
    id: 'tray',
    title: 'Parts tray',
    description: 'Cut two matching pockets and leave a divider between them.',
    steps: ['tray-start', 'tray-corners', 'tray-left', 'tray-right'],
  },
  {
    id: 'spacer',
    title: 'Flanged spacer',
    description: 'Join two cylinders and bore a hole through their shared axis.',
    steps: ['spacer-start', 'spacer-shoulder', 'spacer-bore', 'spacer-bevel'],
  },
  {
    id: 'gears',
    title: 'Spur gear pair',
    description: 'Mesh two gears at a 2∶1 ratio and size both shaft holes.',
    steps: ['gears-start', 'gears-driver', 'gears-pair', 'gears-driven'],
  },
] as const

export type BuildStep = (typeof builds)[number]['steps'][number]
export const buildTitles: Record<BuildStep, string> = {
  'tag-start': 'Raise the tag',
  'tag-corners': 'Round the corners',
  'tag-hole': 'Drill the ring hole',
  'tag-bevel': 'Bevel the top rim',
  'tray-start': 'Raise the tray blank',
  'tray-corners': 'Round the outside',
  'tray-left': 'Cut the first pocket',
  'tray-right': 'Match the pockets',
  'spacer-start': 'Make the flange',
  'spacer-shoulder': 'Join the shoulder',
  'spacer-bore': 'Bore the center',
  'spacer-bevel': 'Bevel the shoulder',
  'gears-start': 'Size the driver',
  'gears-driver': 'Fit the input shaft',
  'gears-pair': 'Add the driven gear',
  'gears-driven': 'Fit the output shaft',
}
export function isBuildStep(s: string): s is BuildStep {
  return Object.hasOwn(buildTitles, s)
}

// Guide only the sketch placement. Choosing a plane, drawing and pulling the
// profile all stay in the regular editor.
export function buildTargets(task: BuildStep, doc: Drawing, tool: string): Pt[] {
  if (doc.features.length !== 1) return []
  if (task === 'tray-left' && tool === 'rect')
    return [
      [-46, 28],
      [-2, -28],
    ]
  if (task === 'spacer-shoulder' && tool === 'circle')
    return [
      [0, 0],
      [13, 0],
    ]
  return []
}

const tray = layoutBin({
  version: 1,
  shape: 'rounded',
  width: 100,
  depth: 64,
  height: 20,
  radius: 8,
  floor: 3,
  wall: 4,
  divider: 4,
  rows: [blankRow(2)],
})

const gearEdits: Partial<Record<BuildStep, Partial<GearSpec>>> = {
  'gears-start': { teeth: 20 },
  'gears-driver': { bore: 5 },
  'gears-pair': { pair: true, driven: 40 },
  'gears-driven': { drivenBore: 8 },
}

export function buildCheckpoint(task: BuildStep) {
  const course = builds.find((b) => b.steps.some((t) => t === task))!
  let doc: Drawing
  if (course.id === 'gears') {
    doc = partDesign({
      kind: 'gear',
      spec: { ...defaultGear, pair: false, teeth: 16, driven: 32, bore: 0, drivenBore: 0 },
    })
    doc.name = course.title
    // partDesign shares its origin seat across recipes. Keep practice copies independent.
    doc.mechanical = structuredClone(doc.mechanical)
  } else {
    const profile: Feature = { ...base, id: course.id, body: course.id, h: 0, size: 0, radius: 0, rim: 'top' }
    if (course.id === 'tag') Object.assign(profile, { name: 'Tag', w: 60, d: 26, color: '#f0a655' })
    if (course.id === 'tray') Object.assign(profile, binFeatures(tray)[0], { h: 0, radius: 0 })
    if (course.id === 'spacer')
      Object.assign(profile, { name: 'Flange', shape: 'circle', w: 44, d: 44, color: '#50b7b4' })
    doc = { ...emptyDesign(course.title), features: [profile], selected: profile.id }
  }
  // A jump or restart replays only earlier operations, with its own project and history.
  for (const step of course.steps) {
    if (step === task) break
    doc = { ...doc, ...buildChanges(step, doc) }
  }
  return doc
}

function gearDone(task: BuildStep, doc: Drawing) {
  const part = doc.mechanical?.[0]
  if (part?.kind !== 'gear' || part.ids.length !== doc.features.length || !canUpdatePart(doc, part))
    return false
  const g = part.spec
  if (g.teeth !== 20 || g.module !== 1.5 || g.width !== 8 || g.pressure !== 20 || g.backlash !== 0.15)
    return false
  if (task === 'gears-start') return true
  if (g.bore !== 5) return false
  if (task === 'gears-driver') return true
  if (!g.pair || g.driven !== 40) return false
  return task === 'gears-pair' || g.drivenBore === 8
}

// Validate native operations and dimensions, not generated item names or ids.
// A learner may use the regular editor, undo an earlier step or reopen the project.
function solid(f: Feature | undefined, shape: Feature['shape'], w: number, d: number, h: number, z = 0, x = 0) {
  return !!f && f.shape === shape && f.w === w && f.d === d && f.h === h && f.z === z && f.x === x && f.y === 0
}
function hole(f: Feature | undefined, diameter: number, x: number) {
  return (
    !!f &&
    f.op === 'cut' &&
    f.shape === 'circle' &&
    f.through === true &&
    f.h > 0 &&
    f.w === diameter &&
    f.d === diameter &&
    f.x === x &&
    f.y === 0 &&
    (!f.drill || f.drill.style === 'plain')
  )
}
function bevel(f: Feature) {
  return f.size === 1 && f.finish === 'chamfer' && f.rim === 'top'
}
function well(f: Feature | undefined, x: number) {
  return !!f && solid(f, 'rect', 44, 56, 17, 3, x) && f.op === 'cut' && f.radius === 4 && !f.through && !f.size
}

export function buildDone(task: BuildStep, doc: Drawing): boolean {
  if (doc.combines?.length) return false
  if (gearEdits[task]) return gearDone(task, doc)
  const [root, second, third] = doc.features
  if (
    !root ||
    root.op !== 'new' ||
    doc.features.some(
      (f) =>
        f.body !== root.id ||
        f.hidden ||
        f.pattern ||
        f.mesh ||
        f.revolve ||
        f.shell ||
        f.draft ||
        f.loft ||
        f.sweep ||
        f.outlines ||
        (f.plane && f.plane !== 'xy') ||
        (f.shape === 'rect' && f.rotation % 180),
    )
  )
    return false
  if (solid(root, 'rect', 60, 26, 4)) {
    if (task === 'tag-start') return true
    if (root.radius !== 9) return false
    if (task === 'tag-corners') return true
    if (!hole(second, 6, -21) || doc.features.length !== 2) return false
    return task === 'tag-hole' || (task === 'tag-bevel' && bevel(root))
  }
  if (solid(root, 'rect', 100, 64, 20) && !root.size) {
    if (task === 'tray-start') return true
    if (root.radius !== 8) return false
    if (task === 'tray-corners') return true
    if (!well(second, -24)) return false
    return task === 'tray-left' || (task === 'tray-right' && doc.features.length === 3 && well(third, 24))
  }
  if (solid(root, 'circle', 44, 44, 5) && !root.size) {
    if (task === 'spacer-start') return true
    if (!solid(second, 'circle', 26, 26, 13, 5) || second.op !== 'join') return false
    if (task === 'spacer-shoulder') return true
    if (!hole(third, 12, 0) || doc.features.length !== 3) return false
    return task === 'spacer-bore' || (task === 'spacer-bevel' && bevel(second))
  }
  return false
}

// Reconstruct earlier geometry only when opening a fresh practice copy.
export function buildChanges(task: BuildStep, doc: Drawing): Partial<Drawing> {
  const [root, second] = doc.features
  const issue = 'Check the earlier dimensions or use Restart in a copy in Step hint.'
  const propose = (change: Partial<Drawing>) => {
    if (!buildDone(task, { ...doc, ...change })) throw Error(issue)
    return change
  }
  const edit = (f: Feature | undefined, patch: Partial<Feature>) => {
    if (!f) throw Error(issue)
    return propose({ features: modify(doc.features, f.id, patch), selected: f.id })
  }
  const append = (f: Feature) => {
    if (doc.features.some((item) => item.id === f.id)) throw Error(issue)
    return propose({ features: [...doc.features, f], selected: f.id })
  }

  if (!root) throw Error(issue)
  switch (task) {
    case 'tag-start':
      return edit(root, { h: 4 })
    case 'tray-start':
      return edit(root, { h: 20 })
    case 'spacer-start':
      return edit(root, { h: 5 })
    case 'tray-corners':
      return edit(root, { radius: 8 })
    case 'tag-corners':
      return edit(root, { radius: 9 })
    case 'tray-left':
    case 'tray-right': {
      const index = task === 'tray-left' ? 1 : 2
      if (doc.features.length !== index) throw Error(issue)
      const change = append({ ...binFeatures(tray)[index], body: root.id, support: root.id, color: root.color })
      if (index === 2 && canRebuildBin({ ...doc, ...change, bin: tray.spec }))
        change.bin = structuredClone(tray.spec)
      return change
    }
    case 'spacer-shoulder':
      if (doc.features.length !== 1) throw Error(issue)
      return append({
        ...base,
        id: 'shoulder',
        name: 'Shoulder',
        body: root.id,
        support: root.id,
        shape: 'circle',
        op: 'join',
        w: 26,
        d: 26,
        h: 13,
        z: 5,
        radius: 0,
        rim: 'top',
        size: 0,
        color: root.color,
      })
    case 'tag-hole':
    case 'spacer-bore': {
      const tag = task === 'tag-hole'
      if (doc.features.length !== (tag ? 1 : 2)) throw Error(issue)
      const owner = tag ? root : second
      const draft = placeCenter(startHoles(doc, owner), [tag ? -21 : 0, 0])
      const { features, selected } = holePlan(doc, { ...draft, diameter: tag ? 6 : 12, length: tag ? 4 : 18 })
      return propose({ features, selected })
    }
    case 'tag-bevel':
    case 'spacer-bevel':
      return edit(task === 'tag-bevel' ? root : second, { finish: 'chamfer', rim: 'top', size: 1 })
    default: {
      const part = doc.mechanical?.[0]
      if (part?.kind !== 'gear') throw Error(issue)
      const spec = { ...part.spec, ...gearEdits[task] }
      return propose(mechanicalChange(doc, { kind: 'gear', spec }, part.seats, part.angle, part))
    }
  }
}
