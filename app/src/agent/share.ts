import { dimension } from '../dimension.ts'
import { startLoft } from '../loft.ts'
import { boundingBox } from '../measurements.ts'
import { round, type Drawing, type Feature, type SolidMesh } from '../model.ts'
import { dimensionKey, evaluate } from '../variables.ts'
import { compileRecipe, type InputFeature, type Recipe } from './recipe.ts'

// Sharing is an explicit local export. This module has no network or storage
// access. It works from a positive selection, never from a serialized Drawing.
export function measurements(meshes: SolidMesh[], names: Map<string, string>) {
  return {
    units: 'mm',
    purpose: 'Reference dimensions for a new mating part. Bounds are in world coordinates.',
    bodies: meshes
      .filter((m) => names.has(m.id))
      .map((m) => {
        const box = boundingBox(m.positions)
        return {
          name: names.get(m.id),
          min: box.min.map(round),
          max: box.max.map(round),
          size: box.size.map(round),
          volumeMm3: round(m.volume),
        }
      }),
  }
}

const issue = (f: Feature): never => {
  throw Error(
    'Use measurements for “' +
      f.name +
      '”. Its current feature history cannot be fully represented in an agent recipe.',
  )
}
export function recipeFromBodies(doc: Drawing, selection: string[]) {
  const ids = new Set(selection)
  const parts = doc.features.filter((f) => ids.has(f.body) && !f.hidden && f.h)
  const roots = parts.filter((f) => f.op === 'new')
  if (!roots.length || roots.length !== ids.size) throw Error('Choose at least one visible body.')
  if (doc.combines?.some((c) => !c.hidden && (ids.has(c.a) || ids.has(c.b))))
    throw Error('Combined solids can share measurements. Keep the original Combine history in your project.')
  const map = new Map<string, string>()
  const used = new Set<string>()
  for (const f of parts) {
    let name = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/.test(f.id) ? f.id : 'part' + (map.size + 1)
    if (['constructor', 'prototype', 'toString', 'valueOf'].includes(name)) name = 'part' + (map.size + 1)
    for (let suffix = 1; used.has(name); suffix++) name = 'part' + (map.size + 1) + '_' + suffix
    used.add(name)
    map.set(f.id, name)
  }
  const links = new Map(doc.parameters?.links.map((l) => [l.target, l.formula]))
  const variables = doc.parameters?.variables || []
  const values = evaluate({ variables, links: [] }).values
  const required = new Set<string>()
  const referenced = (expr: string) =>
    dimension(expr, 'mm', (key) => {
      if (!required.has(key)) {
        required.add(key)
        const v = variables.find((a) => a.name.toLowerCase() === key)
        if (v) referenced(v.formula)
      }
      return values.get(key) ?? NaN
    })
  const features = parts.map((f): InputFeature => {
    if (
      f.sweep ||
      f.after ||
      f.splines ||
      f.edgeFinish ||
      f.faceOperation ||
      f.sourceSTEP ||
      f.draft ||
      f.pathLink ||
      f.curveLoop ||
      f.outlines ||
      f.rules?.length ||
      f.equalSides ||
      f.symmetric ||
      f.on ||
      (f.mesh && !f.loft) ||
      f.drill?.side === -1 ||
      f.plane?.startsWith('@')
    )
      return issue(f)
    const scalar = (field: string, n: number) => {
      const key = dimensionKey(f.id, field),
        expr = links.get(key)
      if (!expr) return n
      links.delete(key)
      referenced(expr)
      return expr
    }
    const root = f.op === 'new'
    const drill = !!f.drill || !!f.pattern
    const profile = f.shape === 'polygon'
    const data: InputFeature = {
      id: map.get(f.id)!,
      name: f.name,
      shape: f.loft ? 'loft' : drill ? 'hole' : profile ? 'profile' : f.shape === 'circle' ? 'cylinder' : 'box',
    }
    if (root) {
      data.color = f.color
      data.op = f.op
    } else {
      data.body = map.get(f.body)
      data.op = f.op
    }
    if (f.plane && f.plane !== 'xy') data.plane = f.plane as 'xz' | 'yz'
    let x = f.x,
      y = f.y,
      z = f.z
    if (f.loft) {
      ;[x, y, z] = startLoft(f).origin
      data.sections = f.loft.sections.map((p) => {
        if (p.shape === 'polygon') return issue(f)
        return {
          x: p.x,
          y: p.y,
          z: p.z,
          rotation: p.rotation,
          ...(p.shape === 'circle' ? { diameter: p.w } : { width: p.w, depth: p.d, corner: p.radius }),
        }
      })
      data.ruled = f.loft.ruled
    } else {
      if (profile) {
        if (!f.points || f.size) return issue(f)
        data.points = f.points.map(([x, y]) => [round(x * f.w), round(y * f.d)])
        data.width = scalar('w', f.w)
        data.depth = scalar('d', f.d)
      } else if (f.shape === 'circle') data.diameter = scalar('w', f.w)
      else {
        data.width = scalar('w', f.w)
        data.depth = scalar('d', f.d)
        if (f.radius || links.has(dimensionKey(f.id, 'radius'))) data.corner = scalar('radius', f.radius)
      }
      if (f.revolve) data.revolve = { ...f.revolve }
      else if (f.through) data.through = true
      else data.height = scalar('h', f.h)
      if (f.size) data.edge = { kind: f.finish, rim: f.rim, size: scalar('size', f.size) }
      if (f.shell) {
        data.wall = scalar('wall', f.shell.wall)
        data.open = f.shell.open
      }
      if (drill) {
        if (f.shape !== 'circle' || f.op !== 'cut') return issue(f)
        const d = f.drill
        if (d && d.style !== 'plain') {
          data.recess =
            d.style === 'sink'
              ? { kind: 'countersink', diameter: scalar('head', d.head), angle: d.angle }
              : { kind: 'counterbore', diameter: scalar('head', d.head), depth: scalar('recess', d.depth) }
        }
        if (f.pattern?.count !== undefined)
          data.boltCircle = {
            count: scalar('holeCount', f.pattern.count),
            pitchDiameter: scalar('pitchDiameter', f.pattern.diameter),
          }
        else if (f.pattern) data.grid = { dx: scalar('dx', f.pattern.dx), dy: scalar('dy', f.pattern.dy) }
      }
    }
    data.x = scalar('x', x)
    data.y = scalar('y', y)
    if (f.rotation) data.rotation = f.rotation
    const support = f.support && map.get(f.support)
    if (support) data.onTopOf = support
    else if (!drill && !f.through) data.z = scalar('z', z)
    if ([...links.keys()].some((k) => k.startsWith('part:' + f.id + ':'))) return issue(f)
    return data
  })
  const recipe: Recipe = {
    name:
      roots.length === 1
        ? roots[0].name
        : roots.length === doc.features.filter((f) => f.op === 'new').length
          ? doc.name
          : 'Selected bodies',
    units: 'mm',
    features,
  }
  if (required.size)
    recipe.variables = variables
      .filter((v) => required.has(v.name.toLowerCase()))
      .map(({ name, formula }) => ({ name, formula }))
  // Reject a conversion that would silently relocate a part, change its
  // dimensions or lose a pocket. Measurements remain available in that case.
  const check = compileRecipe(recipe)
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.00051
  for (const [i, f] of parts.entries()) {
    const q = check.doc.features[i]
    if (f.loft) {
      const origin = startLoft(f).origin
      if (!near(q.x, origin[0]) || !near(q.y, origin[1]) || !near(q.z, origin[2])) return issue(f)
      continue
    }
    if (
      q.op !== f.op ||
      q.shape !== f.shape ||
      q.body !== map.get(f.body) ||
      !near(q.w, f.w) ||
      !near(q.d, f.d) ||
      !near(q.x, f.x) ||
      !near(q.y, f.y) ||
      !near(q.radius, f.radius) ||
      !near(q.rotation, f.rotation) ||
      !near(q.size, f.size) ||
      !!q.through !== !!f.through ||
      (!f.through && (!near(q.z, f.z) || !near(q.h, f.h))) ||
      (f.drill && f.drill.style !== 'plain' && !near(f.z + f.h, q.z + q.h))
    )
      return issue(f)
    if (
      f.points?.some(
        ([x, y], k) =>
          !q.points?.[k] || !near(x * f.w, q.points[k][0] * q.w) || !near(y * f.d, q.points[k][1] * q.d),
      )
    )
      return issue(f)
  }
  return recipe
}
