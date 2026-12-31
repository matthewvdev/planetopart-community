import type { EdgeFinish } from './model.ts'
export type EdgeOption = { mode: 'variable' | 'distances' | 'angle'; value: number; flip?: boolean }
export function edgeOptionsValid(spec: EdgeFinish) {
  const d = spec.detail
  if (d === undefined) return true
  return (
    !!d &&
    typeof d === 'object' &&
    (d.flip === undefined || typeof d.flip === 'boolean') &&
    Number.isFinite(d.value) &&
    d.value > 0 &&
    d.value <= 10000 &&
    (spec.kind === 'fillet'
      ? d.mode === 'variable' && spec.keys.every((k) => typeof k === 'string' && k.startsWith('LINE:'))
      : d.mode === 'distances' || (d.mode === 'angle' && d.value >= 1 && d.value <= 89))
  )
}
export function detailText(spec: EdgeFinish) {
  const d = spec.detail
  if (!d) return (spec.kind === 'fillet' ? 'Fillet' : 'Chamfer') + ' · ' + spec.size + ' mm'
  if (d.mode === 'variable') return 'Fillet · R' + spec.size + ' → R' + d.value + ' mm'
  if (d.mode === 'angle') return 'Chamfer · ' + spec.size + ' mm × ' + d.value + '°'
  return 'Chamfer · ' + spec.size + ' × ' + d.value + ' mm'
}
