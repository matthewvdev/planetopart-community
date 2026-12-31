import { operationName, type FaceOperation } from './faceOperation.ts'
import { base, uid, round, type Feature, type Drawing, type EdgeFinish, type Finish } from './model.ts'
import { boundingBox } from './measurements.ts'
import { buildSolids } from './kernel.ts'
import type { edgeModel } from './step.ts'
export type EdgeRequest = { mode: Finish; replaceRim?: boolean; edit?: boolean; seed?: EdgeFinish }
export type EdgeModel = Awaited<ReturnType<typeof edgeModel>>
export type EdgeOverlay = { edges: EdgeModel['edges']; keys: string[]; toggle: (key: string) => void }

export function solidHistory(doc: Drawing, f: Feature, replaceRim = false) {
  const groups = new Map(
    doc.features.filter((x) => x.op === 'new' && !x.hidden && x.h > 0).map((x) => [x.id, new Set([x.id])]),
  )
  const steps = []
  for (const c of doc.combines || []) {
    const a = groups.get(c.a),
      b = groups.get(c.b)
    if (!a || !b || c.hidden) continue
    for (const id of b) a.add(id)
    groups.delete(c.b)
    steps.push(c)
  }
  const sources = [...groups.values()].find((g) => g.has(f.body))
  if (!sources) throw Error('Select a visible solid.')
  const features = doc.features
    .filter((a) => sources.has(a.body))
    .map((a) => (replaceRim && a.id === f.id ? { ...a, size: 0 } : a))
  return { features, sources, steps: steps.filter((c) => sources.has(c.a) && sources.has(c.b)) }
}

export async function beginEdges(doc: Drawing, f: Feature, request: EdgeRequest) {
  const { edgeModel, exportSTEP, sourceBlob } = await import('./step.ts')
  const existing = request.edit && f.edgeFinish ? f : undefined
  const { features, sources, steps } = solidHistory(doc, f, !!request.replaceRim)
  if (!existing && doc.features.length >= 500) throw Error('This project already has 500 items.')
  const file = existing ? sourceBlob(existing) : await exportSTEP(features, steps)
  if (file.size > 16 * 1024 * 1024) throw Error('Choose a simpler part under 16 MB.')
  const data =
    existing?.sourceSTEP ||
    'data:application/step;base64,' + encodeBytes(new Uint8Array(await file.arrayBuffer()))
  const model = await edgeModel(file)
  try {
    const preview = place(model.positions, f.color, model.bounds)
    const selected = existing?.edgeFinish ?? request.seed
    const spec: EdgeFinish = selected || {
      keys: [],
      kind: request.mode,
      size: request.replaceRim ? f.size || 1 : 1,
    }
    if (spec.keys.some((k) => !model.edges.some((e) => e.key === k)))
      throw Error('Some edges could not be identified. Pick them again on the original part.')
    return { sources, data, model, existing, preview, spec }
  } catch (e) {
    model.dispose()
    throw e
  }
}
export function encodeBytes(bytes: Uint8Array) {
  const chunks = []
  for (let i = 0; i < bytes.length; i += 24576)
    chunks.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))))
  return chunks.join('')
}
export function place(positions: Float32Array, color: string, bounds?: number[]) {
  const { size, center } = boundingBox(bounds ?? positions)
  if (size.some((d) => d < 0.09999 || d > 10000))
    throw Error('Keep the overall size between 0.1 and 10,000 mm.')
  const id = uid()
  return {
    ...base,
    id,
    body: id,
    color,
    w: round(size[0]),
    d: round(size[1]),
    h: round(size[2]),
    x: center[0],
    y: center[1],
    z: center[2] - round(size[2]) / 2,
    radius: 0,
    size: 0,
    mesh: { positions: Array.from(positions), center, size },
  }
}
export type EdgeDraft = Awaited<ReturnType<typeof beginEdges>>
export function edgeResult(draft: EdgeDraft, spec: EdgeFinish) {
  const f = place(draft.model.finish(spec), draft.preview.color)
  if (!buildSolids([f]).length) throw Error('These edges leave an empty solid.')
  return f
}
export function commitEdges(
  doc: Drawing,
  draft: Pick<EdgeDraft, 'data' | 'sources'> & { existing?: Feature },
  spec: EdgeFinish | FaceOperation,
  preview: Feature,
) {
  const { existing, sources, data } = draft
  const properties =
    'keys' in spec
      ? {
          edgeFinish: spec,
          faceOperation: undefined,
          name:
            (spec.kind === 'fillet' ? 'Fillet' : 'Chamfer') +
            ' · ' +
            spec.keys.length +
            (spec.keys.length === 1 ? ' edge' : ' edges'),
        }
      : { edgeFinish: undefined, faceOperation: spec, name: operationName(spec) }
  const item = { ...preview, sourceSTEP: data, ...properties }
  if (!existing) {
    const fs = doc.features.map((f) => (sources.has(f.id) ? { ...f, hidden: true } : f))
    return { features: [...fs, item], selected: item.id }
  }
  return replaceGeometry(doc, existing, preview, item.name, properties.edgeFinish, properties.faceOperation)
}

/** Replacing an edit, including restoring its unmodified input, should
 * preserve the ID, rigid placement, custom name and downstream references. */
export function replaceGeometry(
  doc: Drawing,
  existing: Feature,
  preview: Feature,
  name: string,
  edgeFinish?: EdgeFinish,
  faceOperation?: FaceOperation,
) {
  // The saved STEP uses the original coordinate system. Preserve any rigid
  // placement edits even if the new edge size changes the bounding box.
  const c = Math.cos((existing.rotation * Math.PI) / 180),
    s = Math.sin((existing.rotation * Math.PI) / 180)
  const [dx, dy, dz] = preview.mesh!.center.map((v, i) => v - existing.mesh!.center[i])
  const updated = {
    ...existing,
    mesh: preview.mesh,
    w: preview.w,
    d: preview.d,
    h: preview.h,
    edgeFinish,
    faceOperation,
    x: existing.x + dx * c - dy * s,
    y: existing.y + dx * s + dy * c,
    z: existing.z + dz + (existing.h - preview.h) / 2,
    name: /^((Fillet|Chamfer) · \d+ edges?|Pull face|Push face|Shell)$/.test(existing.name)
      ? name
      : existing.name,
  }
  return { features: doc.features.map((f) => (f === existing ? updated : f)), selected: existing.id }
}
