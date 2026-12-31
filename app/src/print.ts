import type { Drawing } from './model.ts'
import { solidHistory } from './edgeFinish.ts'
export { export3MF } from './printFile.ts'
export function solidChoices(doc: Drawing) {
  const available = new Set(doc.features.filter((f) => f.op === 'new' && f.h && !f.hidden).map((f) => f.id))
  for (const c of doc.combines || []) if (!c.hidden && available.has(c.a)) available.delete(c.b)
  return doc.features.filter((f) => available.has(f.id))
}
export function exportGroup(doc: Drawing, ids: string[]) {
  const roots = solidChoices(doc).filter((f) => ids.includes(f.id))
  if (!roots.length || roots.length !== ids.length) throw Error('Choose visible results to export.')
  const sources = new Set<string>()
  const steps = new Set<string>()
  for (const f of roots) {
    const info = solidHistory(doc, f)
    for (const key of info.sources) sources.add(key)
    for (const step of info.steps) steps.add(step.id)
  }
  return {
    features: doc.features.filter((f) => sources.has(f.body)),
    combines: doc.combines?.filter((c) => steps.has(c.id)),
    name: doc.name + ' - ' + roots.length + ' bodies',
  }
}
export function solidExport(doc: Drawing, id: string) {
  if (!id) return { features: doc.features, combines: doc.combines, name: doc.name }
  const root = solidChoices(doc).find((f) => f.id === id)
  if (!root) throw Error('Select a visible body to export.')
  const { features, steps } = solidHistory(doc, root)
  return { features, combines: steps, name: doc.name + ' - ' + root.name }
}
