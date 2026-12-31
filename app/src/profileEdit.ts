import * as K from './constraints.ts'
import type { ProfileRule } from './model.ts'
import { constrain, round, validLoop, type Feature } from './model.ts'
import {
  angleOf,
  between,
  cutCorner,
  distance,
  heading,
  line,
  polar,
  roundCorner,
  sub,
  pointAt,
  type Pt,
} from './sketchTools.ts'

export type EdgeAction =
  | { kind: 'point'; point: Pt }
  | { kind: 'length' | 'angle' | 'fillet' | 'chamfer'; value: number }
  | { kind: 'add' | 'remove' | 'horizontal' | 'vertical' }

export function vertices(f: Feature): Pt[] {
  const [c, s] = heading(f.rotation)
  return (f.points || []).map(([u, v]) => [f.x + u * f.w * c - v * f.d * s, f.y + u * f.w * s + v * f.d * c])
}

// Keep 3-place box dimensions and the original sketch rotation without
// repeatedly rounding or displacing the vertices the user didn't touch.
export function fitVertices(f: Feature, pts: Pt[]): Feature {
  if (pts.length > 2048) throw Error('A single loop can contain up to 2,048 points.')
  if (pts.length < 3) throw Error('A closed loop needs at least three points.')
  if (!pts.every((p) => p.every(Number.isFinite))) throw Error('Enter finite coordinates.')
  const [c, s] = heading(f.rotation)
  const unrotate = ([x, y]: Pt): Pt => [x * c + y * s, -x * s + y * c]
  const local = pts.map(unrotate)
  const range = (i: number) => {
    const coords = local.map((p) => p[i])
    const a = Math.min(...coords),
      b = Math.max(...coords)
    if (b - a < 0.0999999) throw Error('The profile must be at least 0.1 mm wide and deep.')
    return (a + b) / 2
  }
  const u = range(0),
    v = range(1)
  const x = round(u * c - v * s),
    y = round(u * s + v * c)
  const center = unrotate([x, y])
  const span = (i: number) =>
    Math.ceil(2000 * Math.max(...local.map((p) => Math.abs(p[i] - center[i]))) - 1e-6) / 1000
  const w = span(0),
    d = span(1)
  if (w > 10000 || d > 10000) throw Error('Keep the profile within 10,000 mm per side.')
  const points: Pt[] = local.map((p) => [(p[0] - center[0]) / w, (p[1] - center[1]) / d])
  if (!validLoop(points) || pts.some((p, i) => distance(p, pts.at(i - 1)!) < 1e-5))
    throw Error('Keep the outline closed without crossed or zero-length edges.')
  return constrain({ ...f, w, d, x, y, points })
}

export function editVertex(f: Feature, i: number, action: EdgeAction) {
  if (f.shape !== 'polygon' || !f.points?.[i]) throw Error('Select a polygon point first.')
  const pts = vertices(f),
    n = pts.length,
    j = (i + 1) % n
  const a = pts.at(i - 1)!,
    b = pts[i],
    c = pts[j]
  const angle = angleOf(sub(c, b)),
    length = distance(b, c)
  if (action.kind === 'horizontal' || action.kind === 'vertical')
    return { feature: setRule(f, { type: action.kind, i }), selected: i }
  if (f.rules?.length) {
    if (action.kind === 'point') return { feature: dragPoint(f, i, action.point), selected: i }
    if (action.kind === 'length')
      return { feature: setRule(f, { type: 'length', i, value: action.value }, false), selected: i }
    if (action.kind === 'angle') {
      const feature = dragPoint(f, j, polar(b, length, action.value)),
        v = vertices(feature)
      const achieved = angleOf(sub(v[j], v[i]))
      if (Math.abs(Math.sin(((achieved - action.value) * Math.PI) / 360)) > 1e-5)
        throw Error('This angle conflicts with the active constraints.')
      return { feature, selected: i }
    }
  }
  let selected = i
  switch (action.kind) {
    case 'point':
      pts[i] = action.point
      break
    case 'length':
      pts[j] = polar(b, action.value, angle)
      break
    case 'angle':
      pts[j] = polar(b, length, action.value)
      break
    case 'remove':
      pts.splice(i, 1)
      selected = i % pts.length
      break
    case 'add':
      pts.splice(i + 1, 0, between(b, c))
      selected = i + 1
      break
    case 'chamfer':
    case 'fillet': {
      const corner = action.kind === 'fillet' ? roundCorner : cutCorner
      const arc = corner(line(a, b), line(b, c), action.value)?.[1]
      if (!arc) throw Error('Choose a smaller size or a different corner.')
      const count =
        arc.kind === 'arc'
          ? Math.max(
              2,
              Math.ceil((Math.abs(arc.sweep) * Math.PI) / 360 / Math.acos(1 - Math.min(1, 0.02 / arc.r))),
            )
          : 1
      const path = Array.from({ length: count + 1 }, (_, k) => pointAt(arc, k / count))
      if (distance(path[0], a) < 1e-6) path.shift()
      if (distance(path.at(-1)!, c) < 1e-6) path.pop()
      pts.splice(i, 1, ...path)
      selected = i % pts.length
      break
    }
  }
  const result = remapRules(f, i, pts.length - n, action.kind === 'add')
  return { feature: fitVertices(result, pts), selected }
}

// The solver works in sketch axes, before positioning and rotating the body.
// Point n starts edge n. Store only the rules, never a second copy of geometry.
function constraint(r: ProfileRule, id: string): K.Constraint {
  const { type, i, j } = r
  if (type === 'fixed') return { type, point: 'p' + i, id }
  if (type === 'length') return { type, line: 'e' + i, value: r.value!, id }
  if (type === 'horizontal' || type === 'vertical') return { type, line: 'e' + i, id }
  return { type, a: 'e' + i, b: 'e' + j, id }
}
export function sketchOf(f: Feature): K.Sketch {
  const s = K.emptySketch()
  const pts = f.points!
  pts.forEach(([u, v], i) => {
    s.points['p' + i] = [u * f.w, v * f.d]
    s.curves['e' + i] = { kind: 'line', a: 'p' + i, b: 'p' + ((i + 1) % pts.length) }
  })
  s.constraints = (f.rules || []).map((r, n) => constraint(r, 'c' + n))
  return s
}
function sketched(f: Feature, s: K.Sketch, rules = f.rules) {
  const [c, sn] = heading(f.rotation)
  const pts: Pt[] = f.points!.map((_, i) => {
    const [u, v] = s.points['p' + i]
    return [f.x + u * c - v * sn, f.y + u * sn + v * c]
  })
  return fitVertices({ ...f, rules }, pts)
}
export function matchRule(a: ProfileRule, b: ProfileRule) {
  return a.type === b.type && ((a.i === b.i && a.j === b.j) || (a.i === b.j && a.j === b.i))
}
export function setRule(f: Feature, rule: ProfileRule, remember = true) {
  const rules = f.rules || [],
    existing = rules.findIndex((r) => matchRule(r, rule))
  const s = sketchOf(f)
  if (existing >= 0 && rule.type !== 'length') return f
  if (existing < 0 && remember && rules.length >= 512) throw Error('This profile already has 512 constraints.')
  const result =
    existing >= 0
      ? K.edit(s, 'c' + existing, rule.value!)
      : K.add(s, constraint(rule, 'c' + rules.length), { hold: ['p' + rule.i] })
  if (!result.ok) throw Error(result.message || 'These constraints conflict.')
  if (result.sketch.constraints.at(-1)?.reference && existing < 0 && remember)
    throw Error('This length is already fixed by other constraints.')
  const next = rules.slice()
  if (existing >= 0) next[existing] = rule
  else if (remember) next.push(rule)
  return sketched(f, result.sketch, next)
}

function dragPoint(f: Feature, i: number, to: Pt) {
  if (f.rules?.some((r) => r.type === 'fixed' && r.i === i))
    throw Error('Unpin this point in Constraints to move it.')
  const [c, s] = heading(f.rotation),
    x = to[0] - f.x,
    y = to[1] - f.y
  const target: Pt = [x * c + y * s, y * c - x * s]
  const id = 'p' + i
  let next = K.drag(sketchOf(f), id, target)
  // When a lock blocks motion on just one axis, the least-squares solve
  // can leave a small residual on the other. Try snapping that axis exactly.
  for (const axis of [0, 1]) {
    const hit = next.points[id],
      delta = Math.abs(hit[axis] - target[axis])
    if (delta < 1e-7 || delta > 0.1 || delta > Math.abs(hit[1 - axis] - target[1 - axis])) continue
    const step: Pt = [...hit]
    step[axis] = target[axis]
    const trial = K.drag(next, id, step)
    if (distance(step, trial.points[id]) < 1e-7 && distance(trial.points[id], target) < distance(hit, target))
      next = trial
  }
  return sketched(f, next)
}

function remapRules(f: Feature, i: number, added: number, insert: boolean) {
  if (!f.rules?.length) return f
  const n = f.points!.length,
    prev = (i + n - 1) % n
  const shift = (k: number) => (k > i ? k + added : k)
  const edge = (k: number) => {
    if (k === i || (!insert && k === prev))
      throw Error('Remove constraints from this edge before splitting or replacing it.')
    return shift(k)
  }
  const rules = f.rules.map((r) => {
    if (r.type === 'fixed') {
      if (!insert && r.i === i) throw Error('Unpin this point before replacing it.')
      return { ...r, i: shift(r.i) }
    }
    return { ...r, i: edge(r.i), j: r.j === undefined ? undefined : edge(r.j) }
  })
  return { ...f, rules }
}
