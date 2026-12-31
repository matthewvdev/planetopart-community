import { modify, readDrawing, uid, type Drawing, type Feature } from './model.ts'
import { regenerate } from './regenerate.ts'
import { evaluate, reconcile } from './variables.ts'
import type { AssemblyStage } from './guidedAssemblies.ts'

// Keep variable links and boolean operations only when all referenced features
// are present. A checkpoint must be independently editable and exportable.
function portion(model: Drawing, count: number): Drawing {
  const features = model.features.slice(0, count)
  const ids = new Set(features.map((part) => part.id))
  const parameters = model.parameters && {
    variables: model.parameters.variables,
    links: model.parameters.links.filter((link) => ids.has(link.target.split(':')[1])),
  }
  return {
    ...model,
    features,
    selected: '',
    parameters,
    combines: model.combines?.filter(({ a, b }) => ids.has(a) && ids.has(b)),
  }
}

function setVariable(doc: Drawing, name: string, formula: string) {
  const table = doc.parameters
  if (!table?.variables.some((v) => v.name === name)) throw Error('Missing variable: ' + name)
  const variables = table.variables.map((v) => (v.name === name ? { ...v, formula } : v))
  return regenerate(doc, { variables, links: table.links })
}

// The editable sample IDs also identify dimension links and cut owners. Allow
// custom names and finishes in the palette while checking all modeling data.
function featureShape({ name, color, through, ...shape }: Feature) {
  // Turning Through all back off leaves an explicit false on a finite cut.
  return JSON.stringify({ ...shape, through: !!through })
}

function matches(doc: Drawing, target: Drawing) {
  if (doc.features.length < target.features.length || (doc.combines?.length && !target.combines?.length))
    return false
  for (const [i, feature] of target.features.entries()) {
    if (featureShape(doc.features[i]) !== featureShape(feature)) return false
  }
  const bindings = new Map(doc.parameters?.links.map((l) => [l.target, l.formula]))
  return !target.parameters?.links.some((link) => bindings.get(link.target) !== link.formula)
}

// Only called for a bundled example, never for an arbitrary user file.
export function assemblyModel(source: string, stages: readonly AssemblyStage[]) {
  const model = readDrawing(JSON.parse(source))
  const ends = stages.map(({ through }) => model.features.findIndex((f) => f.id === through) + 1)
  if (
    ends.at(-1) !== model.features.length ||
    ends.some((end, i) => !end || (stages[i].variable ? end !== ends[i - 1] : end <= (ends[i - 1] || 0)))
  ) {
    throw Error('Check the step boundaries for ' + model.name)
  }
  const index = (task: string) => {
    const n = stages.findIndex((s) => s.id === task)
    if (n < 0) throw Error('Unknown step: ' + task)
    return n
  }
  // The baseline of a sizing exercise is generated through the same parameter
  // editor as the learner's solution. Never put the cached copy in the library.
  const expected = new Map<number, Drawing>()
  function target(i: number) {
    const cached = expected.get(i)
    if (cached) return cached
    const doc = portion(model, ends[i] || 0)
    const prepare = stages[i + 1]?.variable
    if (prepare) Object.assign(doc, setVariable(doc, prepare.name, prepare.initial))
    expected.set(i, doc)
    return doc
  }
  // Each stage starts with editable stock surrounding the feature being taught.
  // Use normal feature constraints in reverse to set up unfinished cuts and
  // attached geometry, including the bores carried by the second bank.
  function stock(i: number): Drawing {
    const { edits, variable } = stages[i]
    if (variable) return target(i - 1)
    if (!edits?.length) throw Error('Missing exercise for ' + stages[i].id)
    const doc = target(i)
    let features = doc.features
    for (const { part, field, initial, goal } of [...edits].reverse()) {
      const f = doc.features.find((f) => f.id === part)
      if (!f || (field === 'angle' ? f.revolve?.angle : f[field]) !== goal || initial === goal)
        throw Error('Check the exercise for ' + part)
      const change = field === 'angle' ? { revolve: { ...f.revolve!, angle: initial } } : { [field]: initial }
      features = modify(features, part, change)
    }
    return { ...doc, features }
  }
  function checkpoint(task: string) {
    return { ...structuredClone(stock(index(task))), id: uid(), modified: Date.now() }
  }
  function done(task: string, doc: Drawing) {
    const i = index(task)
    if (doc.features.length < ends[i]) return false
    const variable = stages[i].variable
    if (variable) {
      if (!doc.parameters || !model.parameters) return false
      const key = variable.name.toLowerCase()
      if (evaluate(doc.parameters).values.get(key) !== evaluate(model.parameters).values.get(key)) return false
    }
    // Returning to the previous instruction after resizing is valid too.
    return matches(doc, target(i)) || (!!stages[i + 1]?.variable && matches(doc, target(i + 1)))
  }
  // Only advancing from the preceding step can introduce new stock.
  // Never replace a learner's current edits or insert completed practice parts.
  function prepare(task: string, doc: Drawing): Partial<Drawing> | undefined {
    const i = index(task)
    const prior = target(i - 1)
    if (
      stages[i].variable ||
      doc.features.length !== prior.features.length ||
      !matches(doc, prior) ||
      doc.parameters?.links.length !== prior.parameters?.links.length
    )
      return
    const next = stock(i)
    const params = structuredClone(next.parameters)
    if (params && doc.parameters) {
      const starting = stages[i + 1]?.variable?.name
      const saved = doc.parameters.variables
      if (saved.length !== params.variables.length || saved.some((v, j) => v.name !== params.variables[j].name))
        return
      params.variables = params.variables.map((v, j) => (v.name === starting ? v : saved[j]))
    }
    const delta = {
      features: [...doc.features, ...structuredClone(next.features.slice(doc.features.length))],
      parameters: params,
      combines: structuredClone(next.combines),
      selected: '',
    }
    const result = { ...doc, ...delta }
    reconcile(result, true)
    if (done(task, result)) throw Error('Check the starting dimensions for ' + task)
    return delta
  }
  return { checkpoint, done, prepare }
}
