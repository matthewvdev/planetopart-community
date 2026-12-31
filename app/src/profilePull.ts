import { type Drawing, type Feature, clamp, round } from './model.ts'
import { type WireSketch } from './pathTypes.ts'
import { type Pt } from './sketchTools.ts'
import { regionAt } from './regions.ts'
import { pathRegions } from './paths.ts'
import { extrudeRegions, type RegionDraft, type RegionOperation } from './regionTool.ts'
import { spansBody } from './attachments.ts'

export type ProfilePull = {
  anchor: Feature
  index: number
  item: WireSketch
  hasOpenings: boolean
  distance: number
  preview?: ReturnType<typeof extrudeRegions>
  problem?: string
}

// The profile is a transient selection. Until a pull is accepted the original
// sketch stays visible in the project and the undo stack is untouched.
export function selectProfile(doc: Drawing, item: WireSketch, at?: Pt): RegionDraft | undefined {
  const draft = pathRegions(doc, item)
  const area = at ? regionAt(draft.areas, at) : draft.areas.length === 1 ? draft.areas[0] : undefined
  if (!area) return
  const index = draft.areas.indexOf(area)
  draft.picked.add(index)
  const word = draft.texts?.[index]
  if (word)
    draft.texts!.forEach((t, i) => {
      if (t === word) draft.picked.add(i)
    })
  const hasOpenings = draft.areas.some((a, i) => draft.picked.has(i) && a.holes.length > 0)
  const changes = extrudeRegions(doc, draft)
  const seed = changes.features.find((f) => f.id === changes.selected)!
  // The wall of a ring, unlike its centroid, is a safe place for the arrow.
  const [x, y] = area.inside
  const anchor = { ...seed, x, y, h: 0, z: draft.level }
  draft.pull = { anchor, index, item, hasOpenings, distance: 0 }
  return draft
}

export function previewProfile(doc: Drawing, draft: RegionDraft, mm: number, drag: boolean) {
  const pull = draft.pull
  if (!pull) return
  pull.preview = undefined
  pull.problem = undefined
  pull.distance = 0
  if (!Number.isFinite(mm) || Math.abs(mm) < 0.1) return
  const canJoin = !!draft.support
  const op: RegionOperation = !canJoin || draft.op === 'new' ? 'new' : mm < 0 ? 'cut' : 'join'
  const height = round(clamp(Math.abs(mm), 0.1, 10000))
  if (mm < 0 && op === 'new') {
    pull.problem = canJoin ? 'Choose Subtract to cut into the face.' : 'Pull outward to create a new body.'
    return
  }
  try {
    const changes = extrudeRegions(doc, { ...draft, height, op })
    const f = changes.features.find((f) => f.id === changes.selected)!
    if (drag && op === 'cut' && spansBody(doc, f)) f.through = true
    pull.distance = op === 'cut' ? -height : height
    pull.preview = changes
  } catch (err) {
    pull.problem = err instanceof Error ? err.message : 'The profile could not be pulled.'
  }
}
