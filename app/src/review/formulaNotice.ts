import { dimension } from '../dimension.ts'
import type { Variable } from '../variables.ts'

// Use the editor's expression parser so units, pi and function names are
// never confused with parameters. Report only direct references.
function inputs(formula: string) {
  const keys = new Set<string>()
  dimension(formula, 'mm', (key) => {
    keys.add(key)
    return 1
  })
  return keys
}
export function formulaNotice(variables: Variable[], name: string, prior: string, formula: string) {
  if (prior.trim() === formula.trim()) return ''
  const before = inputs(prior)
  if (!before.size) return ''
  const after = inputs(formula)
  const lost = variables
    .map((v) => v.name)
    .filter((n) => before.has(n.toLowerCase()) && !after.has(n.toLowerCase()))
  if (!lost.length) return ''
  const labels = lost.length <= 2 ? lost.join(' or ') : lost.slice(0, -1).join(', ') + ', or ' + lost.at(-1)
  return after.size
    ? name + ' would no longer use ' + labels + ' directly.'
    : name + ' would become fixed. It would no longer follow ' + labels + '.'
}
