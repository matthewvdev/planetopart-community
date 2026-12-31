import { expand, uid, type Combine, type Drawing, type SolidMesh } from './model.ts'
import { checkedOperation } from './bodyOperations.ts'
import { buildSolids } from './kernel.ts'

type Plan = ReturnType<typeof checkedOperation>
export type BodyBatch = {
  ids: string[]
  pool: SolidMesh[]
  mode?: Combine['op']
  preview?: Plan
  error?: string
  volume?: number
}

/** Process visible *results*, preserving every operand's own history. The
 * ordered steps commit as one undo action. A failed step changes nothing. */
export function combineBatch(doc: Drawing, ids: string[], op: Combine['op']) {
  if (ids.length < 2 || new Set(ids).size !== ids.length) throw Error('Pick at least two different bodies.')
  if ((doc.combines?.length ?? 0) + ids.length - 1 > 500)
    throw Error('The project can hold up to 500 operations.')
  const original = buildSolids(expand(doc.features), doc.combines)
  const target = ids[0]
  if (ids.some((id) => !original.some((m) => m.id === id))) throw Error('Choose separate visible results.')
  let volume = original.find((m) => m.id === target)!.volume
  let plan: Plan = { features: doc.features, combines: doc.combines ?? [], selected: target }
  for (const id of ids.slice(1)) {
    const candidate: Combine = { id: uid(), a: target, b: id, op, hidden: false }
    const change = checkedOperation({ ...doc, ...plan }, candidate)
    const result = buildSolids(expand(change.features), change.combines).find((m) => m.id === target)
    if (!result) throw Error('This would remove the entire part.')
    if (op === 'cut' && result.volume >= volume - Math.max(1e-8, volume * 1e-12)) {
      const name = doc.features.find((f) => f.id === id)?.name || 'The cutter'
      throw Error(name + ' does not cut the remaining solid. Move it or change the target.')
    }
    volume = result.volume
    plan = change
  }
  return { preview: plan, volume }
}
export function selectIds(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter((a) => a !== id) : [...ids, id]
}
export function firstTarget(ids: string[], id: string) {
  return [id, ...ids.filter((a) => a !== id)]
}
