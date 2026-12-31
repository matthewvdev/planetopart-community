import type { Clash, ClashKind, Report } from './interference.ts'

export const fitLabels: Record<ClashKind, string> = {
  overlap: 'Overlap',
  trace: 'Trace overlap',
  contact: 'Contact',
  gap: 'Tight gap',
  clear: 'Clear',
  unknown: 'Not resolved',
}
export const unitOf = (c: Clash) => (c.volume !== undefined ? 'mm³' : 'mm')
export function fitValue(c: Clash) {
  const n = c.volume ?? c.gap
  if (n === undefined) return 'Inspect manually'
  const label =
    n > 0 && n < 1e-7
      ? n.toExponential(3)
      : n.toLocaleString('en-US', { maximumFractionDigits: n < 0.001 ? 9 : 6 })
  return label + ' ' + unitOf(c)
}
export function tableOf(r: Report) {
  return new Map(r.bodies.map((b) => [b.id, b.name]))
}
export function quoted(s: string) {
  // Free-form names are text, including names beginning with a formula prefix.
  if (/^[\s\uFEFF]*[+=@-]/.test(s)) s = "'" + s
  return '"' + s.replace(/"/g, '""') + '"'
}
export function fitCSV(r: Report, design = '', scope = 'Visible bodies') {
  const names = tableOf(r)
  const columns = [
    'Body A',
    'Body B',
    'Result',
    'Common volume (mm^3)',
    'Gap (mm)',
    'Requested clearance (mm)',
    'Body A ID',
    'Body B ID',
    'Row type',
    'Design',
    'Scope',
    'Bodies',
    'Pairs checked',
    'Exact comparisons',
    'Overlaps',
    'Trace overlaps',
    'Contacts',
    'Tight gaps',
    'Clear pairs',
    'Unresolved',
  ]
  const lines = [columns.join(',')]
  for (const c of r.results) {
    const row: (string | number)[] = [
      quoted(names.get(c.a) || c.a),
      quoted(names.get(c.b) || c.b),
      fitLabels[c.kind],
      c.volume ?? '',
      c.gap ?? '',
      r.clearance,
      quoted(c.a),
      quoted(c.b),
      'Pair',
    ]
    row.length = columns.length
    lines.push(row.join(','))
  }
  // Include a roster even for a clean report. Pairs that are farther apart
  // than the requested clearance can be ruled out by their bounds alone.
  for (const { id, name } of r.bodies) {
    const row = [quoted(name), '', '', '', '', '', quoted(id), '', 'Body']
    row.length = columns.length
    lines.push(row.join(','))
  }
  const count = (kind: ClashKind) => r.results.filter((c) => c.kind === kind).length
  const clear = r.total - r.results.length + count('clear')
  lines.push(
    [
      '',
      '',
      count('unknown') ? 'Incomplete' : 'Complete',
      '',
      '',
      r.clearance,
      '',
      '',
      'Summary',
      quoted(design),
      quoted(scope),
      r.bodies.length,
      r.total,
      r.tested,
      count('overlap'),
      count('trace'),
      count('contact'),
      count('gap'),
      clear,
      count('unknown'),
    ].join(','),
  )
  return new Blob(['\ufeff' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' })
}
