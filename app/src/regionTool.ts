import { type Face, reference, sameSurface, pullFrom } from './faces.ts'
import { supportAt } from './attachments.ts'
import { targetFor } from './timeline.ts'
import { innerWire, localSplines, localWire, picksFor, splinesOf, textName } from './pathLinks.ts'
import { joinProfile } from './profileOutlines.ts'
import { type Feature, type Drawing, type Plane, base, constrain, round, uid, validLoop } from './model.ts'
import {
  type Region,
  findRegions,
  regionAt,
  regionCurves,
  regionPoints,
  regionShapes,
  unite,
} from './regions.ts'
import { featureCurves, type Pt, type Shape } from './sketchTools.ts'
import { inChain } from './smooth.ts'

export type RegionOperation = 'new' | 'join' | 'cut'
export interface RegionDraft {
  pull?: import('./profilePull.ts').ProfilePull
  sketchId?: string
  plane: Plane
  level: number
  source: Feature[]
  areas: Region[]
  /** The text each area is ink of. A text is picked as one, and becomes one feature. */
  texts?: (string | undefined)[]
  paths: Pt[][][]
  picked: Set<number>
  /** All of them become one item, as far as they fit into one: a logo is raised, moved and undone as a whole. */
  one?: boolean
  face?: Face
  support?: Feature
  op: RegionOperation
  height: number
}

export function visibleSketches(doc: Drawing) {
  // Exclude dormant roots with children and suppressed Boolean operands. Their
  // visibility also controls the rest of the model when the height changes.
  const dependent = new Set(doc.features.filter((f) => f.body !== f.id).map((f) => f.body))
  for (const c of doc.combines || []) {
    dependent.add(c.a)
    dependent.add(c.b)
  }
  const hidden = new Set(doc.features.filter((f) => f.hidden).map((f) => f.id))
  return doc.features.filter(
    (f) =>
      !f.h &&
      !f.hidden &&
      !f.pattern &&
      !f.mesh &&
      !f.revolve &&
      !f.through &&
      !hidden.has(f.body) &&
      !dependent.has(f.id),
  )
}

export function regionDraft(doc: Drawing, preferred?: string): RegionDraft {
  const all = visibleSketches(doc)
  const anchor = all.find((f) => f.id === (preferred || doc.selected)) ?? all.at(-1)
  if (!anchor) throw Error('Draw a profile first. Use Stay in 2D to overlap sketches.')
  const plane = anchor.plane || 'xy'
  const source = all.filter((f) => (f.plane || 'xy') === plane && f.z === anchor.z)
  const name = (id: string | undefined, f: Feature, i: number) =>
    inChain(id) ? id!.slice(f.id.length + 1) : i
  const curves = source.flatMap((f) =>
    featureCurves(f).map((c, i) => ({ ...c, id: f.id + ':' + name(c.id, f, i) })),
  )
  if (curves.length > 2400) throw Error('Hide some profiles to simplify this sketch.')
  const areas = findRegions(curves)
  if (!areas.length) throw Error('No closed areas found on this plane.')
  if (areas.length > 2000) throw Error('Too many crossing outlines. Hide some sketches first.')
  const paths = areas.map((r) => {
    const p = regionPoints(r, 0.025)
    return [p.outer, ...p.holes]
  })
  const { support, face } = source.every((f) => f.support === anchor.support && sameSurface(f.on, anchor.on))
    ? supportAt(doc, { ...anchor, level: anchor.z })
    : {}
  return {
    plane,
    level: anchor.z,
    source,
    areas,
    paths,
    picked: new Set(),
    support,
    face,
    op: support ? 'join' : 'new',
    height: 10,
  }
}

function asFeature(shape: Shape, draft: RegionDraft, name: string): Feature {
  const id = uid()
  if (
    shape.w < 0.1 ||
    shape.d < 0.1 ||
    shape.w > 10000 ||
    shape.d > 10000 ||
    (shape.points && !validLoop(shape.points))
  )
    throw Error('This region is too thin or complex. Adjust its sketch first.')
  const parent = draft.op === 'new' ? undefined : draft.support
  return constrain({
    ...base,
    ...shape,
    id,
    name,
    body: parent?.body || id,
    op: draft.op,
    support: parent?.id,
    plane: draft.plane,
    on: parent && draft.face ? reference(draft.face) : undefined,
    z:
      parent && draft.face
        ? pullFrom(draft.face, draft.op === 'cut' ? -draft.height : draft.height).z
        : draft.level - (draft.op === 'cut' ? draft.height : 0),
    h: draft.height,
    size: 0,
    rim: 'top',
  })
}

const covers = (region: Region, a: Region) => region === a || !!regionAt([region], a.inside)
export function extrudeRegions(doc: Drawing, draft: RegionDraft) {
  const { picked, areas, source, op } = draft
  if (!picked.size) throw Error('Tap one or more enclosed areas first.')
  if (!source.every((f) => doc.features.includes(f))) throw Error('The sketch changed. Reopen Regions.')
  if (op !== 'new' && !draft.support) throw Error('Choose New body for sketches without a supporting face.')
  const selected = areas.filter((_, i) => picked.has(i))
  const merged = selected.length === 1 ? selected : unite(selected)
  if (!merged.length) throw Error('Could not join these regions. Try one at a time.')
  const added: Feature[] = [],
    item = doc.paths?.find((p) => p.id === draft.sketchId),
    splines = splinesOf(item)
  let n = doc.features.filter((f) => f.name.startsWith('Region ')).length
  const start = (shape: Shape, name: string, regions: Region[]) => {
    const root = asFeature(shape, draft, name)
    if (op !== 'new' && draft.support) Object.assign(root, targetFor(doc, draft.support))
    if (draft.sketchId)
      root.pathLink = {
        path: draft.sketchId,
        picks: picksFor(regions, selected, item?.sketch),
        holes: [],
      }
    added.push(root)
    return root
  }
  const whole =
    draft.one && (merged.length > 1 || merged[0].holes.length) ? joinProfile(merged, splines) : undefined
  if (whole) start(whole, 'Region ' + ++n, merged)
  // The letters of a text are one feature. So is an area with holes that is added to a part or cut from it.
  const texts = new Map<string, Region[]>()
  for (const region of whole ? [] : merged) {
    const own = new Set(
        areas.flatMap((a, i) => (picked.has(i) && covers(region, a) ? [draft.texts?.[i]] : [])),
      ),
      [text] = own
    if (own.size === 1 && text) {
      texts.set(text, [...(texts.get(text) ?? []), region])
      continue
    }
    if (op !== 'new' && region.holes.length) {
      const profile = joinProfile([region], splines)
      if (!profile) throw Error('This profile is too complex. Try a smaller selection.')
      start(profile, 'Region ' + ++n, [region])
      continue
    }
    const shapes = regionShapes(region)
    if (!shapes) throw Error('This profile is too complex. Try a smaller selection.')
    const root = start(shapes.outer, 'Region ' + ++n, [region])
    root.curveLoop = localWire(shapes.outer, region.outer)
    root.splines = localSplines(shapes.outer, region.outer, splines)
    for (const [i, hole] of shapes.holes.entries()) {
      const inner = asFeature(hole, draft, 'Opening ' + (i + 1))
      root.pathLink?.holes.push(inner.id)
      added.push({
        ...inner,
        body: root.id,
        op: 'cut',
        through: true,
        curveLoop: localWire(hole, innerWire(region.holes[i])),
        splines: localSplines(hole, region.holes[i], splines),
      })
    }
  }
  for (const [text, regions] of texts) {
    const profile = joinProfile(regions, splines),
      c = item?.sketch?.curves[text]
    if (!profile) throw Error('This text has too many corners for one item. Split it into shorter texts.')
    start(profile, c?.kind === 'text' ? textName(c.words.text) : 'Text', regions)
  }
  if (doc.features.length + added.length > 500) throw Error('This would exceed the 500 item project limit.')
  // Use the faces before merging so that sketches along removed seams are
  // included. Keep unrelated profiles visible for the next operation.
  const used = new Set(selected.flatMap(regionCurves).map((c) => c.id?.split(':')[0]))
  const features = doc.features.map((f) =>
    source.includes(f) && used.has(f.id) ? { ...f, hidden: true } : f,
  )
  const paths = draft.sketchId
    ? doc.paths?.map((p) => (p.id === draft.sketchId ? { ...p, hidden: true } : p))
    : undefined
  return { features: [...features, ...added], selected: added[0].id, ...(paths ? { paths } : {}) }
}
