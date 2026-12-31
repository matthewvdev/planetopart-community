import { canTaper } from './extrusion.ts'
import type { Drawing } from './model.ts'
import { dimension, expressionNames } from './dimension.ts'
export type Variable = { name: string; formula: string }
export type Binding = { target: string; formula: string }
export type Parameters = { variables: Variable[]; links: Binding[] }
export type Target = {
  key: string
  name: string
  field: string
  id: string
  value: number
  path: boolean
  angle?: boolean
}

const reserved = new Set([
  ...expressionNames,
  'mm',
  'cm',
  'm',
  'ft',
  'in',
  'pi',
  'deg',
  'rad',
  'constructor',
  'prototype',
])
const decimal = (n: number) => Math.round(n * 1000) / 1000
export const dimensionKey = (id: string, k: string) => 'part:' + id + ':' + k

// Numeric parameters use millimeters internally. A name may depend only on
// other names, never a model property. This keeps regeneration one-way.
export function evaluate(table: Parameters) {
  if (
    !Array.isArray(table?.variables) ||
    table.variables.length > 100 ||
    !Array.isArray(table.links) ||
    table.links.length > 1000
  )
    throw Error('Use up to 100 variables and 1,000 links per design.')
  const vars = new Map<string, string>(),
    values = new Map<string, number>()
  const pending = new Set<string>()
  const valid = (s: unknown) => typeof s === 'string' && s.length <= 100 && !!s.trim()
  for (const v of table.variables) {
    if (typeof v?.name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_]{0,23}$/.test(v.name))
      throw Error('Use a name starting with a letter, up to 24 letters, digits or underscores.')
    const key = v.name.toLowerCase()
    if (reserved.has(key)) throw Error(v.name + ' is reserved. Choose another name.')
    if (vars.has(key)) throw Error('Duplicate name “' + v.name + '”.')
    if (!valid(v.formula)) throw Error('Enter an expression for ' + v.name + '.')
    vars.set(key, v.formula)
  }
  function number(expr: string, at: string) {
    const n = dimension(expr, 'mm', resolve)
    if (!Number.isFinite(n) || Math.abs(n) > 1e7) throw Error('Check the expression for ' + at + '.')
    return n
  }
  function resolve(key: string): number {
    const n = values.get(key)
    if (n !== undefined) return n
    if (!vars.has(key)) throw Error('Unknown name “' + key + '”.')
    if (pending.has(key)) throw Error('Circular reference to “' + key + '”.')
    pending.add(key)
    const value = number(vars.get(key)!, key)
    pending.delete(key)
    values.set(key, value)
    return value
  }
  for (const k of vars.keys()) resolve(k)
  const links = new Map<string, number>()
  for (const b of table.links) {
    if (typeof b?.target !== 'string' || b.target.length > 200 || !valid(b.formula))
      throw Error('Choose a dimension and give it an expression.')
    if (links.has(b.target)) throw Error('A dimension can only have one expression.')
    links.set(b.target, decimal(number(b.formula, 'a linked dimension')))
  }
  return { links, values }
}

export function targets(doc: Drawing) {
  const out: Target[] = []
  const children = new Set(doc.features.flatMap((f) => f.pathLink?.holes || []))
  for (const [i, f] of doc.features.entries()) {
    if (f.mesh) continue
    const make = (field: string, label: string, value: number) =>
      out.push({
        key: dimensionKey(f.id, field),
        value,
        name: i + 1 + ' · ' + f.name + ' / ' + label,
        id: f.id,
        field,
        path: false,
      })
    if (!f.pathLink && !children.has(f.id) && !f.rules?.length && !f.curveLoop && !f.outlines) {
      make('w', f.shape === 'circle' ? 'Diameter' : 'Width', f.w)
      if (f.shape !== 'circle' && !f.equalSides) make('d', 'Depth', f.d)
      if (f.shape === 'rect' && !f.draft) make('radius', 'Corner radius', f.radius)
    }
    if (!f.through && !f.revolve) make('h', f.op === 'cut' ? 'Cut depth' : 'Height', f.h)
    // Positions in the workplane can drive assemblies as well as hole layouts.
    // A supported sketch already follows its face along the normal.
    if (
      f.drill ||
      (!f.on && !f.pathLink && !children.has(f.id) && !f.rules?.length && !f.curveLoop && !f.outlines)
    ) {
      make('x', 'Center horizontal', f.x)
      make('y', 'Center vertical', f.y)
      if (!f.support && !f.on && !f.symmetric && !f.through) make('z', 'Base offset', f.z)
    }
    if (canTaper(f))
      out.push({
        key: dimensionKey(f.id, 'draft'),
        value: f.draft || 0,
        name: i + 1 + ' · ' + f.name + ' / Draft angle',
        id: f.id,
        field: 'draft',
        path: false,
        angle: true,
      })
    if (f.size) make('size', f.finish === 'fillet' ? 'Fillet' : 'Chamfer', f.size)
    if (f.shell) make('wall', 'Wall', f.shell.wall)
    if (f.pattern?.count !== undefined) {
      make('pitchDiameter', 'Pitch diameter', f.pattern.diameter)
      make('holeCount', 'Hole count', f.pattern.count)
      out.push({
        key: dimensionKey(f.id, 'rotation'),
        name: i + 1 + ' · ' + f.name + ' / Start angle',
        id: f.id,
        field: 'rotation',
        value: f.rotation,
        path: false,
        angle: true,
      })
    } else if (f.pattern) {
      make('dx', 'Spacing X', f.pattern.dx)
      make('dy', 'Spacing Y', f.pattern.dy)
    }
    if (f.drill && f.drill.style !== 'plain') {
      make('head', 'Head diameter', f.drill.head)
      if (f.drill.style === 'bore') make('recess', 'Recess depth', f.drill.depth)
    }
  }
  for (const path of doc.paths || []) {
    let n = 0
    for (const c of path.sketch?.constraints || []) {
      if (c.reference || !('value' in c)) continue
      const what = c.type === 'distanceX' ? 'X distance' : c.type === 'distanceY' ? 'Y distance' : c.type
      out.push({
        key: 'path:' + path.id + ':' + c.id,
        name:
          path.name + ' / ' + what + ' ' + ++n + ' · ' + decimal(c.value) + (c.type === 'angle' ? '°' : ' mm'),
        id: path.id,
        field: c.id,
        value: c.value,
        path: true,
        angle: c.type === 'angle',
      })
    }
  }
  return out
}

export function bindings(table: Parameters, doc: Drawing) {
  const { links } = evaluate(table)
  const options = new Map(targets(doc).map((t) => [t.key, t]))
  return [...links].map(([key, value]) => ({ target: options.get(key), value, key }))
}

// Normal direct edits intentionally override only the dimension dragged or
// removed. No stored formula may silently override an unrelated new shape.
export function reconcile(doc: Drawing, strict = false): Parameters | undefined {
  const table = doc.parameters
  if (!table) return
  const stale = new Set<string>()
  for (const { target, value, key } of bindings(table, doc)) {
    if (!target || Math.abs(target.value - value) > 0.000501) {
      if (strict)
        throw Error(
          (target?.name || 'A linked dimension') +
            ' cannot take this value. Check the size limits and constraints.',
        )
      stale.add(key)
    }
  }
  return stale.size ? { ...table, links: table.links.filter((l) => !stale.has(l.target)) } : table
}

export function mergeParameters(
  target: Drawing,
  source: Drawing,
  ids: Map<string, string>,
  paths: Map<string, string>,
) {
  if (!source.parameters) return {}
  const local = target.parameters || { variables: [], links: [] }
  const variables = [...local.variables],
    links = [...local.links]
  const renamed = new Map<string, string>()
  const used = new Set(variables.map((v) => v.name.toLowerCase()))
  const names: string[] = []
  const shared = source.parameters === target.parameters
  if (!shared) {
    for (const v of source.parameters.variables) {
      let name = v.name
      for (let n = 2; used.has(name.toLowerCase()); n++) name = v.name.slice(0, 19) + '_' + n
      used.add(name.toLowerCase())
      renamed.set(v.name.toLowerCase(), name)
      names.push(name)
    }
  }
  const rename = (s: string) =>
    s.replace(/[a-z][a-z0-9_]*/gi, (word) => renamed.get(word.toLowerCase()) || word)
  if (!shared)
    source.parameters.variables.forEach((v, i) =>
      variables.push({ name: names[i], formula: rename(v.formula) }),
    )
  for (const l of source.parameters.links) {
    const [kind, id, field] = l.target.split(':')
    if (shared && kind === 'part' && (field === 'x' || field === 'y' || field === 'z')) {
      const part = source.features.find((f) => f.id === id)
      const prior = target.features.find((f) => f.id === id)
      if (part?.[field] !== prior?.[field]) continue
    }
    const copy = (kind === 'part' ? ids : paths).get(id)
    if (copy) links.push({ target: [kind, copy, field].join(':'), formula: rename(l.formula) })
  }
  const parameters = { variables, links }
  evaluate(parameters)
  return { parameters }
}

// Earlier saved expressions such as 1in + 1/2in multiplied the denominator
// by the unit. Preserve an existing part by making that division explicit,
// but only if every stored target matches the earlier interpretation.
export function savedParameters(doc: Drawing): Parameters | undefined {
  const table = doc.parameters
  if (!table) return
  try {
    return reconcile(doc, true)
  } catch (original) {
    try {
      const change = <T extends { formula: string }>(value: T): T => {
        const s = value.formula
        if (/^[+-]?\s*\d+(?:\s+\d+)?\s*\/\s*\d+\s*(?:mm|cm|m|in|ft|")$/i.test(s.trim())) return value
        return {
          ...value,
          formula: s.replace(/([/÷])\s*(\d+\s*(?:mm|cm|in|ft|deg|rad|°|"|m))(?=$|[\s+*/×÷)−-])/gi, '$1($2)'),
        }
      }
      const parameters = { variables: table.variables.map(change), links: table.links.map(change) }
      return reconcile({ ...doc, parameters }, true)
    } catch {
      throw original
    }
  }
}
