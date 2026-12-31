import type { BuilderTab } from './mechanicalRecords.ts'
import { isV8Step } from './v8Steps.ts'
import { isWatchStep } from './watchSteps.ts'
import { watchPart, watchProfiles } from './watchModel.ts'
import { readMarker, writeMarker } from './progressStorage.ts'
import { libraryId } from './libraryId.ts'
import { bookmark, forgetLesson, saveLesson } from './lessonProgress.ts'
import { selectProfile, previewProfile } from './profilePull.ts'
import {
  alignFace,
  alignRim,
  nativeReference,
  alignmentDefaults,
  planAlignment,
  type AlignRef,
  type AlignState,
} from './alignFaces.ts'
import type { FitView } from './fitPreview'
import { beginPlane, planePreview, validGuides, type PlaneDraft, type Construction } from './construction.ts'
import { RecessWarning } from './drillCheck.ts'
import { combineBatch, firstTarget, selectIds, type BodyBatch } from './bodyBatch.ts'
import { FaceEdit } from './faceEdit.ts'
import { diameterGrip, resizeDiameter, type DiameterGrip } from './diameter.ts'
import { DirectEdge } from './directEdge'
import type { EdgeSeed } from './edgePick'
import { bodySelection, type Selection, type FaceSelection } from './selection'
import { canCenter } from './extrusion'
import { reconcile, savedParameters } from './variables'
import type { Inspection, MeasureMode } from './inspect'
import { resultRoot, transformBodies, removeResult } from './transform'
import { boundingBox } from './measurements'
import { startHoles, holePlan, checkHoles, type HoleDraft } from './holes'
import { checkDrill } from './drill'
import { attachedChanges, copies, spansBody, faceIn } from './attachments'
import { resultOf, targetFor } from './timeline'
import { rebuildPaths, independentEdits } from './pathLinks'
import { PathUI } from './pathUI'
import { pathRegions, startSweep, type SweepDraft } from './paths'
import type { WireSketch } from './pathTypes'
import { faceOf, faceSize, reference, pullFrom, resize, type Face, type FaceRef } from './faces.ts'
import type { EdgeOverlay, EdgeRequest } from './edgeFinish'
import { beforeOperation, operands, operationFeatures, checkedOperation, checkOrder } from './bodyOperations'
import { sectionView, splitView, type SectionView } from './section'
import { canLoft } from './loft'
import { editVertex, vertices, type EdgeAction } from './profileEdit'
import { extrudeRegions, regionDraft, type RegionDraft } from './regionTool'
import type { Shape } from './sketchTools'
import {
  type Drawing,
  type Combine,
  type Plane,
  type Profile,
  validLoop,
  type Tool,
  type Feature,
  type SolidMesh,
  modify,
  uid,
  sample,
  repairBearingDemo,
  base,
  constrain,
  round,
  maxSize,
} from './model'
import { archive, getArchive, recover, forget } from './archive'
import type { Stage } from './stage'
const KEY = libraryId + '.designs.v1'
type Panel =
  | 'home'
  | 'agent'
  | 'designReview'
  | 'sculpt'
  | 'builder'
  | 'outline'
  | 'commands'
  | 'sheet'
  | 'variables'
  | 'offset'
  | 'constraints'
  | 'align'
  | 'transform'
  | 'loading'
  | 'fileOptions'
  | 'importReview'
  | 'sceneImport'
  | 'artwork'
  | 'spacing'
  | 'plate'
  | 'pattern'
  | 'metrics'
  | 'project'
  | 'new'
  | 'rename'
  | 'export'
  | 'help'
  | 'learn'
  | 'delete'
  | 'views'
  | 'snap'
  | 'more'
  | 'examples'
  | 'library'
  | 'itemName'
  | 'removeProject'
  | 'appearance'
  | null
class Editor {
  library: Drawing[] = []
  doc!: Drawing
  past: Drawing[] = []
  future: Drawing[] = []
  start?: Drawing
  sheetScope = ''
  learnTab?: 'builds' | 'practice' | 'workshops'
  demo?: { slug: 'controller' | 'watch' | 'v8'; started: boolean }
  sculptTarget?: string
  startSculpt(body?: string) {
    if (!this.homeOpen && this.builderIssue) return this.toast('Finish the current edit before sculpting.')
    this.sculptTarget = body
    this.show('sculpt')
  }
  draftText?: string
  draftStarter?: string
  reviewNotes = { intent: '', ask: '' }
  reviewOrigin?: import('./review/snapshot').Snapshot
  handoff?: {
    id: string
    count: number
    variable?: string
    body: string
    workshop?: import('./workshops').WorkshopSession
  }
  homeOpen = false
  leaveHome() {
    this.homeOpen = false
    this.learnTab = undefined
  }
  closePanel() {
    this.show(this.homeOpen && this.panel !== 'home' ? 'home' : null)
  }
  lessonResult?: import('./tutorialPart.ts').Task
  tutorial?: import('./tutorialPart.ts').Session
  get watchTask() {
    const lesson = this.tutorial
    if (lesson?.id === this.doc.id && !lesson.paused && isWatchStep(lesson.task)) return lesson.task
  }
  get watchSketch() {
    const task = this.watchTask
    if (task && !watchPart(task, this.doc)) return watchProfiles[task]
  }
  recordLessonEvent(event: string) {
    const lesson = this.tutorial
    if (!lesson || lesson.id !== this.doc.id || lesson.paused || lesson.events?.includes(event)) return
    lesson.events = [...(lesson.events || []), event]
    saveLesson(lesson)
    this.notify()
  }
  panel: Panel = null
  tool: Tool = 'select'
  stage?: Stage
  view = 100
  grid = true
  snapping = true
  objects = true
  sides = 6
  slotWidth = 10
  step = 5
  workplane: Plane = 'xy'
  construction?: PlaneDraft
  activeGuide = ''
  get drawingGuide() {
    return this.activeGuide ? this.doc.planes?.find((p) => p.id === this.activeGuide) : undefined
  }
  createPlane() {
    const existing = this.drawingGuide
    const draft = beginPlane(
      'Plane ' + ((this.doc.planes?.length || 0) + 1),
      this.selectedFace || this.face,
      existing && { ...existing, from: 'guide.' + existing.id },
    )
    this.use('select')
    this.construction = draft
    this.tool = 'construction'
    this.notify()
  }
  savePlane(draw: boolean) {
    if (!this.construction) return
    try {
      const { guide } = planePreview(this.construction)
      const item = { ...guide, name: this.construction.name.trim(), id: uid() }
      if (!item.name) return this.toast('Name the construction plane.')
      const planes = [...(this.doc.planes || []), item]
      if (!validGuides(planes)) return this.toast('Use up to 100 planes near the model origin.')
      this.update({ planes })
      if (draw) this.drawOnGuide(item)
      else {
        this.use('select')
        this.toast('Saved ' + item.name + ' in Items.')
      }
    } catch (e) {
      this.toast((e as Error).message)
    }
  }
  drawOnGuide(item: Construction) {
    this.use('select')
    this.select('')
    this.use('rect')
    this.setPlane('guide.' + item.id)
  }
  removeGuide(id: string) {
    if (this.activeGuide === id) this.activeGuide = ''
    this.update({ planes: this.doc.planes?.filter((p) => p.id !== id) })
    this.toast('Plane removed. Existing sketches keep their position.')
  }
  penSeen = false
  penMode: 'auto' | 'pen' | 'all' = 'auto'
  get penOrbit() {
    return this.penMode === 'pen' || (this.penMode === 'auto' && this.penSeen)
  }
  setPenMode(mode: typeof this.penMode) {
    this.penMode = mode
    try {
      localStorage.setItem(libraryId + '.penMode', mode)
    } catch {}
    this.notify()
  }
  autoSupport = false
  /** The face that was clicked last, and the one being drawn on. */
  batch?: BodyBatch
  // Isolation is transient display state. The document and visibility flags
  // are untouched, so leaving isolate never needs to overwrite user edits.
  excluded = new Set<string>()
  isExcluded(f: Feature) {
    return !!this.excluded.size && this.excluded.has(resultRoot(this.doc, f)?.id ?? f.body)
  }
  isolate(ids: string[]) {
    if (!ids.length) return
    const initial = this.batch?.pool || this.stage?.meshes || []
    const visible = initial.filter((m) => ids.includes(m.id))
    if (!visible.length) return
    this.excluded = new Set([...this.excluded, ...initial.filter((m) => !ids.includes(m.id)).map((m) => m.id)])
    this.select('')
    this.stage?.fitBodies(visible)
    this.notify()
  }
  exitIsolation() {
    this.excluded = new Set()
    this.notify()
    this.stage?.fit()
  }
  setBatch(ids: string[]) {
    if (!ids.length) {
      this.select('')
      return
    }
    const pool = this.batch?.pool ?? this.stage?.meshes ?? []
    const first = pool.find((m) => m.id === ids[0])
    if (!first || ids.some((id) => !pool.some((m) => m.id === id))) return this.toast('Pick a visible body.')
    this.tool = 'select'
    this.select(first.id, false, bodySelection(first))
    this.batch = { ids, pool }
    this.status = ''
    this.notify()
  }
  // Preserve an intentional Items pick as the first target of a modified
  // click. Loading a file with a remembered selection must not add a target.
  private itemAnchor?: string
  toggleBody(id: string) {
    const root =
      this.itemAnchor && this.itemAnchor === this.doc.selected && this.sel
        ? resultRoot(this.doc, this.sel)
        : undefined
    const ids =
      this.batch?.ids ??
      (this.selection
        ? [this.selection.mesh.id]
        : root && this.stage?.meshes.some((m) => m.id === root.id)
          ? [root.id]
          : [])
    this.setBatch(selectIds(ids, id))
  }
  selectItem(id: string, add = false) {
    const f = this.fs.find((f) => f.id === id)
    if ((this.batch || add) && this.tool === 'select' && f && !this.surface) {
      const root = resultRoot(this.doc, f)
      if (!root || this.excluded.has(root.id)) return this.toast('Choose a visible body.')
      this.toggleBody(root.id)
      return
    }
    this.select(id, true)
  }
  switchTarget(id?: string) {
    const b = this.batch
    if (!b || b.ids.length < 2) return
    const ids = id ? firstTarget(b.ids, id) : [...b.ids.slice(1), b.ids[0]]
    this.setBatch(ids)
    if (b.mode) this.previewBatch(b.mode)
  }
  previewBatch(mode?: Combine['op']) {
    const b = this.batch
    if (!b) return
    const fresh: BodyBatch = { ids: b.ids, pool: b.pool, mode }
    try {
      this.batch = mode ? { ...fresh, ...combineBatch(this.doc, b.ids, mode) } : fresh
    } catch (e) {
      this.batch = { ...fresh, error: e instanceof Error ? e.message : 'Check the selected bodies.' }
    }
    this.notify()
  }
  applyBatch() {
    const b = this.batch
    if (!b?.preview) return
    const next = b.preview
    this.clearFace()
    this.status = ''
    this.update(next)
    const mesh = this.stage?.meshes.find((m) => m.id === next.selected)
    if (mesh) this.selectBody(mesh)
  }
  surface?: FaceEdit
  get canPress() {
    const p = this.selection
    if (this.tool !== 'select' || p?.kind !== 'face' || !p.flat || this.surface) return false
    const root = this.fs.find((f) => f.id === p.mesh.id)
    return !!root && (!root.mesh || !!root.loft || !!root.sweep || !!root.sourceSTEP)
  }
  startFaceEdit(revise = false) {
    const pick = !revise && this.selection?.kind === 'face' ? this.selection : undefined
    const root = revise ? this.sel : this.fs.find((f) => f.id === pick?.mesh.id)
    if (!root || (!revise && !this.canPress)) return
    try {
      this.endDirect()
      this.status = ''
      this.tool = 'select'
      this.panel = null
      if (this.compact) this.sideOpen = false
      this.surface = new FaceEdit(this, root, pick, 'press')
      this.notify()
      return this.surface
    } catch (e) {
      this.toast(e instanceof Error ? e.message : 'Select a face on a connected solid.')
    }
  }
  sizing?: ReturnType<typeof resizeDiameter>
  get diameter() {
    if (this.sizing) return this.sizing.grip
    return this.tool === 'select' && this.selection?.kind === 'face' && this.sel
      ? diameterGrip(this.sel, this.selection)
      : undefined
  }
  get highlighted() {
    return this.surface?.display || this.batch ? undefined : (this.sizing?.face ?? this.selection)
  }
  sizeDiameter(grip: DiameterGrip, requested: number, live = false) {
    if (this.diameter?.owner !== grip.owner) return
    if (this.sizing?.grip.size === requested && live) return
    try {
      if (requested === grip.size) this.sizing = undefined
      else this.sizing = resizeDiameter(this.doc, grip, requested)
      this.status = ''
      if (!live) return this.finishDiameter()
      this.notify()
    } catch (e) {
      this.sizing = undefined
      this.toast(e instanceof Error ? e.message : 'Check the requested diameter.')
    }
  }
  finishDiameter(cancel = false) {
    const edit = this.sizing
    if (!edit) return
    this.sizing = undefined
    if (!cancel) {
      this.update({ features: edit.features })
      this.selection = edit.face
    }
    this.notify()
  }
  direct?: DirectEdge
  lastFinish?: { kind: 'chamfer' | 'fillet'; size: number }
  endDirect() {
    this.surface?.dispose()
    this.surface = undefined
    this.sizing = undefined
    this.direct?.dispose()
    this.direct = undefined
  }
  pickDirect(seed: EdgeSeed, add = false) {
    const active = this.direct
    if (active?.pending) return active
    if (active && (add || active.add) && !active.error) {
      active.toggle(seed)
      return seed.id === active.root.id && !active.dirty && active.matches(seed) >= 0 ? this.direct : undefined
    }
    if (active && !active.error && !active.dirty && active.matches(seed) >= 0) return active
    const root = this.fs.find((f) => f.id === seed.id && f.h && !f.hidden)
    if (!root) return
    this.tool = 'select'
    this.select(root.id)
    this.direct = new DirectEdge(this, root, seed)
    this.notify()
    return this.direct
  }
  resumeFinish() {
    const f = this.sel
    if (!f?.edgeFinish || !f.mesh || f.hidden || !f.h || !f.sourceSTEP)
      return this.toast('Select a solid with an editable edge finish.')
    if (f.edgeFinish.detail) return this.pickEdges({ mode: f.edgeFinish.kind, edit: true })
    const hit = this.selection?.kind === 'face' ? this.selection.point : undefined
    this.tool = 'select'
    this.select(f.id)
    try {
      this.direct = new DirectEdge(this, f, undefined, hit)
      this.notify()
    } catch (e) {
      this.toast(e instanceof Error ? e.message : 'Choose another part.')
    }
  }
  renewFace?: FaceSelection
  get pullTop() {
    const face = this.selectedFace
    return (
      !(this.selection?.kind === 'face' && this.selection.merged) &&
      face?.key === 'top' &&
      !face.flipped &&
      !this.sel?.mesh &&
      !this.sel?.revolve &&
      !this.sel?.through &&
      !this.sel?.drill
    )
  }
  selection?: Selection
  get selectedBody() {
    const s = this.selection
    return this.tool === 'select' && s?.kind === 'body' && this.doc.selected === s.mesh.id ? s : undefined
  }
  selectBody(mesh = this.selection?.mesh) {
    if (!mesh || !this.fs.some((f) => f.id === mesh.id && !f.hidden)) return
    this.tool = 'select'
    this.select(mesh.id, false, bodySelection(mesh))
  }
  touched?: FaceRef
  face?: Face
  canDrawOn(face?: Face) {
    const f = face && this.fs.find((a) => a.id === face.of.split('~')[0])
    return (
      !!f &&
      !f.hidden &&
      !this.fs.find((a) => a.id === f.body)?.hidden &&
      (!f.after || this.doc.combines?.some((c) => c.id === f.after && !c.hidden))
    )
  }
  get selectedFace() {
    const face = this.tool === 'select' ? faceOf(this.fs, this.touched) : undefined
    return face && this.sel?.id === face.of.split('~')[0] && this.canDrawOn(face) ? face : undefined
  }
  get customFace() {
    const face = this.face
    return (
      !!face &&
      (face.key !== 'top' ||
        face.flipped ||
        face.of.includes('~') ||
        this.fs.some((f) => f.id === face.of && f.op === 'cut'))
    )
  }
  clearFace() {
    this.activeGuide = ''
    this.batch = undefined
    this.endDirect()
    this.face = undefined
    this.touched = undefined
    this.selection = undefined
    this.renewFace = undefined
    this.autoSupport = false
    this.support = ''
  }
  /** The clicked face, when it can be pulled itself. The top has its own handle already. */
  get grabbed() {
    if (this.selection?.kind === 'face' && this.selection.merged) return
    const face = this.selectedFace
    return face &&
      (face.key !== 'top' || face.of.endsWith('~wall')) &&
      !face.flipped &&
      this.sel?.id === face.of.split('~')[0] &&
      faceSize(this.fs, face) !== undefined &&
      this.canDrawOn(face)
      ? face
      : undefined
  }
  pushFace(face: FaceRef, n: number, live = false) {
    if (
      this.sel?.symmetric &&
      ['top', 'bottom'].includes(face.key) &&
      !face.of.endsWith('~wall') &&
      this.sel.id === face.of
    )
      return this.edit({ h: Math.max(0.1, round(n)) }, live)
    const features = resize(this.fs, face, round(n))
    if (features !== this.fs) this.update({ features }, live)
  }
  canSupport(f?: Feature) {
    return (
      !!f &&
      f.h > 0 &&
      !f.hidden &&
      !f.mesh &&
      !f.revolve &&
      f.op !== 'cut' &&
      !f.pattern &&
      !this.fs.find((a) => a.id === f.body)?.hidden &&
      !this.doc.combines?.some((c) => !c.hidden && c.b === f.body)
    )
  }
  setPlane(s: string) {
    if (s === 'new-plane') return this.createPlane()
    this.activeGuide = s.startsWith('guide.') ? s.slice(6) : ''
    const guide = this.drawingGuide
    if (this.activeGuide && !guide) return
    this.autoSupport = false
    if (s === 'face') return
    this.touched = undefined
    this.selection = undefined
    const f = this.fs.find((a) => a.id === s)
    this.face = f && faceOf(this.fs, { of: s, key: 'top' })
    this.support = f && !this.face ? s : ''
    this.workplane = guide?.plane ?? this.face?.plane ?? (f ? f.plane || 'xy' : (s as Plane))
    this.points = []
    this.inspections = []
    this.stage?.workView()
    this.notify()
  }
  vertex = 0
  pointMode: 'point' | 'edge' | 'corner' = 'point'
  cornerSize = 2
  reshape(action: EdgeAction, live = false, original = this.sel) {
    if (!original || this.tool !== 'vertices' || original.id !== this.sel?.id) return false
    try {
      const { feature, selected } = editVertex(original, this.vertex, action)
      if (!live && original.rules?.length && action.kind === 'point') {
        const before = vertices(original)[this.vertex],
          after = vertices(feature)[this.vertex]
        if (action.point.some((v, k) => Math.abs(v - before[k]) > 1e-6 && Math.abs(v - after[k]) > 0.0005))
          throw Error('This coordinate conflicts with the active constraints.')
      }
      this.vertex = selected
      this.status = ''
      // A changing bounding box is not a move of all the child features.
      this.update({ features: this.fs.map((f) => (f.id === feature.id ? feature : f)) }, live)
      return true
    } catch (err) {
      if (!live) this.toast(err instanceof Error ? err.message : 'Cannot edit this point.')
      return false
    }
  }
  regions?: RegionDraft
  get profilePull() {
    return this.tool === 'regions' ? this.regions?.pull : undefined
  }
  pullSketch(item: WireSketch, at?: import('./sketchTools.ts').Pt, reveal = true) {
    try {
      const draft = selectProfile(this.doc, item, at)
      if (!draft?.pull) return false
      this.endDirect()
      this.selection = undefined
      this.batch = undefined
      this.path = undefined
      this.panel = null
      this.clearFace()
      this.tool = 'regions'
      if (this.tutorial?.id === this.doc.id && !this.tutorial.paused) {
        const lesson = this.tutorial.task
        if (['raise', 'button', 'recess'].includes(lesson)) draft.height = lesson === 'recess' ? 3 : 6
        if (lesson === 'ring' || lesson === 'text') draft.height = lesson === 'ring' ? 4 : 1
      }
      this.regions = draft
      this.workplane = draft.plane
      this.face = draft.face
      this.support = item.support || ''
      this.status = ''
      this.combo = undefined
      this.points = []
      this.inspections = []
      if (this.compact) this.sideOpen = false
      this.notify()
      if (reveal) this.stage?.reveal(draft.pull.anchor)
      return true
    } catch (error) {
      this.toast(error instanceof Error ? error.message : 'Close the outline first.')
      return false
    }
  }
  previewPull(mm: number, drag = true) {
    if (!this.profilePull || !this.regions) return
    previewProfile(this.doc, this.regions, mm, drag)
    this.notify()
  }
  setProfileDistance(mm: number) {
    if (!this.profilePull || !this.regions) return
    this.previewPull(this.regions.op === 'cut' ? -Math.abs(mm) : mm, false)
    if (this.profilePull.preview) this.applyRegions()
    else this.toast(this.profilePull.problem || 'Enter a distance of at least 0.1 mm.')
  }
  get inPlane() {
    return (
      (!!this.holes && !this.holes.orbit) ||
      this.tool === 'path' ||
      this.drawing ||
      (this.tool === 'regions' && !this.profilePull) ||
      this.tool === 'vertices'
    )
  }
  startRegions(preferred?: string) {
    try {
      const draft = regionDraft(this.doc, preferred)
      this.clearFace()
      this.face = draft.face
      this.regions = draft
      this.tool = 'regions'
      this.support = ''
      this.workplane = draft.plane
      this.combo = undefined
      this.points = []
      this.inspections = []
      this.status = ''
      if (this.compact) this.sideOpen = false
      this.stage?.workView()
      this.notify()
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not calculate these areas.')
    }
  }
  pickRegion(index: number) {
    const r = this.regions
    if (!r) return
    // The letters of a text are picked as one.
    const text = r.texts?.[index],
      all = text ? r.areas.flatMap((_, i) => (r.texts![i] === text ? [i] : [])) : [index],
      on = !r.picked.has(index)
    for (const i of all)
      if (on) r.picked.add(i)
      else r.picked.delete(i)
    this.notify()
  }
  applyRegions() {
    if (this.tool !== 'regions' || !this.regions) return
    try {
      const pending = this.profilePull?.preview
      if (pending && this.visibleError) {
        this.previewPull(0)
        return this.toast('This pull cannot make a valid solid. Try a smaller distance.')
      }
      const changes = pending ?? extrudeRegions(this.doc, this.regions)
      this.regions = undefined
      this.clearFace()
      this.tool = 'extrude'
      this.status = ''
      this.update(changes)
      this.stage?.reveal(this.sel!)
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Try a smaller selection.')
    }
  }
  square = false
  keepDrawing = false
  support = ''
  sideOpen = window.innerWidth > 900
  compact = window.innerWidth <= 900
  status = ''
  storage = true
  ready = false
  visibleError = ''
  pullWarning = ''
  warnPull(message: string) {
    // A window switch can be the cause. Keep the explanation available
    // when the user returns, until they dismiss it or start another edit.
    this.pullWarning = message
    this.notify()
  }
  clearPullWarning() {
    if (!this.pullWarning) return
    this.pullWarning = ''
    this.notify()
  }
  seatProblems = new Map<string, string>()
  get linked() {
    return !!this.sel?.equalSides
  }
  wire = false
  points: number[][] = []
  inspections: Inspection[] = []
  measureMode: MeasureMode = 'points'

  combo?: Combine
  preview = true
  get editingCombination() {
    return this.tool === 'combine' && !!this.combo && this.doc.combines?.some((c) => c.id === this.combo!.id)
  }
  get roots() {
    return operands(
      this.doc,
      this.tool === 'combine' && this.combo ? beforeOperation(this.doc, this.combo.id).length : undefined,
    )
  }
  get combines() {
    if (this.alignmentPreview?.delta.combines) return this.alignmentPreview.delta.combines
    if (this.batch?.preview) return this.batch.preview.combines
    if (this.tool === 'edges' && this.staged) return []
    if (this.tool !== 'combine' || !this.combo) return this.doc.combines || []
    const prefix = beforeOperation(this.doc, this.combo.id)
    return this.preview && this.combo.b ? [...prefix, this.combo] : prefix
  }
  edgeOverlay?: EdgeOverlay
  edgeRequest?: EdgeRequest
  pickEdges(request: EdgeRequest) {
    const f = this.sel
    if (!f || !f.h || f.hidden) return this.toast('Select a visible solid first.')
    if (f.mesh && !f.sourceSTEP && !f.loft && !f.sweep)
      return this.toast('Pick edges on a sketch-based solid or imported STEP part.')
    this.edgeRequest = request
    this.use('edges')
  }
  path?: PathUI
  sweep?: SweepDraft
  holes?: HoleDraft
  startHoles() {
    this.endDirect()
    const owner = this.sel
    if (!owner || owner.hidden || !owner.h || this.fs.some((f) => f.id === owner.body && f.hidden))
      return this.toast('Select a visible flat face first.')
    try {
      const d = startHoles(this.doc, owner, this.selectedFace)
      this.tool = 'holes'
      this.panel = null
      this.points = []
      this.inspections = []
      this.touched = undefined
      this.selection = undefined
      this.holes = d
      this.combo = undefined
      this.regions = undefined
      this.staged = undefined
      this.face = d.face
      this.workplane = d.face.plane
      this.status = ''
      if (this.compact) this.sideOpen = false
      this.notify()
      this.stage?.workView()
    } catch (e) {
      this.toast((e as Error).message)
    }
  }
  setHoles(d: HoleDraft) {
    d = { ...d, warning: undefined }
    this.staged = undefined
    this.holes = d
    if (d.centers.length) {
      try {
        const plan = holePlan(this.doc, d)
        if (d.orbit) this.staged = plan.features
      } catch (e) {
        this.holes = { ...d, error: (e as Error).message }
      }
    }
    this.notify()
  }
  toggleHoles() {
    const d = this.holes
    if (!d) return
    this.setHoles({ ...d, orbit: !d.orbit, error: undefined })
    if (d.orbit) this.stage?.workView()
    else if (this.staged) this.stage?.reveal(this.staged.find((f) => f.id === d.ids[d.active])!)
    else this.setHoles({ ...this.holes!, orbit: false })
  }
  applyHoles() {
    const d = this.holes
    if (!d) return
    try {
      const plan = holePlan(this.doc, d)
      checkHoles(this.doc, plan, !!d.warning)
      this.use('select')
      this.update({ features: plan.features, selected: plan.selected })
      if (!d.orbit) this.stage?.reveal(plan.holes[d.active])
    } catch (e) {
      this.holes =
        e instanceof RecessWarning
          ? { ...d, warning: e.message }
          : { ...d, warning: undefined, error: (e as Error).message }
      this.notify()
    }
  }
  pathEdits = 0
  pathRedos = 0
  /** pick: what is selected in it to begin with. */
  openPath(item?: WireSketch, pick?: string) {
    this.staged = undefined
    this.sweep = undefined
    if (!item && (this.doc.paths?.length || 0) >= 100)
      return this.toast('A project holds up to 100 path sketches.')
    const f = this.drawingGuide ? undefined : this.sel
    const sourceFace = this.inPlane ? this.face : faceIn(this.doc, f && !f.h ? f.on : this.touched)
    const candidate = this.inPlane
      ? this.supportFace
      : f?.support && !f.h
        ? this.fs.find((a) => a.id === f.support)
        : f
    const fallback = this.canSupport(candidate) ? candidate : undefined
    const face = this.canDrawOn(sourceFace)
      ? sourceFace
      : fallback
        ? faceOf(this.fs, { of: fallback.id, key: 'top' })
        : undefined
    const active: WireSketch = item || {
      id: uid(),
      plane: face?.plane || fallback?.plane || (fallback ? 'xy' : this.workplane),
      level: face?.level ?? (fallback ? round(fallback.z + fallback.h) : this.drawingGuide?.level || 0),
      on: face && reference(face),
      support: face ? face.of.split('~')[0] : fallback?.id,
      name: 'Path ' + ((this.doc.paths?.length || 0) + 1),
      curves: [],
      hidden: false,
      guides: [],
    }
    this.clearFace()
    this.face = faceOf(this.fs, active.on, active.plane)
    this.panel = null
    this.tool = 'path'
    this.combo = undefined
    this.regions = undefined
    this.points = []
    this.inspections = []
    this.status = ''
    this.workplane = active.plane
    this.pathEdits = this.pathRedos = 0
    this.path = new PathUI(active, {
      pickArea: (item, at) => this.pullSketch(item, at),
      save: (sketch) => {
        this.face = faceOf(this.fs, sketch.on, sketch.plane)
        const paths = (this.doc.paths || []).slice()
        const index = paths.findIndex((p) => p.id === sketch.id)
        if (index < 0 && !sketch.curves.length) {
          this.workplane = sketch.plane
          this.notify()
          return
        }
        if (index < 0) paths.push(sketch)
        else if (sketch.curves.length) paths[index] = sketch
        else paths.splice(index, 1)
        this.workplane = sketch.plane
        this.pathEdits++
        this.pathRedos = 0
        if (this.fs.some((f) => f.pathLink?.path === sketch.id)) {
          let areas: ReturnType<typeof pathRegions>['areas'] = []
          try {
            areas = pathRegions(this.doc, sketch).areas
          } catch {}
          const features = sketch.curves.length
            ? rebuildPaths(this.doc, sketch, areas)
            : this.fs.map((f) => (f.pathLink?.path === sketch.id ? { ...f, pathLink: undefined } : f))
          if (features.some((f) => f.pathLink?.path === sketch.id && f.pathLink.stale))
            this.toast('A linked area changed. Keeping the last valid shape.')
          this.update({ paths, features })
        } else this.update({ paths })
      },
      refresh: () => this.notify(),
      warn: (message) => this.toast(message),
    })
    if (pick) this.path.picked = [pick]
    if (this.compact) this.sideOpen = false
    this.notify()
    this.stage?.workView()
  }
  pathUndo(redo = false) {
    const path = this.path
    if (!path || this.tool !== 'path') return
    if (redo) path.keepText()
    else if (path.undoPoint()) return
    if (redo ? !this.pathRedos : !this.pathEdits || !this.past.length) return
    this.pathEdits += redo ? 1 : -1
    this.pathRedos += redo ? -1 : 1
    this.undo(redo)
    this.tool = 'path'
    const old = path.item
    path.item = this.doc.paths?.find((p) => p.id === old.id) || {
      ...old,
      sketch: undefined,
      curves: [],
      guides: [],
    }
    path.reset()
    this.workplane = path.item.plane
    this.face = faceOf(this.fs, path.item.on, path.item.plane)
    if (old.plane !== path.item.plane || old.on?.key !== path.item.on?.key) this.stage?.workView()
    this.notify()
  }
  /** text: the one to pick right away. */
  usePathRegions(item: WireSketch, text?: string) {
    try {
      const draft = pathRegions(this.doc, item)
      if (text) draft.texts?.forEach((t, i) => t === text && draft.picked.add(i))
      this.path = undefined
      this.tool = 'regions'
      this.regions = draft
      this.clearFace()
      this.face = draft.face
      this.support = item.support || ''
      this.workplane = item.plane
      this.points = []
      this.inspections = []
      this.combo = undefined
      this.status = ''
      if (this.compact) this.sideOpen = false
      this.stage?.workView()
      this.notify()
    } catch (e) {
      this.toast((e as Error).message)
    }
  }
  useSweep(item: WireSketch | Feature) {
    try {
      this.sweep = startSweep(item)
      this.use('sweep')
    } catch (e) {
      this.toast((e as Error).message)
    }
  }
  alignment?: AlignState
  get alignmentPreview() {
    return this.alignment && !this.alignment.before ? this.alignment.plan : undefined
  }
  private pickedReference(meshes = this.stage?.meshes) {
    const seed = this.direct?.alignmentSeed
    const rim = seed && meshes?.find((m) => m.id === seed.id)
    try {
      let ref: AlignRef | undefined
      if (this.selection?.kind === 'face' && this.selection.flat) ref = alignFace(this.selection)
      else if (seed && rim && seed.diameter) ref = alignRim(rim, seed)
      if (ref) return nativeReference(this.doc, ref)
    } catch {
      // Partial arcs and non-planar faces are not mounting references.
    }
  }
  startAlignment() {
    if (this.direct?.pending) return this.toast('Finishing the edge…')
    const meshes = this.batch?.pool || this.stage?.meshes || []
    if (meshes.length < 2) return this.toast('Show two bodies before aligning them.')
    const previous = this.doc.selected
    const moving = this.pickedReference(meshes)
    this.use('select')
    this.select('')
    this.alignment = { ...alignmentDefaults, previous, moving, slot: moving ? 'fixed' : 'moving' }
    if (this.compact) this.sideOpen = false
    this.notify()
  }
  setAlignment(change: Partial<AlignState>) {
    if (!this.alignment) return
    const d: AlignState = { ...this.alignment, error: undefined, ...change, plan: undefined }
    if (d.slot === 'review' && d.moving && d.fixed) {
      try {
        d.plan = planAlignment(this.doc, d)
      } catch (e) {
        d.error = e instanceof Error ? e.message : 'These references cannot be aligned.'
      }
    }
    const reframe = this.alignment.slot !== d.slot || this.alignment.before !== d.before
    this.alignment = d
    this.notify()
    if (reframe && (d.plan || (d.fixed && d.moving))) this.stage?.fit()
  }
  finishAlignment(apply = false) {
    const d = this.alignment
    if (!d) return
    if (apply && (!d.plan || d.error || this.visibleError))
      return this.toast(d.error || this.visibleError || 'Choose the moving and fixed references first.')
    this.alignment = undefined
    if (apply && d.plan) {
      this.recordLessonEvent('aligned')
      this.update(d.plan.delta, false, true)
      this.toast(d.copy ? 'Aligned a new copy.' : 'Bodies aligned.')
    } else this.select(d.previous || '')
    this.notify()
    this.stage?.fit()
  }
  fitCheck?: FitView
  inspectFit() {
    if (this.direct?.pending) return this.toast('Finishing the edge…')
    const selection = this.batch?.ids.slice() || []
    const ids = (this.batch?.pool || this.stage?.meshes || []).map((m) => m.id)
    if (ids.length < 2) return this.toast('Use at least two visible bodies to check their fit.')
    const previous = this.doc.selected
    this.use('select')
    this.select('')
    this.fitCheck = { previous, ids, selection, display: 'pair' }
    if (this.compact) this.sideOpen = false
    this.notify()
  }
  finishFit() {
    const study = this.fitCheck
    if (!study) return
    this.fitCheck = undefined
    if (study.selection.length > 1) this.setBatch(study.selection)
    else this.select(study.previous || '')
    this.notify()
    this.stage?.fit()
  }
  section?: SectionView
  startSplit() {
    if (!this.section) this.use('section')
    if (!this.section) return
    const id = this.sel ? resultOf(this.doc, this.sel).body : ''
    this.section = splitView(this.section, id)
    this.notify()
    this.stage?.fit()
  }
  staged?: Feature[]
  loftGuide?: Feature
  get visibleFeatures() {
    if (this.profilePull?.preview) return this.profilePull.preview.features
    if (this.alignmentPreview?.delta.features) return this.alignmentPreview.delta.features
    if (this.batch?.preview) return this.batch.preview.features
    if (this.surface?.display) return this.surface.display
    if (this.sizing) return this.sizing.features
    if (this.direct?.display) return this.direct.display
    return (this.tool === 'loft' || this.tool === 'sweep' || this.tool === 'holes' || this.tool === 'edges') &&
      this.staged
      ? this.staged
      : this.fs
  }
  get evaluation() {
    if (this.profilePull?.preview) return this.profilePull.preview.features
    if (this.alignmentPreview?.delta.features) return this.alignmentPreview.delta.features
    if (this.batch?.preview) return this.batch.preview.features
    if (this.surface?.display) return this.surface.display
    if (this.sizing) return this.sizing.features
    if (this.direct?.display) return this.direct.display
    if (this.tool === 'loft' || this.tool === 'sweep' || this.tool === 'holes' || this.tool === 'edges')
      return this.visibleFeatures
    return this.tool === 'combine' && this.combo?.b && this.preview
      ? operationFeatures(this.doc, this.combo, this.combines)
      : this.fs
  }
  editCombination(c: Combine) {
    if (!this.fs.some((f) => f.id === c.a && !f.hidden) || !this.fs.some((f) => f.id === c.b && !f.hidden))
      return this.toast('Show both source bodies before editing.')
    this.use('combine')
    this.combo = { ...c, hidden: false }
    this.preview = true
    this.notify()
  }
  combine(c = this.combo) {
    if (!c?.b) return
    try {
      const changes = checkedOperation(this.doc, c)
      this.tool = 'select'
      this.combo = undefined
      this.panel = null
      this.status = ''
      this.update(changes)
    } catch (e) {
      this.toast(e instanceof Error ? e.message : 'Could not combine these bodies.')
    }
  }
  suppress(c: Combine) {
    const combines = this.doc.combines!.map((op) => (op === c ? { ...c, hidden: !c.hidden } : op))
    try {
      if (c.hidden) checkOrder(combines)
      if (this.tool === 'combine') this.use('select')
      this.update({ combines })
    } catch (e) {
      this.toast(e instanceof Error ? e.message : 'Cannot restore this operation.')
    }
  }
  dropCombine(id: string) {
    if (this.tool === 'combine') this.use('select')
    this.update({ combines: this.doc.combines?.filter((c) => c.id !== id) })
  }
  polygon() {
    const pts = this.points
    if (!validLoop(pts)) return this.toast('Use at least three points with no crossing edges.')
    const xs = pts.map((p) => p[0]),
      ys = pts.map((p) => p[1])
    const w = Math.max(...xs) - Math.min(...xs),
      d = Math.max(...ys) - Math.min(...ys)
    const x = Math.min(...xs) + w / 2,
      y = Math.min(...ys) + d / 2
    this.sketch(
      x,
      y,
      w,
      d,
      pts.map((p) => [(p[0] - x) / w, (p[1] - y) / d]),
    )
    this.points = []
    this.inspections = []
  }
  sceneImport?: { scene: import('./exchange/scene.ts').ScenePreview; insert: boolean; keepPosition: boolean }
  artworkReview?: import('./artwork.ts').ArtworkReview
  importReview?: {
    doc: Drawing
    insert: boolean
    summary: string
    skipped: Map<string, number>
    approximated: number
  }
  importStatus = ''
  removeId = ''
  saveSequence = 0
  async load(launch?: Drawing | 'new') {
    const open = this.doc
    try {
      const disk = await getArchive()
      if (this.doc !== open) return
      const all = new Map<string, Drawing>()
      for (const saved of [...disk, ...this.library]) {
        const item = repairBearingDemo(saved)
        if (all.has(item.id) && all.get(item.id)!.modified >= item.modified) continue
        try {
          const parameters = savedParameters(item)
          all.set(item.id, parameters && parameters !== item.parameters ? { ...item, parameters } : item)
        } catch {
          all.set(item.id, item)
        }
      }
      this.library = [...all.values()].sort((a, b) => b.modified - a.modified)
      const active = readMarker(KEY + '.active') || ''
      this.doc = all.get(active) || this.library[0] || open
    } catch {}
    if (launch === 'new') return this.create()
    if (launch) return this.open(launch)
    this.persist()
    this.notify()
  }
  async restore() {
    try {
      const doc = await recover(this.doc.id)
      this.show(null)
      if (!doc) return this.toast('No earlier version saved yet.')
      this.open({ ...repairBearingDemo(doc), id: uid(), modified: Date.now(), name: doc.name + ' recovered' })
      this.toast('Earlier version opened as a copy.')
    } catch {
      this.show(null)
      this.toast('Version recovery is unavailable in this browser.')
    }
  }
  async removeProject() {
    const id = this.removeId
    try {
      await forget(id)
    } catch {}
    forgetLesson(id)
    const fromHome = this.homeOpen
    this.library = this.library.filter((d) => d.id !== id)
    this.panel = null
    if (this.doc.id === id) {
      if (this.library.length) this.open(this.library[0])
      else this.create()
    } else {
      this.persist()
      this.notify()
    }
    if (fromHome) this.show('home')
  }
  private timer?: number
  private version = 0
  private listeners = new Set<() => void>()
  watch = (cb: () => void) => {
    this.listeners.add(cb)
    return () => this.listeners.delete(cb)
  }
  getVersion = () => this.version
  notify = () => {
    this.version++
    this.listeners.forEach((cb) => cb())
  }
  get fs() {
    return this.doc.features
  }
  get sel() {
    return this.fs.find((f) => f.id === this.doc.selected)
  }
  get drawing() {
    return ['rect', 'circle', 'polygon', 'regular', 'slot', 'freehand'].includes(this.tool)
  }
  get supportFace() {
    return this.fs.find((f) => f.id === this.support)
  }
  get plane() {
    if (this.tool === 'path' && this.path) return this.path.item.level
    if (this.tool === 'vertices' && this.sel) return this.sel.z
    if (this.tool === 'regions' && this.regions) return this.regions.level
    if (this.face) return this.face.level
    if (this.drawingGuide) return this.drawingGuide.level
    const f = this.supportFace
    return f ? f.z + f.h : 0
  }
  constructor() {
    try {
      const mode = localStorage.getItem(libraryId + '.penMode')
      if (mode === 'pen' || mode === 'all') this.penMode = mode
      const data = JSON.parse(localStorage.getItem(KEY) || '[]')
      if (Array.isArray(data))
        this.library = data.filter((f) => f?.features && typeof f.id === 'string').map(repairBearingDemo)
    } catch {
      this.storage = false
    }
    this.doc = this.library[0] || sample()
  }
  persist() {
    this.library = [this.doc, ...this.library.filter((l) => l.id !== this.doc.id)]
    const seq = ++this.saveSequence
    let cached = false
    try {
      const light = this.library.filter((d) => !d.features.some((f) => f.mesh))
      localStorage.setItem(KEY, JSON.stringify(light))
      cached = light.includes(this.doc)
    } catch {}
    // A large library can exceed localStorage while IndexedDB still works.
    // Remember the open design independently of the optional lightweight copy.
    writeMarker(KEY + '.active', this.doc.id)
    archive(this.doc)
      .then(() => {
        if (seq === this.saveSequence && !this.storage) {
          this.storage = true
          this.notify()
        }
      })
      .catch(() => {
        if (seq === this.saveSequence) {
          this.storage = cached
          if (!cached) this.toast('Local storage unavailable. Export a project to keep your changes.')
        }
      })
    document.title = this.doc.name + ' · PlaneToPart'
  }
  toast(s: string) {
    this.status = s
    clearTimeout(this.timer)
    this.timer = window.setTimeout(() => {
      this.status = ''
      this.notify()
    }, 2800)
    this.notify()
  }
  builderTab?: BuilderTab
  builderReference?: AlignRef
  show(p: Panel, tab?: BuilderTab) {
    if (this.panel === 'agent' && p !== 'agent') this.draftText = this.draftStarter = undefined
    if (p === 'builder' && this.builderIssue) return this.toast(this.builderIssue)
    if (p) this.clearPullWarning()
    if (this.direct?.pending && p) return this.toast('Finishing the edge…')
    if (p === 'builder') {
      // A launch shortcut or an immediate edit can open the builder before
      // the next frame. Resolve seats against the current project's solids.
      if (this.stage && this.stage.lastFs !== this.visibleFeatures) this.stage.render()
      this.builderTab = tab
      this.builderReference = this.pickedReference()
    }
    if (p && p !== 'commands') this.endDirect()
    if (p !== 'importReview') this.importReview = undefined
    if (p !== 'artwork') this.artworkReview = undefined
    if (p !== 'sceneImport') this.sceneImport = undefined
    if (p !== 'learn') {
      this.lessonResult = undefined
      this.learnTab = undefined
    }
    if (p === 'home') this.homeOpen = true
    if (!p) this.leaveHome()
    this.panel = p
    this.notify()
  }
  get builderIssue() {
    if (
      this.direct?.amount ||
      this.surface ||
      this.batch?.mode ||
      this.start ||
      this.points.length ||
      this.holes ||
      this.path ||
      this.sweep ||
      this.construction ||
      this.section ||
      this.alignment ||
      this.fitCheck ||
      this.regions ||
      this.combo ||
      this.tool === 'loft' ||
      this.tool === 'edges'
    )
      return 'Finish or cancel the current edit before opening Part builder.'
    return ''
  }
  open(doc: Drawing, blank = false) {
    this.reviewNotes = { intent: '', ask: '' }
    this.reviewOrigin = undefined
    this.handoff = undefined
    this.demo = undefined
    this.leaveHome()
    this.tutorial = bookmark(doc.id)
    this.lessonResult = undefined
    this.itemAnchor = undefined
    this.selection = undefined
    this.alignment = undefined
    this.fitCheck = undefined
    this.importReview = undefined
    this.artworkReview = undefined
    this.sceneImport = undefined
    this.seatProblems = new Map()
    this.excluded = new Set()
    this.clearFace()
    this.holes = undefined
    this.combo = undefined
    this.section = undefined
    this.edgeOverlay = undefined
    this.staged = undefined
    this.panel = null
    this.path = undefined
    this.sweep = undefined
    this.regions = undefined
    this.doc = doc
    this.past = []
    this.clearPullWarning()
    this.future = []
    this.start = undefined
    this.construction = undefined
    this.tool = blank ? 'rect' : 'select'
    this.workplane = 'xy'
    this.autoSupport = false
    this.points = []
    this.inspections = []
    this.support = ''
    this.status = ''
    if (this.compact) this.sideOpen = false
    this.persist()
    this.notify()
    this.stage?.reset(blank)
  }
  create() {
    const n = this.library.filter((d) => d.name.startsWith('Untitled')).length
    this.open(
      {
        id: uid(),
        name: 'Untitled' + (n ? ' ' + (n + 1) : ''),
        features: [],
        modified: Date.now(),
        selected: '',
      },
      true,
    )
  }
  begin() {
    this.clearPullWarning()
    this.start ??= this.doc
  }
  end(cancel = false) {
    const before = this.start
    this.start = undefined
    if (!before || before === this.doc) return
    if (cancel) {
      this.doc = before
      this.notify()
      return
    }
    this.past = [...this.past.slice(-79), before]
    this.future = []
    this.doc = { ...this.doc, modified: Date.now() }
    this.persist()
    this.notify()
  }
  update(p: Partial<Drawing>, live = false, rigid = false, keepingEdge = false) {
    if (!keepingEdge) this.endDirect()
    if (p.selected !== undefined) this.itemAnchor = undefined
    this.batch = undefined
    if (p.features || p.combines || p.selected !== undefined) {
      if (this.selection?.kind === 'face' && this.touched && p.features && p.selected === undefined)
        this.renewFace = this.selection
      if (p.selected !== undefined) this.renewFace = undefined
      this.selection = undefined
    }
    if (this.tool === 'measure') {
      this.inspections = []
      this.points = []
    }
    if (this.tool === 'regions') {
      this.tool = 'select'
      this.regions = undefined
    }
    this.begin()
    if (p.selected !== undefined && p.selected !== this.doc.selected) this.touched = undefined
    p = attachedChanges(this.doc, p)
    if (!rigid && p.features && this.tool !== 'path' && this.fs.some((f) => f.pathLink || f.curveLoop))
      p = { ...p, features: independentEdits(this.fs, p.features) }
    if (
      p.paths &&
      this.tool !== 'path' &&
      (p.features || this.fs).some((f) => f.pathLink && !p.paths?.some((s) => s.id === f.pathLink?.path))
    )
      p = {
        ...p,
        features: (p.features || this.fs).map((f) =>
          f.pathLink && !p.paths?.some((s) => s.id === f.pathLink?.path) ? { ...f, pathLink: undefined } : f,
        ),
      }
    const next = { ...this.doc, ...p }
    if (next.mechanical && p.features && !p.mechanical && p.features.length <= this.fs.length) {
      const ids = new Set(p.features.map((f) => f.id))
      next.mechanical = next.mechanical.filter((part) => part.ids.every((id) => ids.has(id)))
      if (!next.mechanical.length) delete next.mechanical
    }
    if (next.sheets && p.features && p.features.length < this.fs.length)
      next.sheets = next.sheets.filter((s) => !s.scope || next.features.some((f) => f.id === s.scope))

    if (next.parameters && (p.features || p.paths || p.parameters)) {
      const kept = reconcile(next)
      if (!p.parameters && kept !== next.parameters && !live)
        this.toast('Direct edit released a linked dimension.')
      next.parameters = kept
    }
    this.doc = next
    if (live) this.notify()
    else this.end()
  }
  undo(redo = false) {
    this.clearPullWarning()
    if (this.batch?.mode) return this.previewBatch()
    this.excluded = new Set()
    if (this.surface) return this.surface.cancel()
    if (this.sizing) return this.finishDiameter(true)
    if (this.direct?.pending || this.direct?.dragging) return this.direct.cancel()
    if (this.start) this.end(true)
    const prev = (redo ? this.future : this.past).pop()
    if (!prev) return
    ;(redo ? this.past : this.future).push(this.doc)
    this.construction = undefined
    const editing = this.tool === 'vertices' && prev.selected === this.doc.selected
    this.clearFace()
    this.holes = undefined
    this.doc = { ...prev, modified: Date.now() }
    this.panel = null
    this.points = []
    this.inspections = []
    this.regions = undefined
    if (editing && this.sel?.shape === 'polygon' && this.sel.points && !this.sel.hidden)
      this.vertex = Math.min(this.vertex, this.sel.points.length - 1)
    else this.tool = 'select'
    this.support = ''
    this.persist()
    this.notify()
  }
  whole = true
  get movingBody() {
    return this.tool === 'move' && this.whole
  }
  setScope(whole: boolean) {
    this.whole = whole
    const root = whole && resultRoot(this.doc, this.sel)
    if (root) this.doc = { ...this.doc, selected: root.id }
    this.notify()
  }
  select(id: string, fromList = false, selection?: Selection, touched?: FaceRef) {
    this.clearPullWarning()
    this.endDirect()
    this.batch = undefined
    let f = this.fs.find((a) => a.id === id)
    if (f && this.isExcluded(f)) this.excluded = new Set()
    if (this.movingBody && f) {
      const root = resultRoot(this.doc, f)
      if (fromList && root !== f) this.whole = false
      else if (root) {
        f = root
        id = root.id
      }
    }
    if (this.tool === 'vertices') this.tool = 'select'
    if (this.tool === 'regions' && f && !f.h && !f.hidden) return this.startRegions(f.id)
    if (this.tool === 'regions') {
      this.regions = undefined
      this.tool = 'select'
    }
    if (this.tool === 'combine' && this.combo && f) {
      if (this.roots.find((r) => r.id === f.body)) {
        if (!this.combo.a) this.combo.a = f.body
        else if (this.combo.a !== f.body) this.combo.b = f.body
        this.notify()
      }
      return
    }
    this.doc = { ...this.doc, selected: id }
    this.itemAnchor = fromList ? id : undefined
    this.selection = selection
    this.renewFace = undefined
    this.touched = touched
    this.face = undefined
    this.support = ''
    this.autoSupport = false
    if (this.drawing || this.tool === 'measure' || !id) this.tool = 'select'
    this.points = []
    this.inspections = []
    if ((f?.shell || f?.draft) && this.tool === 'revolve') this.tool = 'select'
    if (f?.draft && ['fillet', 'chamfer'].includes(this.tool)) this.tool = 'select'
    if ((f?.mesh || f?.drill) && ['extrude', 'revolve', 'fillet', 'chamfer'].includes(this.tool))
      this.tool = 'select'
    const teachingExtrude =
      this.watchTask ||
      (this.tutorial?.id === this.doc.id && !this.tutorial.paused && isV8Step(this.tutorial.task))
    if (f?.h === 0 && this.tool === 'select' && !teachingExtrude) this.tool = 'extrude'
    if (fromList && this.compact) this.sideOpen = false
    if ((this.tool === 'chamfer' || this.tool === 'fillet') && f && f?.h > 0) this.finishTool(this.tool)
    this.notify()
  }
  finishTool(tool: 'chamfer' | 'fillet') {
    const f = this.sel
    if (!f || f.mesh || f.draft || f.h <= 0 || f.revolve || f.shape === 'polygon' || f.op === 'cut') return
    if (f.size > 0 && tool === f.finish) return
    this.edit({ finish: tool, size: f.size || Math.min(2, maxSize(f)) })
  }
  use(t: Tool): void {
    this.clearPullWarning()
    this.alignment = undefined
    this.fitCheck = undefined
    if (t === 'construction') {
      if (this.direct?.pending) return this.toast('Finishing the edge…')
      return this.createPlane()
    }
    this.construction = undefined
    if (this.batch && this.batch.ids.length > 1 && t === 'combine') return this.previewBatch('cut')
    if (this.batch && this.batch.ids.length > 1 && t === 'move') {
      if (this.batch.mode) this.previewBatch()
      return this.show('transform')
    }
    this.batch = undefined
    if (t === 'combine' && this.excluded.size) this.exitIsolation()
    if (this.direct && (t === 'fillet' || t === 'chamfer')) {
      this.direct.choose(t)
      return
    }
    if (this.direct?.pending) return this.toast('Finishing the edge…')
    this.endDirect()
    const wasPath = this.tool === 'path'
    // A spline that is still being drawn is kept.
    if (wasPath) this.path?.finish()
    // Picked areas are what Extrude means here, whichever button says it.
    if (t === 'extrude' && wasPath && this.path) {
      const item = this.path.item
      if (!this.pullSketch(item)) this.usePathRegions(item)
      return
    }
    if (t === 'extrude' && this.tool === 'regions' && this.regions)
      return this.regions.picked.size ? this.applyRegions() : this.toast('Tap an area first.')
    const linked = wasPath && this.fs.some((f) => f.h > 0 && f.pathLink?.path === this.path?.item.id)
    this.panel = null
    this.points = []
    this.inspections = []
    this.status = ''
    if (
      this.selection?.kind === 'face' &&
      !this.selectedFace &&
      ['rect', 'circle', 'polygon', 'regular', 'slot', 'freehand', 'path', 'holes'].includes(t)
    ) {
      return this.toast('Choose a flat sketch face or clear the selection to draw on a plane.')
    }
    if (t === 'holes' || (t === 'extrude' && this.sel?.drill)) return this.startHoles()
    if (t === 'revolve' && this.sel?.drill) return this.toast('Select a sketch to revolve.')
    if (t === 'path') return this.openPath()
    this.path = undefined
    if (t !== 'sweep') this.sweep = undefined
    if (t === 'loft' && !canLoft(this.sel))
      return this.toast('Select a rectangle, circle, small polygon or an existing loft.')
    if (t === 'section') {
      if (!this.stage?.meshes.length) return this.toast('Show a solid to inspect a section.')
      this.section = sectionView(this.stage.meshes)
      this.stage.orient('home')
    } else this.section = undefined
    this.staged = undefined
    this.edgeOverlay = undefined
    if (t !== 'edges') this.edgeRequest = undefined
    this.loftGuide = undefined
    if (t === 'loft' || t === 'sweep') this.stage?.orient('home')
    if (t === 'regions') {
      if (!this.fs.some((f) => !f.hidden && !f.h)) {
        const item = this.doc.paths?.find((p) => !p.hidden)
        if (item) return this.usePathRegions(item)
      }
      return this.startRegions()
    }
    if (t === 'vertices') {
      const poly = this.sel
      if (poly?.outlines) return this.toast('Text and shapes with several outlines are edited in their sketch.')
      if (
        !poly?.points ||
        poly.shape !== 'polygon' ||
        poly.pattern ||
        poly.hidden ||
        this.fs.some((a) => a.id === poly.body && a.hidden)
      )
        return this.toast('Select a visible polygon to edit its corners.')
      this.clearFace()
      this.face = faceOf(this.fs, poly.on, poly.plane)
      this.tool = 'vertices'
      this.vertex = 0
      this.pointMode = 'point'
      this.support = ''
      this.workplane = poly.plane || 'xy'
      this.combo = undefined
      this.regions = undefined
      if (this.compact) this.sideOpen = false
      this.stage?.workView()
      this.notify()
      return
    }
    const wasCombining = this.tool === 'combine'
    const wasDrawing = this.inPlane
    this.holes = undefined
    const wasSketch = this.drawing
    const f = this.sel
    if ((f?.shell || f?.draft) && this.tool === 'revolve') this.tool = 'select'
    if (
      f &&
      f.h &&
      (this.selectedBody || f.mesh || f.draft || f.revolve || f.op === 'cut' || f.shape === 'polygon') &&
      (t === 'fillet' || t === 'chamfer')
    )
      return this.pickEdges({ mode: t })
    if (f?.mesh && ['extrude', 'revolve', 'fillet', 'chamfer'].includes(t)) {
      this.toast('Use sketch tools on a new profile, then combine it with this imported solid.')
      return
    }
    if (t === 'revolve' && f?.draft) return this.toast('Set Draft angle to zero before revolving this profile.')
    if (t === 'revolve' && f?.shell) {
      this.toast('Remove the shell before revolving this profile.')
      return
    }
    if (t === 'extrude' && f?.revolve) {
      this.toast('Use Revolve to return this body to a sketch.')
      return
    }
    if (t === 'extrude' && f?.h === 0 && wasDrawing === false) this.stage?.tiltFromTop()
    if ((t === 'fillet' || t === 'chamfer') && f) {
      if (f.revolve || f.shape === 'polygon') {
        this.toast('Choose a rectangular or circular feature.')
        return
      }
      if (!f.h) {
        this.toast('Extrude the sketch before finishing its edges.')
        return
      }
      if (f.op === 'cut') {
        this.toast('Select a solid to finish its outer edges.')
        return
      }
      this.finishTool(t)
    }
    if (t === 'move') {
      const root = resultRoot(this.doc, f)
      this.whole = !f || f.op === 'new'
      if (root && this.whole) this.doc = { ...this.doc, selected: root.id }
    }
    if (t === 'combine') {
      const first = this.selectedBody?.mesh.id
      if (!this.compact) this.sideOpen = true
      const roots = operands(this.doc)
      this.combo = {
        id: uid(),
        a: first || roots[0]?.id || '',
        b: roots.length === 2 ? roots.find((r) => r.id !== (first || roots[0].id))!.id : '',
        op: 'cut',
        hidden: false,
      }
      this.preview = true
    } else this.combo = undefined
    this.regions = undefined
    this.tool = t
    this.selection = undefined
    if (this.compact) this.sideOpen = false
    if (this.drawing) {
      if (!wasSketch) {
        const candidate = f?.support && !f.h ? this.fs.find((a) => a.id === f.support) : f
        const face = !wasCombining && this.canSupport(candidate) ? candidate : undefined
        const touched = faceOf(this.fs, f && !f.h ? f.on : this.touched)
        this.face =
          !wasCombining && f && this.canDrawOn(touched) && (!f.h ? !!f.on : touched!.of.split('~')[0] === f.id)
            ? touched
            : undefined
        if (!this.face && face) this.face = faceOf(this.fs, { of: face.id, key: 'top' })
        this.touched = undefined
        this.support = this.face ? '' : face?.id || ''
        if (this.face) this.workplane = this.face.plane
        else if (face) this.workplane = face.plane || 'xy'
        this.autoSupport = !f && !wasCombining
      }
      // A tutorial can frame a particular face (including a recessed floor),
      // but the user has to choose the sketch tool and place both points.
      const profile = this.watchSketch
      if (profile && t === profile.shape) {
        const support = profile.from && watchPart(profile.from, this.doc)
        this.activeGuide = ''
        this.autoSupport = false
        this.support = ''
        this.face = support
          ? faceOf(this.fs, { of: support.id, key: profile.bottom ? 'bottom' : 'top' })
          : undefined
        this.workplane = profile.plane ?? 'xy'
        this.keepDrawing = false
      }
      this.stage?.workView()
    } else {
      this.clearFace()
      if (wasDrawing && (!wasPath || linked)) this.stage?.orient('home')
    }
    this.notify()
  }
  addProfile(s: Shape) {
    if (s.points && !validLoop(s.points)) {
      this.toast('Draw a closed outline without crossing edges.')
      return
    }
    this.sketch(s.x, s.y, s.w, s.d, s.points, s)
  }
  sketch(x: number, y: number, w: number, d: number, points?: [number, number][], preset?: Shape) {
    if (!this.drawing || w < 0.1 || d < 0.1) return
    if (this.fs.length >= 500) return this.toast('This project already contains 500 items.')
    const id = uid(),
      shape = preset?.shape ?? (this.tool as Profile),
      face = this.face,
      sup = face ? this.fs.find((a) => a.id === face.of.split('~')[0]) : this.supportFace
    const n = this.fs.filter((f) => f.shape === shape).length + 1
    const f = constrain({
      ...base,
      id,
      shape,
      plane: this.workplane,
      points,
      ...(sup ? targetFor(this.doc, sup) : { body: id }),
      op: sup ? 'join' : 'new',
      support: sup?.id,
      on: face && reference(face),
      name:
        (this.tool === 'slot'
          ? 'Slot '
          : shape === 'rect'
            ? 'Rectangle '
            : shape === 'polygon'
              ? 'Polygon '
              : 'Circle ') + n,
      x,
      y,
      z: this.plane,
      w,
      d,
      radius: preset?.radius || 0,
      rotation: preset?.rotation || 0,
      h: 0,
      size: 0,
      rim: 'top',
    })
    const profile = this.watchSketch
    const guidedSketch = profile && profile.shape === shape
    if (guidedSketch) {
      // Name and initial swatch help identify a learner's work in Items.
      // All dimensions, cuts, edge treatments and copies come from the tools.
      f.name = profile.name
      f.color = this.watchTask === 'watch-outline' ? '#d79b78' : profile.color
    }
    if (!this.keepDrawing) this.tool = guidedSketch ? 'select' : 'extrude'
    f.equalSides = f.shape === 'rect' && f.w === f.d
    if (!this.keepDrawing) {
      this.clearFace()
    }
    this.update({ features: [...this.fs, f], selected: id })
    if (!this.keepDrawing) this.stage?.reveal(f)
  }
  edit(p: Partial<Feature>, live = false, id = this.doc.selected) {
    this.endDirect()
    const f = this.fs.find((a) => a.id === id)
    if (!f) return
    // A name or color edit must not recalculate dependent sketches or change
    // face identities. Keep the same undo and persistence path as model edits.
    if (Object.keys(p).every((k) => k === 'color' || k === 'name')) {
      this.batch = undefined
      this.begin()
      this.doc = { ...this.doc, features: this.fs.map((a) => (a === f ? { ...a, ...p } : a)) }
      if (live) this.notify()
      else this.end()
      return
    }
    if (
      this.movingBody &&
      f.op === 'new' &&
      f.h &&
      !f.hidden &&
      Object.keys(p).every((k) => ['x', 'y', 'z', 'rotation'].includes(k))
    ) {
      const source = (live && this.start) || this.doc
      const original = source.features.find((a) => a.id === id)!
      try {
        const changes = transformBodies(source, [original], {
          by: [
            (p.x ?? original.x) - original.x,
            (p.y ?? original.y) - original.y,
            (p.z ?? original.z) - original.z,
          ],
          angle: (p.rotation ?? original.rotation) - original.rotation,
          plane: original.plane,
        })
        this.update(changes, live, true)
      } catch (e) {
        this.toast((e as Error).message)
      }
      return
    }
    const children = this.fs.filter((a) => a !== f && (a.support === f.id || a.body === f.id))
    // What stands on a body goes along when it turns. What stands on a detail of it only follows its level.
    if (p.plane !== undefined && p.plane !== (f.plane || 'xy') && f.op !== 'new' && children.length)
      return this.toast('Detach what stands on this feature before changing its plane.')
    if (p.through && f.op === 'cut' && !f.h) p = { ...p, h: this.fs.find((a) => a.id === f.body)?.h || 10 }
    if (f.mesh && ['w', 'd', 'h', 'radius', 'plane', 'revolve', 'size'].some((k) => k in p)) return
    if (this.tool === 'vertices' && ('hidden' in p || 'plane' in p)) this.tool = 'select'
    // Placed by hand it no longer belongs to the face.
    if ((('z' in p && p.z !== f.z) || ('plane' in p && p.plane !== f.plane)) && !('on' in p) && f.on)
      p = { ...p, on: undefined, support: undefined }
    let features = modify(this.fs, id, p)
    if (f.drill) {
      const error = checkDrill(features.find((a) => a.id === id)!)
      if (error) return this.toast(error)
    }
    let combines = this.doc.combines
    if (('h' in p || 'symmetric' in p) && combines) {
      const targets = new Set([id])
      const edited = features.find((a) => a.id === id)!
      for (const c of [...combines].reverse()) {
        if (c.syncHeight && !c.hidden && targets.has(c.a)) {
          const b = features.find((a) => a.id === c.b)
          features = modify(features, c.b, {
            h: edited.h,
            ...('symmetric' in p && b && canCenter(b) ? { symmetric: edited.symmetric } : {}),
          })
          targets.add(c.b)
        }
      }
      combines = combines.map((c) => (c.b === id ? { ...c, syncHeight: false } : c))
    }
    const clamped = features.some(
      (a, i) => a.h && a.draft !== this.fs[i].draft && this.fs[i].draft && !(a.id === id && 'draft' in p),
    )
    if (clamped) return this.toast('Reduce the draft angle first to keep a valid top face.')
    this.update({ features, combines }, live)
  }
  pull(f: Feature, signed: number, live = true) {
    if (!f.support || !['cut', 'join'].includes(f.op)) return this.edit({ h: Math.max(0, signed) }, live, f.id)
    const face = f.z + (f.op === 'cut' ? f.h : 0)
    const amount = round(Math.max(-10000, Math.min(10000, signed)))
    const on = faceOf(this.fs, f.on, f.plane)
    if (on) {
      const mm = Math.sign(amount) * Math.max(0.1, Math.abs(amount))
      const p = amount ? pullFrom(on, mm) : { h: 0, z: on.level, op: f.op }
      return this.edit({ ...p, on: f.on, through: false, size: p.op === 'cut' ? 0 : f.size }, live, f.id)
    }
    const cutting = amount < 0 || (amount === 0 && f.op === 'cut')
    const h = amount === 0 ? 0 : Math.max(0.1, Math.abs(amount))
    this.edit(
      {
        h,
        z: cutting ? face - h : face,
        op: cutting ? 'cut' : 'join',
        through: false,
        size: cutting ? 0 : f.size,
      },
      live,
      f.id,
    )
  }
  finishPull() {
    const f = this.sel
    if (!f?.support || f.op !== 'cut' || !f.h) return
    // A typed depth stays finite. Only a complete drag across the body is inferred.
    if (spansBody(this.doc, f)) {
      this.edit({ through: true }, true)
      this.tool = 'extrude'
      this.toast('Through all · This hole follows changes in thickness.')
    }
  }
  extrusion(op: Feature['op'] | 'through') {
    const f = this.sel
    if (!f) return
    if (op === 'through') {
      const face = f.z + (f.op === 'cut' ? f.h : 0)
      const h = f.h || this.fs.find((a) => a.id === f.body)?.h || 10
      const on = faceOf(this.fs, f.on, f.plane)
      this.edit({ op: 'cut', through: true, size: 0, h, z: on ? pullFrom(on, -h).z : face - h, on: f.on })
    } else if (op === 'cut' && f.through) this.edit({ through: false })
    else this.changeOp(op)
  }
  amount(n: number) {
    const f = this.sel
    if (!f) return
    if (this.diameter) return this.sizeDiameter(this.diameter, n)
    if (this.grabbed) return this.pushFace(this.grabbed, n)
    if (this.tool === 'chamfer' || this.tool === 'fillet') return this.edit({ size: n })
    if (n < 0 && f.support) return this.pull(f, n, false)
    if (f.through) return this.edit({ h: n, through: false })
    this.edit({ h: n })
  }
  changeOp(op: Feature['op'], target?: string) {
    const f = this.sel
    if (!f) return
    if (f.drill) return this.startHoles()
    if (f.op === 'new' && op !== 'new' && this.doc.combines?.some((c) => c.a === f.id || c.b === f.id))
      return this.toast('Remove this body from Combine first.')
    if ((f.draft || f.symmetric) && op !== 'new') return this.toast('Use Combine to preserve this extrusion.')
    if (f.shell && op !== 'new') return this.toast('Use Combine to keep the shell geometry.')
    if (f.op === 'new' && this.fs.some((a) => a !== f && a.body === f.id))
      return this.toast('Change the child features first.')
    const others = this.fs.filter((a) => a.id !== f.id)
    const root =
      others.find((a) => a.op === 'new' && !a.hidden && a.h && a.id === (target || f.body)) ||
      others.find((a) => a.op === 'new' && !a.hidden && a.h)
    if (op !== 'new' && !root) return this.toast('Add a second solid first.')
    const on = op === 'cut' || op === 'join' ? faceOf(this.fs, f.on, f.plane) : undefined
    const z = on
      ? pullFrom(on, op === 'cut' ? -f.h : f.h).z
      : f.support
        ? f.z + (f.op === 'cut' ? f.h : 0) - (op === 'cut' ? f.h : 0)
        : f.z
    const replacement = {
      ...f,
      z: round(z),
      op,
      through: op === 'cut' ? f.through : false,
      body: op === 'new' ? f.id : target ? resultOf(this.doc, root!).body : root!.id,
      support: op === 'new' || target ? undefined : f.support,
      on: op === 'new' || target ? undefined : f.on,
      after: op === 'new' ? undefined : target ? resultOf(this.doc, root!).after : f.after,
    }
    if (this.fs.some((a) => a.support === f.id) && replacement.body !== f.body)
      return this.toast('Detach the supported items first.')
    const same = f.body === replacement.body
    this.update({ features: same ? modify(this.fs, f.id, replacement) : [...others, replacement] })
  }
  duplicate() {
    const f = this.sel
    if (!f) return
    const visible = resultRoot(this.doc, f)
    if (visible === f && (this.tool !== 'move' || this.whole)) {
      try {
        const m = this.stage?.meshes.find((a) => a.id === f.id)
        const width = m ? boundingBox(m.positions).size[0] : f.w
        const keepBody = !!this.selectedBody
        const copy = transformBodies(this.doc, [f], { copy: true, by: [round(width + 5), 0, 0] })
        this.panel = null
        this.tool = 'select'
        this.clearFace()
        this.update(copy, false, true)
        this.stage?.fit()
        if (keepBody && this.stage) {
          // The next frame builds the copy's geometry before its selection.
          const created = this.doc
          requestAnimationFrame(() => {
            if (this.doc !== created || this.tool !== 'select' || this.start) return
            const mesh = this.stage?.meshes.find((m) => m.id === created.selected)
            if (mesh) this.selectBody(mesh)
          })
        }
      } catch (e) {
        this.toast((e as Error).message)
      }
      return
    }
    const id = uid()
    const items = f.op === 'new' ? this.fs.filter((a) => a.body === f.id && !a.after) : [f]
    if (this.fs.length + items.length > 500)
      return this.toast('This copy would exceed the 500 item project limit.')
    const ids = new Map(items.map((a) => [a.id, a.id === f.id ? id : uid()]))
    const cloned = copies(items, f, ids, f.w + 5)
    this.panel = null
    this.tool = 'select'
    this.update({ features: [...this.fs, ...cloned], selected: id })
    this.stage?.fit()
  }
  remove() {
    const id = this.doc.selected
    if (!id) return
    const deletion = this.selectedBody && this.sel ? removeResult(this.doc, this.sel) : undefined
    this.panel = null
    this.tool = 'select'
    this.clearFace()
    if (deletion) return this.update(deletion)
    this.update({
      selected: '',
      combines: this.doc.combines?.filter((c) => c.a !== id && c.b !== id),
      features: this.fs
        .filter((f) => f.id !== id && f.body !== id)
        .map((f) => (f.support === id ? { ...f, support: undefined, on: undefined } : f)),
    })
  }
}
export const ed = new Editor()
