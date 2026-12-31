import { buildSolids } from './kernel.ts'
import { expand, type Drawing } from './model.ts'

// A section and in-progress tool previews change the viewport. Use the saved
// feature history for measurements and respect both hidden and isolated parts.
export function visibleGeometry(doc: Drawing, excluded: ReadonlySet<string>) {
  return buildSolids(expand(doc.features), doc.combines).filter((m) => !excluded.has(m.id))
}
