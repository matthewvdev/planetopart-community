import { printSolids } from './step.ts'
import { export3MF, exportSTL } from './printFile.ts'
import type { ExportTask } from './solidExchange.ts'
export async function printJob({ features, combines, quality }: ExportTask, notice: (message: string) => void) {
  if (!quality) throw Error('Choose a print quality.')
  let previous = ''
  const meshes = await printSolids(features, combines, quality.tolerance, (n, total) => {
    const msg =
      n >= total - 1
        ? 'Meshing curves · ' + quality.tolerance + ' mm'
        : 'Building solids · ' + Math.floor((n * 100) / total) + '%'
    if (previous !== msg) {
      notice(msg)
      previous = msg
    }
  })
  const n = meshes.reduce((n, m) => n + m.positions.length / 9, 0)
  notice('Checking ' + n.toLocaleString() + ' triangles…')
  return quality.format === '3mf' ? export3MF({ name: quality.name, features }, meshes) : exportSTL(meshes)
}
