import type { Combine, Drawing, Feature } from './model.ts'

// An attached hole drawn after Union belongs to the result of that step.
// Keeping the step id, rather than an array position, preserves edits when
// the two operands are swapped or an earlier step is removed.
export function resultOf(doc: Pick<Drawing, 'features' | 'combines'>, owner: Feature) {
  let body = owner.body,
    after: string | undefined
  let reversed = false
  const live = new Set(doc.features.filter((f) => f.op === 'new' && !f.hidden && f.h > 0).map((f) => f.id))
  for (const c of doc.combines || []) {
    if (c.hidden || !live.has(c.a) || !live.has(c.b)) continue
    live.delete(c.b)
    if (c.b === body) {
      if (c.op === 'cut') reversed = !reversed
      body = c.a
    }
    if (c.a === body) after = c.id
  }
  return { body, after, reversed }
}

export function targetFor(doc: Pick<Drawing, 'features' | 'combines'>, owner: Feature) {
  const { body, after } = resultOf(doc, owner)
  return after ? { body, after } : { body }
}

// Both display tessellation and STEP consume the same ordered operations.
// A suppressed or unavailable step also suppresses its dependent features.
export function operations(features: Feature[], combines: Combine[]) {
  const before: Feature[] = []
  const byStep = new Map<string, Feature[]>()
  for (const f of features) {
    if (f.hidden || f.h <= 0 || f.op === 'new') continue
    if (!f.after) before.push(f)
    else {
      let list = byStep.get(f.after)
      if (!list) byStep.set(f.after, (list = []))
      list.push(f)
    }
  }
  return { before, steps: combines.map((step) => ({ step, children: byStep.get(step.id) || [] })) }
}

export function reassign(features: Feature[], prior: Combine[], next: Combine[]) {
  const byId = new Map(next.map((c) => [c.id, c]))
  let changed = false
  const out = features.map((f) => {
    if (!f.after) return f
    const step = byId.get(f.after)
    if (step?.a === f.body) return f
    changed = true
    if (step) return { ...f, body: step.a }
    // Deleting a step keeps its attached features with the old target, at
    // the last preceding operation on that target. Undo restores the link.
    const index = prior.findIndex((c) => c.id === f.after)
    const previous = prior
      .slice(0, Math.max(0, index))
      .reverse()
      .find((c) => !c.hidden && c.a === f.body && byId.has(c.id))
    const owner = features.find((a) => a.id === f.support)
    const keep = owner?.body === f.body
    return { ...f, after: previous?.id, ...(!keep ? { support: undefined, on: undefined } : {}) }
  })
  if (!changed) return features
  // A replacement target can have been drawn after this step's children.
  // Move the roots first when needed, preserving operation order and the
  // relative order of all support/child pairs for reload and propagation.
  const seen = new Set<string>()
  for (const f of out) {
    if (f.op === 'new') seen.add(f.id)
    else if (!seen.has(f.body))
      return [...out.filter((x) => x.op === 'new'), ...out.filter((x) => x.op !== 'new')]
  }
  return out
}
