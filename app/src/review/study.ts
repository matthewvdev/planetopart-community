import type { PairStudy } from './pairStudy.ts'
import { type Drawing, round, uid } from '../model.ts'
import { fitLabels, quoted } from '../fitReport.ts'
import { snapshot, changesFrom, type Snapshot } from './snapshot.ts'
import { variablePatch, localGeometry } from '../agent/variableRevision.ts'

export type Trial = {
  formula: string
  result?: {
    value: number
    values: number[]
    volume: number
    size: number[]
    count: number
    changes: number
  }
  error?: string
}
export type Study = {
  name: string
  variables: string[]
  rows: Trial[]
}

export function suggestions(doc: Drawing, name: string, value: number) {
  const count = doc.parameters?.links.some(
    (l) => l.target.endsWith(':holeCount') && l.formula.trim().toLowerCase() === name.toLowerCase(),
  )
  if (count)
    return (
      [Math.max(2, value - 2), value + 2, value + 4].filter((n) => n !== value && n <= 100).join('\n') ||
      '4\n6\n8'
    )
  const step = Math.max(0.001, Math.abs(value) * 0.2 || 1)
  return [value - step, value + step, value + 2 * step].map(round).join('\n')
}

export function trialValues(raw: string) {
  const formulas = raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  if (!formulas.length || formulas.length > 6)
    throw Error('Enter one to six alternatives, each on its own line.')
  if (formulas.some((f) => f.length > 100)) throw Error('Keep each expression to 100 characters or fewer.')
  return formulas
}

function sample(current: Snapshot, prior: Snapshot, index: number): Trial['result'] {
  return {
    value: current.variables[index].value,
    values: current.variables.map((v) => v.value),
    volume: current.volume,
    size: current.size,
    count: current.parts.length,
    changes: current === prior ? 0 : changesFrom(prior, current).bodies.length,
  }
}

// Regenerate each option from the original. Only send measurements back to
// the main thread. A selected alternative gets its own full 3D preview.
export function studyValues(doc: Drawing, name: string, raw: string): Study {
  const formulas = trialValues(raw)
  const { meshes } = localGeometry(doc)
  const prior = snapshot(doc, meshes)
  const variables = prior.variables.map((v) => v.name)
  const index = variables.indexOf(name)
  if (index < 0) throw Error('Select an existing variable to compare.')
  const rows: Trial[] = [{ formula: prior.variables[index].formula, result: sample(prior, prior, index) }]
  for (const formula of formulas) {
    try {
      const next = { ...doc, ...variablePatch(doc, [{ name, formula }]) }
      const after = snapshot(next, localGeometry(next).meshes)
      const visible = new Set(after.parts.map((p) => p.id))
      const missing = prior.parts.find((p) => !visible.has(p.id))
      if (missing) throw Error('This value would remove ' + missing.name + '.')
      rows.push({ formula, result: sample(after, prior, index) })
    } catch (error) {
      rows.push({ formula, error: error instanceof Error ? error.message : 'Could not rebuild this option.' })
    }
  }
  return { name, variables, rows }
}

export function studyMetrics(study: Study) {
  const first = study.rows[0].result!
  const dependent = study.variables.flatMap((name, i) =>
    name !== study.name && study.rows.some((r) => r.result && r.result.values[i] !== first.values[i])
      ? [{ label: name, read: (r: NonNullable<Trial['result']>) => r.values[i] }]
      : [],
  )
  return [
    ...dependent,
    { label: 'Volume (mm³)', read: (r: NonNullable<Trial['result']>) => r.volume },
    ...['X', 'Y', 'Z'].map((axis, i) => ({
      label: axis + ' size (mm)',
      read: (r: NonNullable<Trial['result']>) => r.size[i],
    })),
  ]
}

export function studyCSV(study: Study, check?: PairStudy) {
  // Only inputs and measurements are included here, never expressions or
  // geometry. Discard ill-formed options instead of exporting user text.
  const metrics = studyMetrics(study)
  const header = ['Option', study.name, ...metrics.map((m) => m.label), 'Visible bodies', 'Changed bodies'].map(
    quoted,
  )
  if (check)
    header.push(
      ...[
        'First body',
        'Second body',
        'Minimum gap (mm)',
        'Fit result',
        'Closest gap (mm)',
        'Overlap volume (mm^3)',
      ].map(quoted),
    )
  function pairData(i: number) {
    if (!check) return []
    const test = check.rows[i]?.fit
    return [
      quoted(check.names[0]),
      quoted(check.names[1]),
      check.pair.gap,
      quoted(fitLabels[test?.kind ?? 'unknown']),
      test?.gap ?? '',
      test?.volume ?? '',
    ]
  }
  const data = study.rows.flatMap(({ result }, i) =>
    result
      ? [
          [
            i ? 'Option ' + i : 'Original',
            result.value,
            ...metrics.map((m) => m.read(result)),
            result.count,
            result.changes,
            ...pairData(i),
          ].join(','),
        ]
      : [],
  )
  return '\ufeff' + [header.join(','), ...data].join('\r\n') + '\r\n'
}
export function trialCopy(doc: Drawing, name: string, trial: Trial) {
  if (!trial.result) throw Error('Rebuild a valid option before saving it.')
  const suffix = ' · ' + name + ' ' + trial.result.value
  return {
    ...doc,
    ...variablePatch(doc, [{ name, formula: trial.formula }]),
    id: uid(),
    name: doc.name.slice(0, 64 - suffix.length) + suffix,
    modified: Date.now(),
  }
}
