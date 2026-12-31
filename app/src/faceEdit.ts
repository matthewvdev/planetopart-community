import { projectBlob } from './projectIO.ts'
import type { ed } from './store'
import type { EdgeEngine } from './edgeClient.ts'
import { commitEdges, place, solidHistory } from './edgeFinish.ts'
import type { FaceSelection } from './selection.ts'
import type { FaceOperation } from './faceOperation.ts'
import { type Drawing, type Feature, uid, round, expand } from './model.ts'
import type { Vec3 } from './measurements.ts'
import { buildSolids } from './kernel.ts'
import { toWorld } from './planes.ts'

type Change = ReturnType<typeof commitEdges>
/** One transient drag, with a single committed history entry on Apply.
 * Old asynchronous previews cannot write into a different design or tool. */
export class FaceEdit {
  private editor: typeof ed
  private doc: Drawing
  private sources: Set<string>
  private abort = new AbortController()
  private engine?: EdgeEngine
  private id = uid()
  private working = false
  private timer?: number
  private preview?: { key: string; change: Change }
  private closed = false
  private spec: FaceOperation
  private original?: number
  readonly root: Feature
  readonly existing?: Feature
  readonly point: Vec3
  readonly normal: Vec3
  error = ''
  progress = ''
  problem = ''
  committing = false
  constructor(editor: typeof ed, root: Feature, pick: FaceSelection | undefined, kind: FaceOperation['kind']) {
    this.editor = editor
    this.doc = editor.doc
    this.root = root
    this.sources = solidHistory(this.doc, root).sources
    this.existing = pick ? undefined : root
    const saved = this.existing?.faceOperation
    if (!saved && !pick) throw Error('Tap a flat face first.')
    this.spec = saved ?? { point: pick!.point, normal: pick!.normal, kind, size: kind === 'shell' ? 2 : 0 }
    this.normal = this.spec.normal
    this.point = this.spec.point
    if (saved && root.mesh) {
      const angle = (root.rotation * Math.PI) / 180,
        c = Math.cos(angle),
        s = Math.sin(angle)
      const rotate = ([x, y, z]: Vec3): Vec3 => [x * c - y * s, y * c + x * s, z]
      this.normal = toWorld(root.plane, rotate(saved.normal))
      const [x, y, z] = rotate(saved.point.map((v, i) => v - root.mesh!.center[i]) as Vec3)
      this.point = toWorld(root.plane, [x + root.x, y + root.y, z + root.z + root.h / 2])
    }
    void this.open()
  }
  get inactive() {
    return this.closed || this.doc !== this.editor.doc || this.editor.surface !== this
  }
  get display() {
    return this.preview?.change.features
  }
  get key() {
    return this.spec.kind + '/' + this.spec.size
  }
  get valid() {
    return !!this.preview && this.preview.key === this.key && !this.problem && !this.error
  }
  get amount() {
    return this.spec.size
  }
  get shell() {
    return this.spec.kind === 'shell'
  }
  get dragging() {
    return this.original !== undefined
  }
  get ready() {
    return !!this.engine
  }
  get busy() {
    return !this.error && !this.problem && (!this.ready || (!!this.amount && !this.valid))
  }
  get anchor(): Vec3 {
    const shift = this.shell ? 0 : this.amount
    return this.point.map((v, i) => v + shift * this.normal[i]) as Vec3
  }
  private notify() {
    if (!this.inactive) this.editor.notify()
  }
  private async open() {
    try {
      const { prepareEdges } = await import('./edgeClient')
      if (this.inactive) return
      const engine = await prepareEdges(
        this.doc,
        this.root,
        this.abort.signal,
        {
          faceOnly: true,
          existing: this.existing,
        },
        (stage) => {
          this.progress = stage
          this.notify()
        },
      )
      this.progress = ''
      if (this.inactive) {
        engine.dispose()
        return
      }
      this.engine = engine
      this.queue()
    } catch (e) {
      if (this.inactive) return
      this.error = e instanceof Error ? e.message : 'The part could not be opened.'
      this.committing = false
    }
    this.notify()
  }
  choose(kind: FaceOperation['kind']) {
    if (kind === this.spec.kind || this.committing || this.inactive) return
    this.original = undefined
    const size =
      this.existing?.faceOperation?.kind === kind ? this.existing.faceOperation.size : kind === 'shell' ? 2 : 0
    this.spec = { ...this.spec, kind, size }
    this.problem = ''
    this.preview = undefined
    this.queue()
    this.notify()
  }
  setSize(size: number) {
    if (this.inactive || this.committing || !Number.isFinite(size)) return
    const next = round(Math.max(this.shell ? 0.01 : -10000, Math.min(size, 10000)))
    if (next === this.amount && !this.problem) return
    this.spec = { ...this.spec, size: next }
    if (!next) this.preview = undefined
    this.problem = ''
    this.queue()
    this.notify()
  }
  start() {
    if (!this.inactive && !this.error && !this.committing) this.original = this.amount
  }
  drag(by: number, step: number) {
    if (this.original === undefined) return
    this.setSize(this.original + Math.round(by / step) * step)
  }
  end(cancel = false) {
    const before = this.original
    this.original = undefined
    if (before !== undefined && cancel) this.setSize(before)
  }
  private queue() {
    window.clearTimeout(this.timer)
    if (!this.engine || this.working || this.inactive || this.error || !this.amount) return
    if (this.valid) {
      if (this.committing) this.commit()
      return
    }
    this.timer = window.setTimeout(() => this.compute(), this.committing ? 0 : 20)
  }
  private async compute() {
    if (!this.engine || this.inactive || this.working || !this.amount) return
    const key = this.key,
      spec = this.spec
    this.working = true
    try {
      const positions = await this.engine.finish(spec)
      if (this.inactive || !this.amount) return
      if (this.key !== key && !this.dragging) return
      if (this.shell !== (spec.kind === 'shell') || Math.sign(spec.size) !== Math.sign(this.amount)) return
      const result = place(positions, this.root.color)
      result.id = result.body = this.id
      const change = commitEdges(
        this.doc,
        { existing: this.existing, sources: this.sources, data: this.engine.data },
        spec,
        result,
      )
      this.preview = { key, change }
      if (this.key === key && this.committing) this.commit()
    } catch (e) {
      if (this.inactive || key !== this.key) return
      this.preview = undefined
      this.committing = false
      this.problem = e instanceof Error ? e.message : 'Try a smaller size.'
    } finally {
      this.working = false
      if (!this.inactive && key !== this.key) this.queue()
      this.notify()
    }
  }
  apply() {
    if (this.inactive || this.committing || this.problem || this.error || !this.amount) return
    this.committing = true
    if (this.valid) this.commit()
    else this.queue()
    this.notify()
  }
  private commit() {
    if (!this.valid || this.inactive || !this.preview) return
    const { change } = this.preview
    try {
      const result = buildSolids(expand(change.features), this.doc.combines)
      if (!result.some((m) => m.id === change.selected)) throw Error('The change leaves no visible solid.')
      projectBlob({ ...this.doc, ...change })
      this.editor.endDirect()
      this.editor.clearFace()
      this.editor.update(change, false, true)
      this.editor.notify()
    } catch (e) {
      this.problem = e instanceof Error ? e.message : 'Try a smaller size.'
      this.preview = undefined
      this.committing = false
    }
  }
  cancel() {
    if (this.inactive) return
    this.editor.endDirect()
    this.editor.notify()
  }
  dispose() {
    this.closed = true
    window.clearTimeout(this.timer)
    if (this.engine) this.engine.dispose()
    else this.abort.abort()
    this.preview = undefined
  }
}
