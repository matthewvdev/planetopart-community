import { base, constrain, modify, round, uid, type Drawing, type Feature } from './model.ts'
import { circularPattern, linearPattern, mirror } from './patterns.ts'
import type { Pt } from './sketchTools.ts'
import { watchSteps, type WatchStep } from './watchSteps.ts'

// Dimensions in the sketch's own workplane. A support identifies where to
// sketch, not necessarily the finished body. For instance the dial starts on
// the floor of the pocket and becomes an independent solid.
type Profile = Pick<Feature, 'name' | 'x' | 'y' | 'w' | 'd' | 'z' | 'h' | 'color' | 'op'> & {
  shape: 'circle' | 'rect'
  plane?: 'xy' | 'yz'
  from?: WatchStep
  bottom?: boolean
  owner?: WatchStep
  through?: boolean
  radius?: number
  size?: number
}
const gold = '#dda461',
  porcelain = '#fff2d7'
const circle = (
  name: string,
  x: number,
  y: number,
  w: number,
  z: number,
  h: number,
  options: Partial<Profile> = {},
): Profile => ({ name, shape: 'circle', x, y, w, d: w, z, h, op: 'new', color: base.color, ...options })
const bar = (
  name: string,
  x: number,
  y: number,
  w: number,
  d: number,
  z: number,
  h: number,
  options: Partial<Profile>,
): Profile => ({ name, shape: 'rect', x, y, w, d, z, h, op: 'new', color: gold, ...options })
const cut = (owner: WatchStep, through = true): Partial<Profile> => ({ op: 'cut', owner, from: owner, through })
const floor = { from: 'watch-seat', bottom: true } as const
export const watchProfiles: Partial<Record<WatchStep, Profile>> = {
  'watch-outline': circle('Case', 0, 0, 42, 0, 0),
  'watch-seat': circle('Dial pocket', 0, 0, 36, 4, 2, cut('watch-outline', false)),
  'watch-insert': circle('Dial', 0, 0, 35.6, 4, 0.6, floor),
  'watch-window': circle('Movement window', 0, -7.5, 8.4, 4, 0.6, cut('watch-insert')),
  'watch-rotor': circle('Balance wheel', 0, -7.5, 7.8, 4, 0.4, { ...floor, color: gold }),
  'watch-wheel-bore': circle('Wheel opening', 0, -5.1, 1.6, 4, 0.4, cut('watch-rotor')),
  'watch-jewel': circle('Ruby bearing', 0, -7.5, 1.6, 4.4, 0.45, {
    from: 'watch-rotor',
    color: '#cc2b52',
    size: 0.12,
  }),
  'watch-index': bar('Hour marker', 0, 14.5, 1.2, 3.2, 4.6, 0.3, { from: 'watch-insert', radius: 0.12 }),
  'watch-minute-dot': circle('Minute dot', 0, 16.9, 0.6, 4.6, 0.2, { from: 'watch-insert', color: porcelain }),
  'watch-hour-hand': bar('Hour hand', 0, 5, 1.8, 10, 4.6, 0.35, { from: 'watch-insert', radius: 0.4 }),
  'watch-minute-hand': bar('Minute hand', 0, 7, 1, 14, 4.95, 0.3, {
    from: 'watch-hour-hand',
    color: porcelain,
    radius: 0.25,
  }),
  'watch-hub': circle('Pivot cap', 0, 0, 2.6, 5.25, 0.45, {
    from: 'watch-minute-hand',
    color: gold,
    size: 0.14,
  }),
  'watch-winder': circle('Crown', 0, 3, 5, 20.5, 3.5, { plane: 'yz', color: gold, size: 0.35 }),
  'watch-lug': bar('Lug', 10.5, 21, 3, 8, 1, 4, { op: 'join', owner: 'watch-outline', radius: 0.7 }),
  'watch-strap': bar('Leather strap', 0, 40, 18, 38, 1.5, 3, { color: '#723d2b', radius: 1.5, size: 0.4 }),
  'watch-hole': circle('Sizing hole', 0, -40, 3, 1.5, 3, cut('watch-reflect-strap')),
}

const edits = {
  'watch-raise': 'watch-outline',
  'watch-chamfer': 'watch-outline',
  'watch-paint': 'watch-insert',
  'watch-hour-angle': 'watch-hour-hand',
  'watch-minute-angle': 'watch-minute-hand',
} as const
export const seeds = {
  'watch-wheel-pattern': 'watch-wheel-bore',
  'watch-hours': 'watch-index',
  'watch-minute-ring': 'watch-minute-dot',
  'watch-reflect': 'watch-lug',
  'watch-reflect-strap': 'watch-strap',
  'watch-hole-row': 'watch-hole',
} as const
const count: Partial<Record<WatchStep, number>> = {
  'watch-wheel-pattern': 5,
  'watch-hours': 11,
  'watch-minute-ring': 59,
  'watch-reflect': 3,
  'watch-reflect-strap': 1,
  'watch-hole-row': 2,
}
// Use the construction history, never stock part IDs, names or group labels.
// A finish, rotation or pull edits an earlier sketch in place.
const index = new Map<WatchStep, number>()
let length = 0
for (const { id } of watchSteps) {
  const source = id in edits ? edits[id as keyof typeof edits] : undefined
  index.set(id, source ? index.get(source)! : length)
  length += watchProfiles[id] ? 1 : (count[id] ?? 0)
}
export function watchPart(task: WatchStep, doc: Drawing): Feature | undefined {
  return doc.features[index.get(task)!]
}
export function watchTargets(task: WatchStep, doc: Drawing, tool: string): Pt[] {
  const p = watchProfiles[task]
  if (!p || tool !== p.shape || doc.features.length !== index.get(task)) return []
  const { x, y, w, d } = p
  return p.shape === 'circle'
    ? [
        [x, y],
        [x + w / 2, y],
      ]
    : [
        [x - w / 2, y + d / 2],
        [x + w / 2, y - d / 2],
      ]
}

export function watchEdit(task: WatchStep, f: Feature): Partial<Feature> {
  switch (task) {
    case 'watch-raise':
      return { name: 'Case', h: 6 }
    case 'watch-chamfer':
      return { finish: 'chamfer', rim: 'top', size: 0.8, color: '#d79b78' }
    case 'watch-paint':
      return { color: '#153753' }
    case 'watch-hour-angle':
    case 'watch-minute-angle': {
      // Pivot the lower midpoint about the shaft, not the rectangle's center.
      const rotation = task === 'watch-hour-angle' ? 55 : -60
      const a = (rotation * Math.PI) / 180
      return { x: (-Math.sin(a) * f.d) / 2, y: (Math.cos(a) * f.d) / 2, rotation }
    }
    default:
      return {}
  }
}

// These are the same pattern operations the Pattern or mirror panel runs.
// Only the learner's own original is copied, including any custom finish.
export function watchCopies(task: keyof typeof seeds, doc: Drawing): Feature[] {
  const f = watchPart(seeds[task], doc)
  if (!f) return []
  const existingIds = doc.features.map((item) => item.id)
  switch (task) {
    case 'watch-reflect': {
      const second = watchPart(task, doc)
      return (
        second
          ? mirror([f, second], { plane: 'xz', offset: 0, existingIds })
          : mirror([f], { plane: 'yz', offset: 0, existingIds })
      ).features
    }
    case 'watch-reflect-strap':
      return mirror([f], { plane: 'xz', offset: 0, existingIds }).features
    case 'watch-hole-row':
      return linearPattern([f], { count: 3, spacing: 7, angle: -90, existingIds }).features
    default:
      return circularPattern([f], {
        count: 1 + count[task]!,
        center: task === 'watch-wheel-pattern' ? [0, -7.5] : [0, 0],
        angle: 360,
        rotateItems: true,
        existingIds,
      }).features
  }
}
export function watchFinish(p: Profile): Partial<Feature> {
  return {
    name: p.name,
    color: p.color,
    radius: p.radius ?? 0,
    finish: 'chamfer',
    rim: 'top',
    size: p.size ?? 0,
  }
}

// Only an explicit jump to a later exercise starts with the previous work.
// The live lesson never calls this to insert parts or to advance a step.
function checkpoint(before?: WatchStep): Drawing {
  const doc: Drawing = {
    id: uid(),
    name: 'Mechanical wristwatch',
    features: [],
    modified: Date.now(),
    selected: '',
  }
  for (const { id: task } of watchSteps) {
    if (task === before) break
    const p = watchProfiles[task]
    if (p) {
      const id = uid(),
        parent = p.owner && watchPart(p.owner, doc)
      const support = p.op === 'cut' ? parent?.id : undefined
      const { x, y, w, d, z, h, op, shape, plane = 'xy', through } = p
      doc.features.push(
        constrain({
          ...base,
          id,
          x,
          y,
          w,
          d,
          z,
          h,
          op,
          shape,
          plane,
          through,
          body: parent?.id ?? id,
          support,
          on: support ? { of: support, key: 'top' } : undefined,
          ...watchFinish(p),
        }),
      )
    } else if (task in seeds) {
      doc.features.push(...watchCopies(task as keyof typeof seeds, doc))
      if (task === 'watch-reflect') doc.features.push(...watchCopies(task, doc))
    } else {
      const f = watchPart(task, doc)!
      doc.features = modify(doc.features, f.id, watchEdit(task, f))
    }
  }
  return doc
}
export function watchCheckpoint(task?: WatchStep): Drawing {
  return checkpoint(task)
}

const goals = new Map<WatchStep, Drawing>()
export function nearWatch(n: number, goal: number) {
  return Math.abs(round(n - goal)) <= 0.02
}
export function watchDone(task: WatchStep, doc: Drawing): boolean {
  // Cache the numerical reference for each step. Earlier work must still be
  // present, so deleting a part cannot satisfy a later step by matching a count.
  if (!goals.has(task)) {
    const next = watchSteps[watchSteps.findIndex((s) => s.id === task) + 1]
    goals.set(task, checkpoint(next?.id))
  }
  const goal = goals.get(task)!
  if (doc.features.length < goal.features.length) return false
  const dial = watchPart('watch-insert', doc)
  const finish = watchPart('watch-insert', goal)?.color
  if (
    finish &&
    finish !== base.color &&
    dial &&
    (dial.color === base.color || dial.color === doc.features[0].color)
  )
    return false
  return goal.features.every((expected, i) => {
    const actual = doc.features[i]
    if (
      !actual ||
      actual.hidden ||
      actual.mesh ||
      actual.revolve ||
      actual.pattern ||
      actual.shell ||
      actual.symmetric ||
      actual.shape !== expected.shape ||
      actual.op !== expected.op ||
      (actual.plane ?? 'xy') !== expected.plane ||
      !!actual.through !== !!expected.through
    )
      return false
    const owner = expected.op === 'new' ? i : goal.features.findIndex((f) => f.id === expected.body)
    if (actual.body !== doc.features[owner]?.id) return false
    if (
      i === 0 &&
      expected.size &&
      (actual.rim !== 'top' || actual.finish !== 'chamfer' || !nearWatch(actual.size, expected.size))
    )
      return false
    if (
      (i === index.get('watch-strap') || i === index.get('watch-reflect-strap')) &&
      !nearWatch(actual.radius, 1.5)
    )
      return false
    if (!nearWatch(actual.w, expected.w) || !nearWatch(actual.d, expected.d)) return false
    // Through all follows the target body regardless of the initial drag depth.
    if (expected.through) {
      if (!(actual.h > 0) || !nearWatch(actual.z + actual.h, expected.z + expected.h)) return false
    } else {
      if (!nearWatch(actual.z, expected.z)) return false
      if (!nearWatch(actual.h, expected.h) && !(task === 'watch-outline' && nearWatch(actual.h, 6)))
        return false
    }
    // A later rotation is also valid evidence that the hand was sketched.
    const hand =
      i === index.get('watch-hour-hand')
        ? 'watch-hour-angle'
        : i === index.get('watch-minute-hand')
          ? 'watch-minute-angle'
          : undefined
    const { x, y, rotation } =
      hand && !expected.rotation && actual.rotation ? { ...expected, ...watchEdit(hand, expected) } : expected
    return (
      nearWatch(actual.x, x) &&
      nearWatch(actual.y, y) &&
      (actual.shape === 'circle' || nearWatch((actual.rotation - rotation) % 180, 0))
    )
  })
}
