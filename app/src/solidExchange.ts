import type { Feature, Combine } from './model.ts'
export type PrintQuality = { format: 'stl' | '3mf'; tolerance: number; name: string }
export type ExportTask = {
  type: 'export-step' | 'print'
  features: Feature[]
  combines: Combine[]
  quality?: PrintQuality
}
// An analytic operation needs only the source, feature history and placement.
// Do not copy a project full of display triangles across the worker boundary.
// A STEP assembly can have hundreds of members sharing one large data URI.
export function withoutDisplay(f: Feature): Feature {
  if (!f.mesh) return f
  return { ...f, mesh: { ...f.mesh, positions: [], normals: undefined } }
}
type Packed = Omit<Feature, 'sourceSTEP'> & { sourceSTEP?: number }
export type Packet = { items: Packed[]; sources: string[] }
export function packSolids(features: Feature[]): Packet {
  const owners = new Map<string, number>()
  const items = features.map((feature) => {
    const { sourceSTEP, ...rest } = withoutDisplay(feature)
    if (!sourceSTEP) return rest
    if (!owners.has(sourceSTEP)) owners.set(sourceSTEP, owners.size)
    return { ...rest, sourceSTEP: owners.get(sourceSTEP) }
  })
  return { items, sources: [...owners.keys()] }
}
export function unpackSolids(packet: Packet): Feature[] {
  return packet.items.map((f) => ({
    ...f,
    sourceSTEP: f.sourceSTEP === undefined ? undefined : packet.sources[f.sourceSTEP],
  }))
}
