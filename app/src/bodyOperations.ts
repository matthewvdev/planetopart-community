import { attachedChanges } from './attachments.ts'
import { expand, modify, type Drawing, type Combine, type Feature } from './model.ts'
import { buildSolids } from './kernel.ts'

export function operands(doc: Drawing, index = doc.combines?.length || 0) {
  const used = new Set(
    doc.combines
      ?.slice(0, index)
      .filter((c) => !c.hidden)
      .map((c) => c.b),
  )
  return doc.features.filter((f) => f.op === 'new' && !used.has(f.id) && !f.hidden)
}

export function beforeOperation(doc: Drawing, id: string) {
  const ops = doc.combines || []
  const i = ops.findIndex((c) => c.id === id)
  return i < 0 ? ops : ops.slice(0, i)
}

export function raiseSketches(fs: Feature[], { a, b }: Combine) {
  const left = fs.find((f) => f.id === a),
    right = fs.find((f) => f.id === b)
  if (!left || !right) return fs
  const h = Math.max(left.h, right.h) || 10
  if (!left.h) fs = modify(fs, a, { h })
  if (!right.h) fs = modify(fs, b, { h })
  return fs
}

// Suppression can free an operand for use by a different operation. Never
// allow reactivation to silently steal it from a later construction step.
export function checkOrder(ops: Combine[]) {
  const used = new Set<string>()
  for (const [i, c] of ops.entries()) {
    if (c.hidden) continue
    if (c.a === c.b || used.has(c.a) || used.has(c.b))
      throw Error('Operation ' + (i + 1) + ' would reuse a consumed body. Change or suppress it first.')
    used.add(c.b)
  }
}

// Preview, empty-result checks and the applied edit must agree on the face
// orientation and body id of features created after this command.
export function operationFeatures(doc: Drawing, candidate: Combine, combines: Combine[]) {
  const features = raiseSketches(doc.features, candidate)
  // Preview passes only the prefix. Keep the suffix for reference tracking,
  // since removing a command would move its children earlier in the tree.
  const tail = doc.combines?.slice(combines.length)
  const all = tail?.length ? [...combines, ...tail] : combines
  return attachedChanges(doc, { features, combines: all }).features || features
}

export function planOperation(doc: Drawing, candidate: Combine) {
  const ops = doc.combines || []
  const index = beforeOperation(doc, candidate.id).length
  const old = ops[index],
    choices = operands(doc, index)
  const a = choices.find((f) => f.id === candidate.a),
    b = choices.find((f) => f.id === candidate.b)
  if (!a || !b || a === b) throw Error('Choose two different visible bodies.')
  if (index >= 500) throw Error('This design already has 500 operations.')
  const samePair = old && ((old.a === a.id && old.b === b.id) || (old.a === b.id && old.b === a.id))
  const syncHeight = (!a.h && !b.h) || !!(samePair && old.syncHeight)
  const c = { ...candidate, hidden: false, syncHeight }
  const combines = ops.slice()
  combines[index] = c
  // Later steps took the result of this operation as input. After swapping
  // operands they must follow its new output ID, not the consumed tool.
  if (old && old.a !== c.a) {
    for (let j = index + 1; j < combines.length; j++) {
      const step = combines[j]
      const left = step.a === old.a ? c.a : step.a
      const right = step.b === old.a ? c.a : step.b
      if (left === right) throw Error('The chosen target is already needed by a later operation.')
      if (left !== step.a || right !== step.b) combines[j] = { ...step, a: left, b: right }
    }
  }
  checkOrder(combines)
  return { features: operationFeatures(doc, c, combines), combines, selected: a.id, index }
}

export function checkedOperation(doc: Drawing, candidate: Combine) {
  const { index, ...plan } = planOperation(doc, candidate)
  const fs = expand(plan.features)
  const opResult = buildSolids(fs, plan.combines.slice(0, index + 1))
  if (!opResult.some((m) => m.id === candidate.a))
    throw Error('Empty result. Try moving the shapes or swapping their order.')
  if (index + 1 < plan.combines.length) {
    const outputs = buildSolids(fs, plan.combines)
    let output = candidate.a
    for (const step of plan.combines.slice(index + 1)) {
      if (!step.hidden && step.b === output && fs.some((f) => f.id === step.a && f.h && !f.hidden))
        output = step.a
    }
    if (!outputs.some((m) => m.id === output))
      throw Error('A later operation would remove the whole result. Check its operands.')
  }
  return plan
}
