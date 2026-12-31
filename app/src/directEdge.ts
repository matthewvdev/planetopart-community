import { resumeTraces } from './resumeEdge.ts'
import type { Vec3 } from './planes.ts'
import { projectBlob } from './projectIO.ts'
import { edgeGroups, exactSeed, type EdgeSet } from './edgeGroups.ts'
import { commitEdges, place, replaceGeometry, solidHistory } from './edgeFinish.ts'
import { buildSolids } from './kernel.ts'
import { dragAmount, edgeLength, finishKind, matchEdge, type EdgeSeed, type EdgeTrace } from './edgePick.ts'
import { type Drawing, type Feature, type EdgeFinish, type Finish, round, uid } from './model.ts'
import type { EdgeEngine } from './edgeClient'
import type { ed } from './store'

type Editor = typeof ed
type Change = { features: Feature[]; selected: string }
type Computed = { change: Change; amount: number; keys: string[] }
type Grip = { amount: number; axis?: 'x' | 'y'; moved: boolean }
const unavailable = 'No matching solid edge. Zoom in or try Pick edges on this body.'

/** Transient direct manipulation. Only a validated result on release enters
 * the document. Old worker replies cannot change an edited or reopened part.
 */
export class DirectEdge {
  private controller = new AbortController()
  readonly doc: Drawing
  readonly root: Feature
  private sources: Set<string>
  readonly id = uid()
  private current: Drawing
  private engine?: EdgeEngine
  private last?: Computed
  private computing = false
  private generation = 0
  private releaseWhenReady = false
  private dismissWhenReady = false
  private timer?: number
  private grip?: Grip
  private saved = 0
  private savedKeys: string[] = []
  private picks: EdgeSeed[]
  private matched: EdgeTrace[] = []
  groups: EdgeSet[] = []
  private editor: Editor
  private savedChoice?: Finish
  private dead = false
  progress = ''
  problem = ''
  error = ''
  add = false
  amount = 0
  kind: Finish = 'fillet'
  display?: Feature[]
  private original?: Change
  private resumePoint?: Vec3
  readonly resuming: boolean
  constructor(editor: Editor, root: Feature, seed?: EdgeSeed, hit?: Vec3) {
    this.editor = editor
    this.doc = this.current = editor.doc
    this.root = root
    this.sources = solidHistory(this.doc, root).sources
    this.resuming = !seed
    this.picks = seed ? [seed] : []
    if (!seed) {
      const spec = root.edgeFinish
      if (!spec || spec.detail || !root.mesh || !root.sourceSTEP)
        throw Error('Choose a part with a simple edge finish.')
      this.kind = this.savedChoice = spec.kind
      this.saved = this.amount = spec.kind === 'fillet' ? spec.size : -spec.size
      this.savedKeys = [...spec.keys]
      this.resumePoint = hit
    }
    this.prepare()
  }
  get alignmentSeed() {
    return this.picks.length === 1 && !this.saved && !this.amount ? this.picks[0] : undefined
  }
  get anchor() {
    return this.resumePoint ?? this.picks.at(-1)?.point ?? ([0, 0, 0] as Vec3)
  }
  get visibleRoot() {
    return this.saved && !this.resuming ? this.id : this.root.id
  }
  get dragging() {
    return !!this.grip?.moved
  }
  get ready() {
    return !!this.engine
  }
  get pending() {
    return this.releaseWhenReady
  }
  get dirty() {
    return this.saved !== 0
  }
  get count() {
    return this.picks.length || this.savedKeys.length
  }
  get traces(): EdgeTrace[] {
    return this.picks.map((p, i) => this.matched[i] ?? { key: String(i), points: p.points })
  }
  get length() {
    return round(
      this.picks.reduce((sum, p, i) => sum + (this.matched[i] ? edgeLength(this.matched[i]) : p.length), 0),
    )
  }
  get sizes() {
    return this.picks.map((seed, i) => {
      const trace = this.matched[i]
      if (!trace) return seed.diameter
      const [type, , , a, b] = trace.key.split(':')
      return type === 'CIRCLE' && a && a === b ? edgeLength(trace) / Math.PI : undefined
    })
  }
  get diameter() {
    const sizes = this.sizes
    const size = sizes[0]
    return size && sizes.every((d) => d && Math.abs(d - size) < 0.0005) ? round(size) : undefined
  }
  get circleLabel() {
    const d = this.diameter
    return d ? (this.count > 1 ? this.count + ' × ' : '') + 'Ø' + d + ' mm' : ''
  }
  get name() {
    return this.kind === 'fillet' ? 'Round' : 'Chamfer'
  }
  get busy() {
    return (!this.ready && !this.error) || this.computing || this.pending
  }
  get preview() {
    return this.display !== undefined
  }
  get conflict() {
    return this.editor.doc !== this.current || this.editor.direct !== this || this.dead
  }
  private notify() {
    if (!this.conflict) this.editor.notify()
  }
  private async prepare() {
    try {
      const { prepareEdges } = await import('./edgeClient')
      if (this.conflict) return
      const engine = await prepareEdges(
        this.doc,
        this.root,
        this.controller.signal,
        this.resuming ? { existing: this.root, includePreview: true } : {},
        (stage) => {
          this.progress = stage
          this.notify()
        },
      )
      this.progress = ''
      if (this.conflict) {
        engine.dispose()
        return
      }
      this.engine = engine
      if (this.resuming) {
        if (!engine.positions) throw Error('The original solid is unavailable.')
        const { selected, picks, anchor } = resumeTraces(this.root, engine.edges, this.resumePoint)
        this.picks = picks
        this.matched = selected
        this.resumePoint = anchor
        const source = place(engine.positions, this.root.color, engine.bounds)
        this.original = replaceGeometry(this.doc, this.root, source, 'Solid')
      } else this.rematch()
      this.schedule()
    } catch (e) {
      if (this.conflict) return
      this.error = e instanceof Error ? e.message : 'Try a different edge.'
      this.resetMotion()
    }
    this.notify()
  }
  private rematch() {
    if (!this.engine) return
    const unique = new Set<string>(),
      traces: EdgeTrace[] = [],
      picks: EdgeSeed[] = []
    for (const seed of this.picks) {
      const match = matchEdge(seed, this.engine.edges)
      if (!match) {
        this.error = unavailable
        this.resetMotion()
        return
      }
      if (unique.has(match.key)) continue
      unique.add(match.key)
      traces.push(match)
      picks.push(seed)
    }
    this.matched = traces
    this.picks = picks
    this.groups = edgeGroups(this.engine.edges, traces.at(-1)!)
  }
  // Each suggestion is a complete replacement. Keep the grip on the last
  // edge touched so the user's next drag starts in the same place.
  chooseSet(group?: EdgeSet) {
    if (this.dirty || this.pending || !this.engine || this.error) return
    const primary = this.matched.at(-1)!
    if (group && !group.edges.includes(primary)) return
    const selected = group?.edges.filter((e) => e !== primary) ?? []
    this.resetMotion()
    this.picks = [...selected.map((e) => exactSeed(this.root.id, e)), this.picks.at(-1)!]
    this.last = undefined
    this.add = false
    this.rematch()
    this.notify()
  }
  matches(seed: EdgeSeed) {
    if (seed.id !== this.root.id) return -1
    if (this.matched.length) {
      const candidate = this.engine && matchEdge(seed, this.engine.edges)
      if (candidate) return this.matched.indexOf(candidate)
    }
    const traces = this.traces,
      e = matchEdge(seed, traces)
    return e ? traces.indexOf(e) : -1
  }
  toggle(seed: EdgeSeed) {
    if (seed.id !== this.root.id || this.saved)
      return this.editor.toast('Pick edges on one body before dragging.')
    const i = this.matches(seed)
    if (i < 0 && this.picks.length >= 128) return this.editor.toast('Select up to 128 edges.')
    if (i === 0 && this.picks.length === 1) return this.editor.select('')
    this.resetMotion()
    this.picks = i === -1 ? [...this.picks, seed] : this.picks.filter((_, k) => k !== i)
    this.last = undefined
    this.error = ''
    this.rematch()
    this.notify()
  }
  advanced() {
    if (!this.ready || this.pending || this.error || this.dragging || this.conflict || !this.matched.length)
      return
    const id = this.visibleRoot,
      edit = this.dirty
    const seed: EdgeFinish = {
      kind: this.kind,
      size: Math.abs(this.amount) || 1,
      keys: this.matched.map((e) => e.key),
    }
    this.editor.select(id)
    this.editor.pickEdges({ mode: seed.kind, edit, seed })
  }
  choose(kind: Finish) {
    if (this.error || (this.resuming && !this.original)) return
    this.kind = kind
    if (this.amount) this.setSize(Math.abs(this.amount))
    else this.notify()
  }
  setSize(size: number) {
    if (this.error || (this.resuming && !this.original) || !Number.isFinite(size) || this.conflict) return
    const magnitude = round(Math.min(10000, Math.abs(size)))
    this.amount = size < 0 || this.kind === 'chamfer' ? -magnitude : magnitude
    if (this.amount) this.kind = finishKind(this.amount)
    this.grip = undefined
    this.apply()
  }
  press() {
    if (this.error || this.pending || (this.resuming && !this.original)) return false
    this.grip = { amount: this.saved, moved: false }
    return true
  }
  move(dx: number, dy: number, scale: number, fine: boolean) {
    if (!this.grip || this.error) return
    this.grip.moved = true
    this.grip.axis ??= Math.abs(dx) > Math.abs(dy) * 1.5 ? 'x' : 'y'
    const next = dragAmount(this.grip.amount, this.grip.axis === 'x' ? dx : -dy, scale, fine)
    if (this.amount !== next) {
      this.amount = next
      if (next) this.kind = finishKind(next)
      this.problem = ''
      this.generation++
      if (next === this.saved || next === 0)
        this.display = next === this.saved ? undefined : (this.original?.features ?? this.doc.features)
      this.schedule()
    }
    this.notify()
  }
  release(cancel = false) {
    if (!this.grip) return
    const moved = this.grip.moved
    this.grip = undefined
    if (cancel) this.resetMotion()
    else if (moved) return this.apply()
    this.notify()
  }
  private resetMotion() {
    window.clearTimeout(this.timer)
    this.generation++
    this.grip = undefined
    this.releaseWhenReady = false
    this.dismissWhenReady = false
    this.display = undefined
    this.amount = this.saved
    if (this.savedChoice) this.kind = this.savedChoice
  }
  cancel() {
    if (this.dragging || this.pending) {
      this.resetMotion()
      this.problem = ''
      this.notify()
    } else this.editor.select('')
  }
  done() {
    if (this.pending) {
      this.dismissWhenReady = true
      return
    }
    this.editor.select('')
  }
  dispose() {
    this.dead = true
    window.clearTimeout(this.timer)
    if (this.engine) this.engine.dispose()
    else this.controller.abort()
    this.engine = undefined
    this.display = undefined
  }
  private sameKeys(keys: string[]) {
    return keys.length === this.matched.length && keys.every((k, i) => this.matched[i].key === k)
  }
  private apply() {
    if (this.conflict || this.error) return
    this.add = false
    this.problem = ''
    if (this.amount === this.saved && this.sameKeys(this.savedKeys)) {
      this.resetMotion()
      this.notify()
      return
    }
    if (!this.amount) {
      if (this.saved)
        this.commit({
          change: this.original ?? { features: this.doc.features, selected: this.root.id },
          amount: 0,
          keys: [],
        })
      else this.resetMotion()
      this.notify()
      return
    }
    this.generation++
    this.releaseWhenReady = true
    this.schedule()
    this.notify()
  }
  private schedule() {
    window.clearTimeout(this.timer)
    if (
      this.conflict ||
      this.error ||
      !this.engine ||
      !this.amount ||
      this.computing ||
      (!this.dragging && !this.pending)
    )
      return
    if (this.last && this.last.amount === this.amount && this.sameKeys(this.last.keys)) {
      if (this.pending) this.commit(this.last)
      else this.display = this.last.change.features
      return
    }
    this.timer = window.setTimeout(() => this.compute(), this.pending ? 0 : 12)
  }
  private async compute() {
    if (
      this.conflict ||
      !this.engine ||
      this.error ||
      this.computing ||
      !this.amount ||
      (!this.pending && !this.dragging)
    )
      return
    const seq = this.generation,
      amount = this.amount
    const keys = this.matched.map((e) => e.key)
    const spec: EdgeFinish = { kind: finishKind(amount), size: Math.abs(amount), keys }
    this.computing = true
    try {
      const positions = await this.engine.finish(spec)
      if (this.conflict || (!this.pending && !this.dragging) || !this.amount || !this.sameKeys(keys)) return
      const f = place(positions, this.root.color)
      f.id = f.body = this.id
      const change = commitEdges(
        this.doc,
        { sources: this.sources, data: this.engine.data, existing: this.resuming ? this.root : undefined },
        spec,
        f,
      )
      if (amount === this.amount && this.pending) {
        this.last = { amount, keys, change }
        this.commit(this.last)
      } else if (this.dragging && Math.sign(amount) === Math.sign(this.amount)) {
        this.display = change.features
        this.last = { amount, keys, change }
        if (amount === this.amount) this.problem = ''
      }
    } catch (e) {
      if (!this.conflict && amount === this.amount && this.sameKeys(keys)) {
        this.problem = e instanceof Error ? e.message : 'Try a smaller size.'
        this.display = undefined
        if (this.pending) this.resetMotion()
      }
    } finally {
      this.computing = false
      if (!this.conflict && seq !== this.generation && (this.amount !== amount || !this.sameKeys(keys)))
        this.schedule()
      this.notify()
    }
  }
  private commit(result: Computed) {
    if (this.conflict) return
    const { change, amount, keys } = result
    try {
      if (amount || this.resuming) {
        const result = change.features.find((f) => f.id === change.selected)
        if (!result || !buildSolids([result]).length) throw Error('The finish would remove the solid.')
        if (this.resuming) {
          const group = solidHistory({ ...this.doc, ...change }, result)
          if (!buildSolids(group.features, group.steps).length)
            throw Error('Later operations would remove this solid.')
        }
        projectBlob({ ...this.doc, ...change })
      }
      const dismiss = this.dismissWhenReady
      this.saved = amount
      this.savedKeys = keys
      this.savedChoice = amount ? finishKind(amount) : undefined
      this.resetMotion()
      this.editor.update(change, false, true, true)
      this.current = this.editor.doc
      if (amount) this.editor.lastFinish = { kind: this.kind, size: Math.abs(amount) }
      if (this.resuming && !amount) this.editor.select(this.root.id)
      else if (dismiss) this.editor.select('')
    } catch (e) {
      this.problem = e instanceof Error ? e.message : 'Try a smaller size.'
      this.resetMotion()
    }
  }
}
