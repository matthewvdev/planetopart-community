import { isGuide } from './pathTypes.ts'
import type { Drawing, Feature } from './model.ts'
import type { Plane } from './planes.ts'
import { expand } from './model.ts'
import { exportDXF } from './dxf.ts'

function profiles(doc: Drawing) {
  const hidden = new Set(doc.features.filter((f) => f.op === 'new' && (f.hidden || f.mesh)).map((f) => f.id))
  const visible = doc.features.filter((f) => !f.hidden && !f.mesh && !hidden.has(f.body))
  const paths = doc.paths?.filter((s) => !s.hidden && s.curves.some((c) => !isGuide(s, c))) || []
  return { visible, paths }
}
export function profilePlanes(doc: Drawing): Plane[] {
  const { visible, paths } = profiles(doc)
  return [...new Set([...visible.map((f) => f.plane || ('xy' as const)), ...paths.map((s) => s.plane)])]
}
export function drawingDXF(doc: Drawing, plane: Plane | '') {
  const { visible, paths } = profiles(doc)
  const matches = (f: Pick<Feature, 'plane'>) => !plane || (f.plane || 'xy') === plane
  return exportDXF(expand(visible.filter(matches)), paths.filter(matches))
}
