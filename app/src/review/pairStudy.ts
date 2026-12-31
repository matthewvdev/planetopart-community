import { variablePatch } from '../agent/variableRevision.ts'
import { interference, type Clash } from '../interference.ts'
import { exportGroup, solidChoices } from '../print.ts'
import type { Drawing } from '../model.ts'
import type { Study } from './study.ts'

export type PairSettings = { a: string; b: string; gap: number }
export type PairRow = { fit?: Clash; error?: string }
export type PairStudy = { pair: PairSettings; names: [string, string]; rows: PairRow[] }

// Run on the CAD worker. Never carry an alternative's geometry or formula into
// the next rebuild. Interference checks the final bodies, including the
// selected results' operands, cuts, features and post-combine edits.
export async function measureOptions(
  doc: Drawing,
  study: Study,
  pair: PairSettings,
  progress?: (index: number) => void,
): Promise<PairStudy> {
  const { a, b, gap } = pair
  const choices = solidChoices(doc)
  const first = choices.find((f) => f.id === a),
    second = choices.find((f) => f.id === b)
  if (!first || !second || a === b) throw Error('Select two different visible bodies.')
  if (!Number.isFinite(gap) || gap < 0 || gap > 10000) throw Error('Enter a minimum gap from 0 to 10,000 mm.')
  if (!study.rows[0]?.result || study.rows.length > 7) throw Error('Rebuild the options first.')
  const rows: PairRow[] = []
  // Keep the report small. A volume measurement is useful even if there is
  // too much detail to draw its highlight in the comparison window.
  let room = 180000 * 9
  for (const [i, row] of study.rows.entries()) {
    if (!row.result) {
      rows.push({ error: row.error || 'Could not rebuild this option.' })
      continue
    }
    progress?.(i)
    try {
      const drawing = i ? { ...doc, ...variablePatch(doc, [{ name: study.name, formula: row.formula }]) } : doc
      const group = exportGroup(drawing, [a, b])
      const report = await interference(group.features, group.combines, gap)
      const hit = report.results[0]
      if (
        report.bodies.length !== 2 ||
        report.total !== 1 ||
        report.results.length !== 1 ||
        !hit ||
        !((hit.a === a && hit.b === b) || (hit.a === b && hit.b === a)) ||
        hit.kind === 'unknown'
      )
        throw Error('The closest distance could not be resolved. Inspect this pair separately.')
      const { overlap, ...rest } = hit
      if (overlap?.length && overlap.length <= room) {
        room -= overlap.length
        rows.push({ fit: hit })
      } else rows.push({ fit: rest })
    } catch (e) {
      rows.push({ error: e instanceof Error ? e.message : 'Could not measure these two solids.' })
    }
  }
  const label = (part: typeof first) =>
    choices.some((f) => f.id !== part.id && f.name === part.name)
      ? part.name + ' · ' + (choices.indexOf(part) + 1)
      : part.name
  return { pair, names: [label(first), label(second)], rows }
}
