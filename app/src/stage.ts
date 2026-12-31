import { guidedTargets, overlayShapes, dialOf } from './tutorialPart.ts'
import { closedAreas } from './sketchAreas.ts'
import type { WireSketch } from './pathTypes.ts'
import { alignFace, alignRim, nativeReference, setReference, type AlignRef } from './alignFaces.ts'
import { move as moveAligned } from './planes.ts'
import { markFit } from './fitPreview'
import { assessPlane, fromFace, type PlaneGuide } from './construction.ts'
import { throughSeats, seatMessage } from './drillCheck.ts'
import type { FaceEdit } from './faceEdit.ts'
import type { DiameterGrip } from './diameter.ts'
import { edgeSeed, nearestVisible, type EdgeSeed } from './edgePick.ts'
import type { DirectEdge } from './directEdge.ts'
import { faceSelection, containsTriangle, refreshFace, type Selection } from './selection'
import { draftCap } from './extrusion.ts'
import { angleAt, comparePicks, pickEdge, pickPatch, type Inspection } from './inspect'
import { resultRoot, resultGroup } from './transform'
import { placeCenter, drillPoints, aimCircle } from './holes'
import { resultOf } from './timeline.ts'
import { pathOverlay } from './pathOverlay'
import { places } from './sketch.ts'
import { outlinesOf } from './profileOutlines.ts'
import { inRing } from './outlines.ts'
import { withoutText } from './lettering.ts'
import { boundsOf } from './sketchTools'
import { faceAt, faceOf, faceSize, facing, reference, sizeAfter, type Face } from './faces.ts'
import { watchPull } from './pullRelease.ts'
import { frameOf, isMain, toPlane, toWorld, viewOf } from './planes.ts'
import {
  angleOf,
  featureCurves,
  snap as findSnap,
  regularPolygon,
  slot,
  toShape,
  recognize,
  type Pt,
  type Snap,
  type Curve,
} from './sketchTools'
import * as T from 'three'
import { vertices } from './profileEdit'
import { regionAt } from './regions'
import { ed } from './store'
import { type Feature, type Plane, type SolidMesh, round, clamp, expand, offsets } from './model'
import { markFace, planeSign } from './section'
import { buildSolids } from './kernel'
import { gridMaterial, shadowMaterial, surface } from './shaders'

const { sin, cos, PI } = Math,
  v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const CAMERA: Record<string, number[]> = {
  home: [0.61, 0.631],
  top: [0, PI / 2],
  front: [0, 0],
  right: [PI / 2, 0],
  left: [-PI / 2, 0],
  back: [PI, 0],
  bottom: [0, -PI / 2],
  // Home, seen from where the back, the left side or the underside shows.
  homeBack: [0.61 + PI, 0.631],
  homeLeft: [0.61 - PI / 2, 0.631],
  homeUnder: [0.61, -0.631],
}
type GuideControl = { field: 'dz' | 'angle'; at: T.Vector2; gain: T.Vector2; start: number }
type AlignControl = { at: T.Vector2; gain: T.Vector2; start: number }
type Gesture = {
  profile?: { item: WireSketch; at: Pt }
  profileAxis?: T.Vector2
  offsetControl?: AlignControl
  guideControl?: GuideControl
  batchPick?: boolean
  facePress?: FaceEdit
  diameter?: DiameterGrip
  edge?: EdgeSeed
  control?: DirectEdge
  additive?: boolean
  type: string
  axis?: string
  arrow?: boolean
  blocked?: boolean
  navigation?: boolean
  from: T.Vector2
  prev: T.Vector2
  hit?: T.Intersection
  feature?: Feature
  dragged: boolean
  holeIndex?: number
  boltIndex?: number
  holeAt?: Pt
  grip?: { face: Face; fs: Feature[] }
}
function world(p: T.Vector3, plane?: Plane) {
  return !plane || plane === 'xy' ? p : v(...toWorld(plane, [p.x, p.y, p.z]))
}
function local(p: T.Vector3, plane?: Plane) {
  return !plane || plane === 'xy' ? p : v(...toPlane(plane, [p.x, p.y, p.z]))
}
export function outline(f: Feature, inset = 0) {
  const w = f.w / 2 - inset,
    d = f.d / 2 - inset
  const a = (f.rotation * PI) / 180
  const shape = new T.Shape()
  if (f.shape === 'circle') shape.absarc(0, 0, w, 0, PI * 2, false)
  else if (f.shape === 'polygon')
    shape.setFromPoints(f.points!.map(([x, y]) => new T.Vector2(x * f.w, y * f.d)))
  else {
    const r = Math.max(0, f.radius - inset)
    shape.moveTo(-w + r, -d)
    shape.lineTo(w - r, -d)
    if (r) shape.absarc(w - r, -d + r, r, -PI / 2, 0, false)
    shape.lineTo(w, d - r)
    if (r) shape.absarc(w - r, d - r, r, 0, PI / 2, false)
    shape.lineTo(-w + r, d)
    if (r) shape.absarc(-w + r, d - r, r, PI / 2, PI, false)
    shape.lineTo(-w, -d + r)
    if (r) shape.absarc(-w + r, -d + r, r, PI, PI * 1.5, false)
  }
  const points = shape.getPoints(64)
  return points.map((p) => v(f.x + p.x * cos(a) - p.y * sin(a), f.y + p.x * sin(a) + p.y * cos(a), f.z))
}
/** The same for every outline of a feature that has several. */
function outlines(f: Feature): { hole: boolean; points: T.Vector3[] }[] {
  if (!f.outlines) return [{ hole: false, points: outline(f) }]
  return outlinesOf(f).map(({ kind, points }) => ({
    hole: kind === 'hole',
    points: outline({ ...f, points, outlines: undefined }),
  }))
}
function dispose(g: T.Group) {
  for (const c of g.children as T.Mesh<T.BufferGeometry, T.Material>[]) {
    c.geometry.dispose()
    c.material.dispose()
  }
  g.clear()
}
export class Stage {
  renderer: T.WebGLRenderer
  scene = new T.Scene()
  cam = new T.OrthographicCamera()
  depth = new T.WebGLRenderTarget(1, 1, { depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType) })
  plain = new T.MeshBasicMaterial()
  grid = new T.Mesh(new T.PlaneGeometry(1, 1), gridMaterial())
  fitMarkers = new T.Group()
  private displayedFit?: typeof ed.fitCheck
  solids = new T.Group()
  others = new T.Group()
  ray = new T.Raycaster()
  target = v()
  az = 0.61
  el = 0.631
  scale = 1
  baseline = 1
  width = 1
  height = 1
  size = new T.Vector2()
  meshes: SolidMesh[] = []
  canvas: HTMLCanvasElement
  layer: SVGSVGElement
  private drawn = ''
  gizmo: HTMLElement
  cube: HTMLElement
  handles: SVGSVGElement
  penId?: number
  pointers = new Map<number, T.Vector2>()
  private alignControl?: AlignControl
  private planeControl?: GuideControl
  gesture?: Gesture
  private pullWatch?: { event: PointerEvent; dispose: () => void }
  startPoint?: T.Vector3
  cursor?: T.Vector3
  pending?: number
  lastTool = ''
  lastFs?: Feature[]
  marked?: Inspection[]
  private painted?: Selection
  private edgeGrip: HTMLElement
  private surfaceGrip: HTMLElement
  private hoveredEdge?: EdgeSeed
  private edgeTap?: { device: string; when: number; point: T.Vector2 }
  private lastTap?: { when: number; at: T.Vector2; device: string; selection?: Selection }
  lastKey = ''
  lastId = ''
  motion = 0
  drawShift = false
  refresh = () => {
    if (!this.pending)
      this.pending = requestAnimationFrame(() => {
        this.pending = undefined
        this.render()
      })
  }
  constructor(root: HTMLElement) {
    this.canvas = root.querySelector('canvas')!
    this.layer = root.querySelector('#guides')!
    this.gizmo = root.querySelector('#gizmo')!
    this.surfaceGrip = root.querySelector('#surface-grip')!
    this.surfaceGrip.onpointerdown = (e) => this.down(e, false, false, true)
    this.edgeGrip = root.querySelector('#edge-grip')!
    this.edgeGrip.onpointerdown = (e) => this.down(e, false, true)
    this.cube = root.querySelector('#cube')!
    this.handles = root.querySelector('#handles')!
    this.handles.onpointerdown = (e) => {
      const axis = (e.target as Element).closest<SVGGElement>('[data-axis]')?.dataset.axis
      if (axis) {
        this.down(e, true)
        if (this.gesture && this.pointers.has(e.pointerId)) {
          this.gesture.type = 'axis'
          this.gesture.axis = axis
        }
      }
    }
    this.renderer = new T.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    this.grid.renderOrder = -10
    this.scene.add(this.grid, this.solids, this.others, this.fitMarkers)
    this.canvas.oncontextmenu = (e) => e.preventDefault()
    this.canvas.onpointerdown = (e) => this.down(e)
    this.canvas.onpointermove = (e) => this.move(e)
    this.canvas.onpointerleave = () => this.clearHover()
    this.canvas.onpointerup = (e) => this.up(e)
    this.canvas.onpointercancel = (e) => this.up(e, true)
    this.canvas.onlostpointercapture = (e) => {
      if (this.pointers.has(e.pointerId) && this.pullWatch?.event.pointerId !== e.pointerId) this.up(e, true)
    }
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        this.clearHover()
        if (e.shiftKey) this.pan(-e.deltaX || -e.deltaY, 0)
        else
          this.zoom(
            Math.exp(-clamp(e.deltaY * (e.deltaMode ? 16 : 1), -250, 250) * (e.ctrlKey ? 0.009 : 0.002)),
            this.point(e),
          )
      },
      { passive: false },
    )
    // Without this, Chrome takes a fast orbit for a fling and drops the click of the next tap,
    // so the first button pressed after it would do nothing.
    this.canvas.addEventListener(
      'touchmove',
      (e) => {
        if (e.cancelable) e.preventDefault()
      },
      { passive: false },
    )
    // Pointer-up has already committed a canvas tap. The sketch can hide
    // its targets and move Home (or a tool) under that same coordinate
    // before the compatibility click arrives on touch browsers.
    this.canvas.addEventListener(
      'touchend',
      (e) => {
        if (e.cancelable) e.preventDefault()
      },
      { passive: false },
    )
    const arrow = this.gizmo.querySelector<HTMLElement>('.arrow')!
    arrow.onpointerdown = (e) => this.down(e, true)
    // On WebKit a stationary touch can end on the original SVG, even
    // after setPointerCapture(canvas). Handle both possible destinations.
    // Canvas and controls are siblings, and up() consumes each ID once.
    for (const control of [arrow, this.handles, this.edgeGrip, this.surfaceGrip]) {
      control.onpointermove = (e: PointerEvent) => {
        if (this.pointers.has(e.pointerId)) this.move(e)
      }
      control.onpointerup = (e: PointerEvent) => this.up(e)
      control.onpointercancel = (e: PointerEvent) => this.up(e, true)
    }
    this.cube.onclick = (e) => {
      if (ed.holes && !ed.holes.orbit) return
      if (ed.inPlane && !ed.path) ed.use('select')
      const face = (e.target as Element).closest<HTMLElement>('[data-face]')?.dataset.face
      this.orient(face || 'home')
    }
    new ResizeObserver(() => this.resize()).observe(root)
    this.resize()
    ed.watch(this.refresh)
    ed.stage = this
    this.reset(false)
  }
  resize() {
    this.clearHover()
    const w = this.canvas.clientWidth,
      h = this.canvas.clientHeight
    if (!w || !h) return
    this.width = w
    this.height = h
    this.renderer.setSize(w, h, false)
    this.renderer.getDrawingBufferSize(this.size)
    this.depth.setSize(this.size.x, this.size.y)
    this.scale *= this.defaultScale / this.baseline
    this.baseline = this.defaultScale
    if (ed.alignment && !this.gesture) this.fit()
    this.refresh()
  }
  get defaultScale() {
    const lesson = ed.tutorial
    if (ed.compact && ed.path && lesson?.id === ed.doc.id && !lesson.paused) {
      // Leave room between the numbered targets on compact touchscreens. The
      // normal baseline is restored automatically when the sketch panel closes.
      if (lesson.task === 'ring') return Math.min(this.width / 76, this.height / 55)
      if (lesson.task === 'text') return Math.min(this.width / 108, this.height / 58)
      if (lesson.task === 'close') return Math.min(this.width / 136, this.height / 72)
      if (lesson.task === 'route') return Math.min(this.width / 84, this.height / 44)
    }
    return Math.min(this.width / (ed.compact ? 162 : 212), this.height / (ed.compact ? 169 : 155))
  }
  reset(blank = false) {
    this.motion++
    ;[this.az, this.el] = CAMERA[blank ? 'top' : 'home']
    this.target.set(0, 0, blank ? 0 : 11)
    this.scale = this.defaultScale
    ed.view = 100
    this.startPoint = this.cursor = undefined
    if ((ed.fs.length || ed.doc.paths?.length) && !ed.fs.some((f) => f.id === 'plate')) this.fit()
    this.refresh()
  }
  workView() {
    this.startPoint = this.cursor = undefined
    const lesson = ed.tutorial
    const profile = ed.watchSketch
    if (profile && ed.tool === profile.shape && ed.workplane === (profile.plane ?? 'xy')) {
      // Leave room for the sketch tray and keep small targets far enough apart.
      this.motion++
      ;[this.az, this.el] = this.flat()
      const inset = ed.compact ? Math.min(116, this.height * 0.42) : 0
      const width = Math.max(140, this.width - (ed.compact ? 0 : 92))
      const available = Math.min(width, this.height - inset)
      const span = Math.max(profile.w, profile.d)
      const scale = profile.shape === 'circle' && span < 10 ? Math.max(1.7, Math.min(3.6, available / 96)) : 1.7
      this.scale = available / (span * scale)
      const y = profile.y - inset / (2 * this.scale)
      if (profile.plane === 'yz') this.target.set(ed.plane, profile.x, y)
      else this.target.set(profile.x, y, ed.plane)
      this.setZoom()
      this.refresh()
      return
    }
    // A marker should already be at its final screen position when the
    // learner taps it. Never animate the target away under their finger.
    const guided = lesson?.id === ed.doc.id && !lesson.paused
    if (guided && (lesson.task === 'tray-left' || lesson.task === 'spacer-shoulder')) {
      this.motion++
      ;[this.az, this.el] = this.flat()
      this.refresh()
      return
    }
    if (ed.path && guided && lesson.task === 'route') {
      // The last two points lie 20 mm beyond the back of the housing.
      // Frame the future route as well as the solid before the Path tray opens.
      // Relative zoom survives its resize with and without camera animation.
      this.scale = this.baseline * (ed.compact ? 1 : 1.17)
      this.orient(this.flat(), ed.compact ? v(32, 43, 14) : v(0, 10, 14))
      this.setZoom()
    } else this.orient(this.flat(), ed.drawingGuide ? v(...ed.drawingGuide.anchor) : undefined)
  }
  /** The view straight onto what is being drawn on. */
  flat() {
    return viewOf(ed.workplane, facing(ed.face, ed.workplane)?.side)
  }
  fit() {
    this.clearHover()
    const box = new T.Box3()
    for (const f of expand(ed.visibleFeatures)) {
      if (f.hidden || ed.isExcluded(f) || f.op === 'cut' || ed.fs.some((a) => a.id === f.body && a.hidden))
        continue
      if (f.revolve) {
        const r = f.w + f.revolve.offset
        for (const t of [-1, 1])
          box.expandByPoint(world(v(f.x + f.w / 2 - r + t * r, f.y + (t * f.d) / 2, f.z + t * r), f.plane))
      } else
        for (const p of outlines((f.draft || 0) < 0 ? draftCap(f) : f).flatMap((o) => o.points)) {
          box.expandByPoint(world(p, f.plane))
          box.expandByPoint(world(p.clone().add(v(0, 0, f.h)), f.plane))
        }
    }
    if (!['loft', 'edges', 'sweep', 'section'].includes(ed.tool))
      for (const s of ed.doc.paths || []) {
        if ((s.hidden && ed.path?.item.id !== s.id) || !s.curves.length) continue
        const preview = ed.path?.item.id === s.id ? ed.path.previewRepeat : undefined
        const [a, b, c, d] = boundsOf(preview ? [...s.curves, ...preview.copies] : s.curves)
        if (preview?.center) box.expandByPoint(world(v(...preview.center, s.level), s.plane))
        for (const x of [a, c]) for (const y of [b, d]) box.expandByPoint(world(v(x, y, s.level), s.plane))
      }
    const lesson = ed.tutorial
    if (ed.path && lesson?.id === ed.doc.id && !lesson.paused && lesson.task === 'route') {
      // Fit sketch should also retain the as-yet-undrawn tangent and endpoint.
      for (const [x, y] of guidedTargets('route', ed.doc, 'path', 0, false)) box.expandByPoint(v(x, y, 14))
    }
    if (ed.section?.split) {
      const v = ed.section,
        s = ed.section.split
      box.min.fromArray(v.bounds.min)
      box.max.fromArray(v.bounds.max)
      if (s.both) {
        const half = (s.gap || (s.spread ? v.bounds.diagonal * 0.17 : 0)) / 2
        box.min.setComponent(v.axis, v.bounds.min[v.axis] - half)
        box.max.setComponent(v.axis, v.bounds.max[v.axis] + half)
      }
    }
    this.fitBox(box)
  }
  fitStudy(detail = false) {
    const c = ed.fitCheck?.current
    if (!c) return this.fit()
    if (detail && (c.overlap || c.points)) {
      this.motion++
      const bounds = new T.Box3().setFromArray(c.overlap || c.points!)
      const diagonal = bounds.getSize(v()).length()
      bounds.expandByScalar(Math.max(1.25, diagonal * 0.3))
      this.fitBox(bounds)
    } else this.fitBodies(this.meshes.filter((m) => m.id === c.a || m.id === c.b))
  }
  fitBodies(bodies: SolidMesh[]) {
    this.motion++
    const box = new T.Box3()
    for (const body of bodies) box.union(new T.Box3().setFromArray(body.positions))
    this.fitBox(box)
  }
  focusSelection() {
    if (ed.batch) {
      const ids = ed.batch.preview ? [ed.batch.ids[0]] : ed.batch.ids
      this.fitBodies(this.meshes.filter((m) => ids.includes(m.id)))
      return
    }
    this.clearHover()
    if (ed.direct) {
      this.motion++
      const box = new T.Box3(),
        point = v()
      for (const edge of ed.direct.traces)
        for (let i = 0; i < edge.points.length; i += 3) box.expandByPoint(point.fromArray(edge.points, i))
      this.fitBox(box)
      return
    }
    const choice = ed.selection
    if (!choice) return
    this.motion++
    const box = new T.Box3()
    const mesh = choice.mesh
    const p = mesh.positions
    if (choice.kind === 'face') {
      const vertex = v()
      for (let i = 0; i < mesh.owners.length; i++)
        if (mesh.patches?.[i] === choice.patch)
          for (let k = 0; k < 9; k += 3) box.expandByPoint(vertex.fromArray(p, 9 * i + k))
      if (choice.flat) {
        const [x, y, z] = choice.normal
        this.az = Math.hypot(x, y) < 1e-7 ? 0 : Math.atan2(x, -y)
        this.el = Math.asin(clamp(z, -1, 1))
      }
    } else box.setFromArray(p)
    this.fitBox(box)
  }
  private fitBox(box: T.Box3) {
    if (box.isEmpty()) {
      this.target.set(0, 0, 0)
      this.scale = this.defaultScale
    } else {
      box.getCenter(this.target)
      const dim = box.getSize(v())
      const x = Math.abs(dim.x * cos(this.az)) + Math.abs(dim.y * sin(this.az))
      const y =
        Math.abs(sin(this.el)) * (Math.abs(dim.x * sin(this.az)) + Math.abs(dim.y * cos(this.az))) +
        Math.abs(dim.z * cos(this.el))
      this.scale = clamp(
        Math.min(
          ((this.width - (ed.compact ? 0 : 90)) * 0.78) / Math.max(0.01, x),
          (this.height * 0.69) / Math.max(0.01, y),
        ),
        0.002,
        1500,
      )
    }
    this.setZoom()
    this.refresh()
  }
  orient(face: string | [number, number], center?: T.Vector3) {
    this.clearHover()
    const angles = typeof face === 'string' ? CAMERA[face] || CAMERA.home : face
    const a = this.az,
      b = this.el,
      d = Math.atan2(sin(angles[0] - a), cos(angles[0] - a)),
      t = performance.now()
    const start = this.target.clone(),
      end = center || start,
      token = ++this.motion
    const next = () => {
      if (token !== this.motion) return
      const k = matchMedia('(prefers-reduced-motion:reduce)').matches
        ? 1
        : Math.min(1, (performance.now() - t) / 270)
      const u = k * k * (3 - 2 * k)
      this.az = a + d * u
      this.el = b + (angles[1] - b) * u
      this.target.lerpVectors(start, end, u)
      this.refresh()
      if (k < 1) requestAnimationFrame(next)
    }
    next()
  }
  tiltFromTop() {
    if (Math.abs(this.el) > 1.35) this.orient('home')
  }
  reveal(f: Feature) {
    const ctr = world(v(f.x, f.y, f.z), f.plane)
    if (ed.fs.length > 1) ctr.lerp(this.target, 0.74)
    const side = faceOf(ed.fs, f.on, f.plane)?.side ?? 1
    if (isMain(f.plane)) {
      const from = { xy: 'homeUnder', xz: 'homeBack', yz: 'homeLeft' }[(f.plane || 'xy') as 'xy']
      return this.orient(side > 0 ? 'home' : from, ctr)
    }
    // From wherever a sloped plane can be seen, turned as far to the side as the home view is to the front.
    const [around, up] = viewOf(f.plane, side),
      home = v(
        sin(CAMERA.home[0]) * cos(CAMERA.home[1]),
        -cos(CAMERA.home[0]) * cos(CAMERA.home[1]),
        sin(CAMERA.home[1]),
      )
    if (home.dot(world(v(0, 0, side), f.plane)) > 0.35) return this.orient('home', ctr)
    this.orient([around + CAMERA.home[0], up < -0.3 ? -CAMERA.home[1] : CAMERA.home[1]], ctr)
  }
  camera() {
    const { width: w, height: h, az: a, el: b, scale: s, cam } = this
    const offset = ed.compact ? 0 : 36
    cam.left = (-w / 2 - offset) / s
    cam.right = (w / 2 - offset) / s
    cam.top = (h / 2 + 3) / s
    cam.bottom = (-h / 2 + 3) / s
    const dist = Math.max(
      800,
      (Math.max(w, h) * 3) / s,
      ed.inPlane ? Math.abs(ed.plane) + 500 : 0,
      ...ed.fs.map((f) => Math.hypot(f.x, f.y, f.z) + f.w + f.h + f.d),
    )
    cam.near = 0.01
    cam.far = dist * 2.2
    cam.position.copy(this.target).addScaledVector(v(sin(a) * cos(b), -cos(a) * cos(b), sin(b)), dist)
    // In a normal sketch view, look past the near wall of a cavity to
    // the selected inner surface. Orbiting restores the complete model.
    if (ed.inPlane && (ed.face || ed.drawingGuide)) {
      const side = ed.face?.side ?? 1
      const forward = world(v(0, 0, side), ed.workplane)
      const normal = cam.position.clone().sub(this.target).normalize()
      if (normal.dot(forward) > 0.9999999)
        cam.near = Math.max(0.01, cam.position.dot(forward) - side * ed.plane - 0.045)
    }
    cam.up.set(-sin(a) * sin(b), cos(a) * sin(b), cos(b))
    cam.lookAt(this.target)
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld()
  }
  pan(dx: number, dy: number) {
    this.target.addScaledVector(v(1).applyQuaternion(this.cam.quaternion), -dx / this.scale)
    this.target.addScaledVector(this.cam.up, dy / this.scale)
    this.refresh()
  }
  setZoom() {
    ed.view = round((100 * this.scale) / this.baseline)
    ed.notify()
  }
  zoom(factor: number, p?: T.Vector2) {
    const before = this.scale
    this.scale = clamp(this.scale * factor, 0.002, 1500)
    if (p)
      this.pan(
        -(p.x - this.width / 2 - (ed.compact ? 0 : 36)) * (this.scale / before - 1),
        -(p.y - this.height / 2) * (this.scale / before - 1),
      )
    this.setZoom()
    this.refresh()
  }
  screen(p: T.Vector3) {
    const a = p.clone().project(this.cam)
    return new T.Vector2(((a.x + 1) * this.width) / 2, ((1 - a.y) * this.height) / 2)
  }
  point(e: PointerEvent | WheelEvent) {
    const rect = this.canvas.getBoundingClientRect()
    return new T.Vector2(e.clientX - rect.left, e.clientY - rect.top)
  }
  cast(p: T.Vector2) {
    this.ray.setFromCamera(new T.Vector2((2 * p.x) / this.width - 1, 1 - (2 * p.y) / this.height), this.cam)
    return this.ray
  }
  touchInput = false
  snapHit?: Snap
  candidates: Curve[] = []
  centers: { p: Pt; id: string; kind: 'center' | 'endpoint' | 'quadrant' }[] = []
  stroke: Pt[] = []
  plane(p: T.Vector2, snap = true) {
    const pl = ed.inPlane ? ed.workplane : 'xy'
    const hit = this.cast(p).ray.intersectPlane(
      new T.Plane(world(v(0, 0, 1), pl), ed.inPlane ? -ed.plane : 0),
      v(),
    )
    if (!hit) return
    const pt = local(hit, pl)
    if (ed.path) ed.path.pointer = [pt.x, pt.y]
    this.snapHit = undefined
    if (ed.tool === 'freehand') return pt
    if (ed.path && !ed.path.drawing && ed.path.repeat?.mode !== 'polar') return pt
    if ((ed.drawing || ed.path || ed.holes || ed.tool === 'vertices') && ed.objects && snap) {
      const chain: Pt[] = ed.path ? [...ed.path.chain] : ed.points.map((p) => [p[0], p[1]])
      if (ed.path?.selectedStart && !chain.length) chain.push(ed.path.selectedStart)
      if (ed.tool === 'vertices' && ed.sel) chain.push(vertices(ed.sel).at(ed.vertex - 1)!)
      const found = findSnap(
        [pt.x, pt.y],
        ed.path ? [...this.candidates, ...withoutText(ed.path.item.curves)] : this.candidates,
        {
          radius: (ed.compact ? 14 : 9) / this.scale,
          grid: ed.snapping ? ed.step : undefined,
          chain,
          marks: ed.path?.item.sketch ? [...this.centers, ...places(ed.path.item.sketch)] : this.centers,
          angleStep: this.drawShift ? 15 : undefined,
        },
      )
      if (
        ed.path?.mode === 'tangent' &&
        ed.path.from &&
        !['endpoint', 'close', 'intersection'].includes(found.kind)
      ) {
        const dir = ed.path.tangent()
        if (dir) {
          const [x, y] = ed.path.from
          const dx = pt.x - x,
            dy = pt.y - y
          const along = dx * dir[0] + dy * dir[1],
            lateral = dy * dir[0] - dx * dir[1]
          const delta = Math.abs(lateral) - along
          const reach = (ed.compact || this.touchInput ? 21 : 12) / this.scale
          if (along > 0 && Math.abs(delta) < reach * 1.5 && Math.abs(delta) < along * 0.21) {
            const length = (along + Math.abs(lateral)) / 2
            const r = ed.snapping && length >= ed.step / 2 ? Math.round(length / ed.step) * ed.step : length
            const turn = Math.sign(lateral)
            found.p = [x + r * (dir[0] - turn * dir[1]), y + r * (dir[1] + turn * dir[0])]
            found.label = '90° bend'
            found.kind = 'angle'
          }
        }
      }
      const lesson = ed.tutorial
      if (lesson && lesson.id === ed.doc.id && !lesson.paused) {
        // Give the numbered practice dots precedence near a target, where
        // the regular grid or an adjacent rim could win on a small display.
        const goals = guidedTargets(lesson.task, ed.doc, ed.tool, chain.length, false)
        const dist = ([x, y]: Pt) => Math.hypot(pt.x - x, pt.y - y)
        const nearest = goals.slice().sort((a, b) => dist(a) - dist(b))[0]
        if (nearest && dist(nearest) * this.scale <= (ed.compact ? 14 : 10)) {
          found.p = [...nearest]
          found.practiceTarget = goals.indexOf(nearest) + 1
          found.label = 'Target ' + found.practiceTarget
          found.kind = 'endpoint'
        }
      }
      this.snapHit = found
      // Pointing at something counts more than where exactly the pointer is.
      if (ed.path && !['grid', 'free'].includes(found.kind)) ed.path.pointer = undefined
      pt.x = found.p[0]
      pt.y = found.p[1]
    } else if (ed.snapping && snap) {
      pt.x = round(Math.round(pt.x / ed.step) * ed.step)
      pt.y = round(Math.round(pt.y / ed.step) * ed.step)
    }
    return pt
  }
  pick(p: T.Vector2) {
    const rays = this.cast(p).intersectObjects(
      [...this.solids.children, ...this.others.children.filter((a) => a.userData.sketch)],
      false,
    )
    if (ed.alignment || ed.construction || ed.tool === 'measure')
      return rays.find((r) => r.object.userData.root) || rays[0]
    return rays.find((r) => r.object.userData.sketch) || rays[0]
  }
  owner(hit?: T.Intersection) {
    return (
      (hit?.object.userData.owners?.[hit.faceIndex ?? 0] as string)?.split('~')[0] ||
      hit?.object.userData.sketch ||
      ''
    )
  }
  /** The flat face under a click. */
  face(hit?: T.Intersection) {
    const part = hit?.object.userData.owners?.[hit.faceIndex ?? 0] as string | undefined
    if (!part || !hit?.face) return
    const owner = ed.fs.find((f) => f.id === part.split('~')[0])
    if (!owner) return
    const reverse = resultOf(ed.doc, owner).reversed
    const normal = hit.face.normal.clone().multiplyScalar(reverse ? -1 : 1)
    const face = faceAt(ed.fs, part, hit.point.toArray(), normal.toArray())
    return face && reverse ? faceOf(ed.fs, { ...face, flipped: true }) : face
  }
  /** Which way a sketch grows when it is pulled, on screen, in pixels per mm. */
  pullWay(f: Feature, face = faceOf(ed.fs, f.on)) {
    return this.screen(world(v(0, 0, face?.side ?? 1), face?.plane ?? f.plane)).sub(this.screen(v()))
  }
  // Find only an exposed crease of the visible body. A silhouette can be
  // selected from just outside the model. Back edges stay unpickable.
  private directAt(p: T.Vector2, touch: boolean, hit?: T.Intersection) {
    if (hit?.object.userData.sketch || ed.wire || ed.direct?.pending) return
    const center = this.screen(v())
    const forward = this.cam.getWorldDirection(v())
    const projection = {
      cx: center.x,
      cy: center.y,
      x: v(1, 0, 0).applyQuaternion(this.cam.quaternion).multiplyScalar(this.scale).toArray(),
      y: this.cam.up.clone().multiplyScalar(-this.scale).toArray(),
      z: forward.toArray(),
    }
    const max = touch ? 9 : 5
    const near = nearestVisible(this.meshes, projection, p.x, p.y, max, (c) => {
      const at = new T.Vector2(c.x, c.y)
      const actual = this.pick(at)
      if (actual?.object.userData.sketch) return false
      if (actual && c.depth - actual.point.dot(forward) > Math.max(0.025, 0.47 / this.scale)) return false
      if (
        hit?.object.userData.root &&
        hit.object.userData.root !== c.mesh.id &&
        hit.point.dot(forward) + 0.03 < c.depth
      )
        return false
      return true
    })
    return near && edgeSeed(near)
  }
  private hoveredProfile?: { id: string; index: number }
  private visiblePath(s: WireSketch) {
    if (s.hidden || !s.curves.length) return false
    if (s.support) {
      const f = ed.fs.find((x) => x.id === s.support)
      if (!f || f.hidden || ed.isExcluded(f) || ed.fs.find((x) => x.id === f.body)?.hidden) return false
      const side = faceOf(ed.fs, s.on, s.plane)?.side ?? 1
      if (world(v(0, 0, side), s.plane).dot(this.cam.getWorldDirection(v())) >= -1e-5) return false
    }
    return true
  }
  // Each visible sketch lives on its own real plane. Never choose a region
  // behind the first solid hit, or look through the back of its support.
  private pathUnder(p: T.Vector2, hit?: T.Intersection, only?: WireSketch) {
    const all = only ? [only] : ed.doc.paths
    if (!all?.length) return
    const ray = this.cast(p).ray
    let distance = (hit?.distance ?? Infinity) + Math.max(0.002, 0.1 / this.scale)
    let best: { item: WireSketch; at: Pt; index: number } | undefined
    for (const item of all) {
      if (!this.visiblePath(item)) continue
      const target = ray.intersectPlane(new T.Plane(world(v(0, 0, 1), item.plane), -item.level), v())
      if (!target) continue
      const depth = target.distanceTo(ray.origin)
      if (depth > distance + 0.00001) continue
      const pt = local(target, item.plane),
        at: Pt = [pt.x, pt.y]
      const areas = closedAreas(item)
      const area = regionAt(areas, at)
      if (!area) continue
      best = { item, at, index: areas.indexOf(area) }
      distance = depth
    }
    return best
  }
  private pickingSolid() {
    if (ed.surface || ed.batch || ed.fitCheck || ed.alignment) return false
    return (
      ed.tool === 'select' || (!!ed.sel?.h && ['extrude', 'fillet', 'chamfer', 'revolve'].includes(ed.tool))
    )
  }
  private stopWatchingPull() {
    this.pullWatch?.dispose()
    this.pullWatch = undefined
  }
  cancelPull(reason = '') {
    if (!this.pullWatch) return false
    this.up(this.pullWatch.event, true, reason)
    return true
  }
  private revertPull(g: Gesture, reason: string, hint = 'Drag again or type a size.') {
    const size = g.grip && g.type === 'face' ? faceSize(g.grip.fs, g.grip.face) : g.feature?.h
    const changed = ed.start && ed.start !== ed.doc
    ed.end(true)
    if (changed && reason) {
      const kept =
        size === undefined
          ? 'Original size kept.'
          : size === 0
            ? 'Kept the sketch.'
            : 'Kept ' + round(size) + ' mm.'
      ed.warnPull(reason + ' ' + kept + ' ' + hint)
    }
  }
  down(e: PointerEvent, arrow = false, edgeGrip = false, surfaceGrip = false) {
    this.clearHover()
    ed.clearPullWarning()
    if (ed.panel) {
      ed.show(null)
      return
    }
    if (this.penId !== undefined && e.pointerId !== this.penId) return
    if (e.pointerType === 'pen') {
      if (!ed.penSeen) {
        ed.penSeen = true
        if (ed.penMode === 'auto') ed.toast('Pen draws · Touch orbits. Change in Grid and snapping.')
      }
      if (this.pointers.size > 0) {
        this.cancelPull('The pen took over the drag.')
        this.pointers.clear()
        if (this.gesture?.offsetControl) ed.setAlignment({ gap: this.gesture.offsetControl.start })
        this.gesture?.control?.release(true)
        this.gesture?.facePress?.end(true)
        if (this.gesture?.type === 'pull-profile') ed.previewPull(0)
        ed.finishDiameter(true)
        this.gesture = undefined
        this.startPoint = undefined
        this.stroke = []
        if (ed.start) ed.end(true)
      }
      this.penId = e.pointerId
    }
    if (arrow || edgeGrip || surfaceGrip) e.preventDefault()
    this.touchInput = e.pointerType === 'touch'
    this.canvas.setPointerCapture(e.pointerId)
    const p = this.point(e)
    this.pointers.set(e.pointerId, p)
    if (this.pointers.size > 1) {
      if (this.pullWatch && this.gesture) {
        // Keep both contact points for the new pinch gesture.
        this.stopWatchingPull()
        this.revertPull(this.gesture, 'A second touch started navigation.')
      }
      if (this.gesture?.offsetControl) ed.setAlignment({ gap: this.gesture.offsetControl.start })
      this.gesture?.control?.release(true)
      this.gesture?.facePress?.end(true)
      if (this.gesture?.type === 'pull-profile') ed.previewPull(0)
      ed.finishDiameter(true)
      this.edgeTap = undefined
      this.lastTap = undefined
      if (ed.path) {
        ed.path.endDrag(false)
        ed.path.hover = ed.path.selectedStart = undefined
      }
      if (ed.start) ed.end(true)
      this.gesture = undefined
      this.stroke = []
      this.startPoint = undefined
      this.refresh()
      return
    }
    if (ed.surface) {
      this.motion++
      if (surfaceGrip && e.button === 0) {
        ed.surface.start()
        this.gesture = { type: 'form-face', from: p, prev: p, dragged: false, facePress: ed.surface }
      } else
        this.gesture = {
          type: e.button !== 0 || e.shiftKey ? 'pan' : 'orbit',
          from: p,
          prev: p,
          dragged: false,
          navigation: true,
        }
      return
    }
    if (edgeGrip && ed.direct && e.button === 0) {
      this.motion++
      if (ed.direct.press())
        this.gesture = { type: 'finish-edge', control: ed.direct, from: p, prev: p, dragged: false }
      return
    }
    if (ed.penOrbit && e.pointerType === 'touch' && !arrow) {
      this.motion++
      this.gesture = { type: 'orbit', navigation: true, from: p, prev: p, dragged: false }
      return
    }
    if (ed.profilePull) {
      this.motion++
      const profile = ed.profilePull
      const pick = !arrow ? this.pathUnder(p, this.pick(p), profile.item) : undefined
      const pulling = e.button === 0 && !e.shiftKey && (arrow || pick?.index === profile.index)
      this.gesture = {
        type: pulling ? 'pull-profile' : e.button !== 0 || e.shiftKey ? 'pan' : 'orbit',
        from: p,
        prev: p,
        dragged: false,
        arrow,
        profile: pick,
        profileAxis: this.pullVector(profile.anchor),
      }
      return
    }
    if (ed.inPlane && e.button === 0) {
      ;[this.az, this.el] = this.flat()
      this.camera()
    }
    this.motion++
    if (ed.holes) {
      const type = e.button !== 0 || e.shiftKey ? 'pan' : ed.holes.orbit ? 'orbit' : 'hole'
      const gesture: Gesture = { type, from: p, prev: p, dragged: false }
      if (type === 'hole') {
        const d = ed.holes
        let nearest = ed.compact || e.pointerType === 'touch' ? 18 : 10
        for (const [i, [x, y]] of d.centers.entries()) {
          const center = this.screen(world(v(x, y, d.face.level), d.face.plane))
          const distance = center.distanceTo(p)
          if (distance < nearest) {
            gesture.holeIndex = i
            nearest = distance
          }
        }
        if (d.circle)
          for (const [i, [x, y]] of drillPoints(d).entries()) {
            const center = this.screen(world(v(x, y, d.face.level), d.face.plane))
            const gap = center.distanceTo(p)
            if (gap < nearest) {
              gesture.holeIndex = undefined
              gesture.boltIndex = i
              nearest = gap
            }
          }
      }
      this.gesture = gesture
      this.refresh()
      return
    }
    if (ed.path) {
      const type = e.button !== 0 ? 'pan' : 'path'
      this.gesture = { type, from: p, prev: p, dragged: false }
      const point = this.plane(p)
      if (type === 'path' && point) {
        ed.path.hover = [point.x, point.y]
        ed.path.startDrag(ed.path.hover, (ed.compact || e.pointerType === 'touch' ? 18 : 10) / this.scale)
        ed.path.selectedStart = !ed.path.from && ed.path.drawing ? ed.path.hover : undefined
      }
      this.refresh()
      return
    }
    if (
      ed.alignmentPreview &&
      this.alignControl &&
      e.button === 0 &&
      !e.shiftKey &&
      p.distanceTo(this.alignControl.at) < (this.touchInput ? 28 : 19)
    ) {
      this.gesture = { type: 'align-gap', from: p, prev: p, dragged: false, offsetControl: this.alignControl }
      return
    }
    if (
      ed.construction &&
      this.planeControl &&
      e.button === 0 &&
      !e.shiftKey &&
      p.distanceTo(this.planeControl.at) < (this.touchInput ? 33 : 23)
    ) {
      this.gesture = {
        type: 'adjust-plane',
        from: p,
        prev: p,
        dragged: false,
        guideControl: this.planeControl,
      }
      return
    }
    if (
      ed.alignment ||
      ed.fitCheck ||
      ed.construction ||
      ed.tool === 'sweep' ||
      ed.tool === 'loft' ||
      ed.tool === 'edges' ||
      ed.section
    ) {
      this.gesture = {
        type: e.button !== 0 || e.shiftKey ? 'pan' : 'orbit',
        from: p,
        prev: p,
        dragged: false,
      }
      return
    }
    if (ed.direct?.pending) {
      ed.toast('Finishing the edge…')
      return
    }
    const hit = this.pick(p)
    if (
      !arrow &&
      e.button === 0 &&
      ed.tool === 'select' &&
      !ed.direct &&
      (ed.batch || e.shiftKey || e.ctrlKey || e.metaKey)
    ) {
      this.gesture = {
        type: e.shiftKey ? 'pan' : 'orbit',
        from: p,
        prev: p,
        dragged: false,
        hit,
        batchPick: true,
      }
      return
    }
    // The large transparent margin around the pull arrow can cover an entire
    // letter on small screens. Preserve the full drag target, but let a tap
    // on that margin reach a visible sketch. The painted arrow still wins.
    const margin =
      arrow &&
      (e.target instanceof SVGSVGElement || e.target instanceof HTMLButtonElement) &&
      !!e.target.closest('#gizmo .arrow')
    let underArrow: Gesture['profile']
    if (
      (!arrow || margin) &&
      e.button === 0 &&
      ed.tool === 'select' &&
      this.pickingSolid() &&
      !ed.direct &&
      !ed.start
    ) {
      const profile = this.pathUnder(p, hit)
      if (margin) underArrow = profile
      else if (profile) {
        this.lastTap = undefined
        this.gesture = { type: 'pick-profile', profile, from: p, prev: p, dragged: false }
        return
      }
    }
    if (!arrow && e.button === 0 && this.pickingSolid() && !ed.start) {
      const edge = this.directAt(p, e.pointerType === 'touch', hit)
      if (edge) {
        this.gesture = {
          type: 'finish-edge',
          edge,
          from: p,
          prev: p,
          dragged: false,
          additive: e.shiftKey || !!ed.direct?.add,
        }
        return
      }
    }
    this.edgeTap = undefined
    const owner = this.owner(hit)
    const pickedId = ed.movingBody ? hit?.object.userData.root || owner : owner
    const feature = arrow || ed.tool === 'vertices' ? ed.sel : ed.fs.find((f) => f.id === pickedId)
    let type = 'orbit'
    const grip = ed.grabbed
    const diameter = ed.diameter
    if (arrow && diameter) type = 'diameter'
    else if (arrow) type = grip ? 'face' : ed.tool === 'fillet' || ed.tool === 'chamfer' ? 'size' : 'h'
    else if (e.button === 1 || e.button === 2 || (!ed.drawing && e.shiftKey)) type = 'pan'
    else if (ed.tool === 'vertices' && feature) {
      const pts = vertices(feature).map(([x, y]) => this.screen(world(v(x, y, feature.z), feature.plane)))
      const tol = ed.compact ? 21 : 12
      let dist = tol
      type = 'pan'
      for (const [i, point] of pts.entries()) {
        const d = point.distanceTo(p)
        if (d <= dist) {
          dist = d
          ed.vertex = i
          type = 'point'
        }
      }
      if (type === 'pan')
        for (const [i, point] of pts.entries()) {
          const line = pts[(i + 1) % pts.length].clone().sub(point)
          const t = clamp(line.dot(p.clone().sub(point)) / Math.max(line.lengthSq(), 0.0001), 0, 1)
          const d = point.clone().addScaledVector(line, t).distanceTo(p)
          if (d <= dist) {
            dist = d
            ed.vertex = i
            type = 'edge'
            ed.pointMode = 'edge'
          }
        }
      if (type === 'point' && ed.pointMode === 'edge') ed.pointMode = 'point'
      ed.notify()
    } else if (ed.tool === 'regions') type = 'region'
    else if (ed.drawing) {
      type = 'draw'
      if (ed.autoSupport && !this.startPoint && !ed.points.length) {
        ed.autoSupport = false
        const picked = this.face(hit)
        if (picked && ed.canDrawOn(picked) && picked.plane === ed.workplane && picked.side > 0) {
          ed.face = picked
          ed.support = ''
          ed.notify()
        }
      }
      this.cursor = this.plane(p)
      if (ed.tool === 'freehand' && this.cursor) this.stroke = [[this.cursor.x, this.cursor.y]]
      else if (ed.tool !== 'polygon' && !this.startPoint) this.startPoint = this.cursor
    } else if (ed.direct) type = 'orbit'
    else if (
      ed.canPress &&
      ed.selection?.kind === 'face' &&
      ed.sel?.mesh &&
      hit?.faceIndex != null &&
      containsTriangle(ed.selection, hit.object.userData.solid, hit.faceIndex)
    )
      type = 'form-face'
    else if (
      diameter &&
      ed.selection?.kind === 'face' &&
      feature === ed.sel &&
      hit?.faceIndex != null &&
      containsTriangle(ed.selection, hit.object.userData.solid, hit.faceIndex)
    )
      type = 'diameter'
    else if (grip && feature === ed.sel && this.face(hit)?.key === grip.key && this.face(hit)?.of === grip.of)
      type = 'face'
    else if (feature) {
      if (ed.tool === 'move') type = 'move'
      if (
        !feature.through &&
        !feature.drill &&
        !feature.mesh &&
        !feature.revolve &&
        (ed.tool === 'extrude' ||
          (ed.tool === 'select' &&
            feature === ed.sel &&
            !ed.selectedBody &&
            (!ed.selection || ed.pullTop) &&
            hit?.face &&
            local(hit.face.normal, feature.plane).z > 0.99))
      )
        type = 'h'
      if (
        (ed.tool === 'fillet' || ed.tool === 'chamfer') &&
        !feature.mesh &&
        feature.h &&
        feature.op !== 'cut' &&
        feature.shape !== 'polygon'
      )
        type = 'size'
    }
    this.gesture = {
      type,
      from: p,
      prev: p,
      hit,
      arrow,
      profile: underArrow,
      feature,
      dragged: false,
      grip: grip && { face: grip, fs: ed.fs },
      diameter,
    }
    if (type === 'face' || type === 'h') {
      this.pullWatch = {
        event: e,
        dispose: watchPull(
          this.canvas,
          e,
          (event) => this.move(event),
          (event) => this.up(event),
          (reason) => this.cancelPull(reason),
        ),
      }
    }
    this.refresh()
  }
  origin(f: Feature) {
    return world(v(f.x, f.y, f.z + f.h * 0.5), f.plane)
  }
  direction(f: Feature, axis: string) {
    const unit = axis === 'x' ? v(1) : axis === 'y' ? v(0, 1) : v(0, 0, 1)
    return this.screen(world(unit, f.plane)).sub(this.screen(v()))
  }
  // Millimeters in the local extrusion direction projected onto the drawing.
  // In a face-on view the axis collapses to a point, so keep a vertical handle.
  pullVector(f: Feature, face?: Face) {
    const d = this.pullWay(f, face)
    const l = d.length()
    if (l < this.scale * 0.18) return new T.Vector2(0, -this.scale * 0.45)
    return d.setLength(Math.max(l, 0.45 * this.scale))
  }
  edgeHover = ''
  nearestEdge(cursor: T.Vector2, tol: number) {
    const overlay = ed.edgeOverlay
    if (!overlay) return ''
    const candidates: { key: string; distance: number; depth: number; at: T.Vector2 }[] = []
    const forward = this.cam.getWorldDirection(v())
    for (const edge of overlay.edges) {
      const p = edge.points
      let nearest = tol
      let hit
      for (let i = 0; i + 5 < p.length; i += 6) {
        const a = v().fromArray(p, i),
          b = v().fromArray(p, i + 3)
        const start = this.screen(a),
          line = this.screen(b).sub(start)
        const t = clamp(cursor.clone().sub(start).dot(line) / (line.lengthSq() || 1), 0, 1)
        const at = start.addScaledVector(line, t),
          distance = at.distanceTo(cursor)
        if (distance > nearest) continue
        nearest = distance
        hit = { key: edge.key, distance, depth: a.lerp(b, t).dot(forward), at }
      }
      if (hit) candidates.push(hit)
    }
    candidates.sort((a, b) => a.distance - b.distance || a.depth - b.depth)
    for (const c of candidates.slice(0, 12)) {
      const actual = this.pick(c.at)
      if (!actual || c.depth - actual.point.dot(forward) < Math.max(0.04, 0.6 / this.scale)) return c.key
    }
    return ''
  }
  // A pointer preview never changes the selected feature or the undo stack.
  // At most one raycast per frame, and only a uniform change on a new patch.
  private hover?: { mesh: SolidMesh; patch: number }
  private hoverPoint?: T.Vector2
  private pendingHover?: number
  private clearHover() {
    this.hoverPoint = undefined
    if (this.hover || this.hoveredEdge || this.hoveredProfile) {
      this.hoveredProfile = undefined
      this.hoveredEdge = undefined
      this.hover = undefined
      this.refresh()
    }
  }
  private previewFace(p: T.Vector2) {
    this.hoverPoint = p
    if (this.pendingHover !== undefined) return
    this.pendingHover = requestAnimationFrame(() => {
      this.pendingHover = undefined
      const point = this.hoverPoint
      this.hoverPoint = undefined
      if (!point || !this.pickingSolid() || ed.panel || this.gesture) return this.clearHover()
      const hit = this.pick(point)
      const profile = ed.tool === 'select' && !ed.direct ? this.pathUnder(point, hit) : undefined
      if (profile) {
        if (this.hoveredProfile?.id !== profile.item.id || this.hoveredProfile.index !== profile.index) {
          this.hover = undefined
          this.hoveredEdge = undefined
          this.hoveredProfile = { id: profile.item.id, index: profile.index }
          this.refresh()
        }
        return
      }
      if (this.hoveredProfile) this.clearHover()
      const edge = this.directAt(point, false, hit)
      if (edge) {
        if (!this.hoveredEdge || this.hoveredEdge.id !== edge.id || this.hoveredEdge.index !== edge.index) {
          this.hover = undefined
          this.hoveredEdge = edge
          this.refresh()
        }
        return
      }
      if (this.hoveredEdge) {
        this.hoveredEdge = undefined
        this.refresh()
      }
      const mesh = hit?.object.userData.solid as SolidMesh | undefined
      const patch = mesh?.patches?.[hit?.faceIndex ?? -1]
      if (!mesh || patch === undefined) return this.clearHover()
      if (mesh === this.hover?.mesh && patch === this.hover.patch) return
      this.hover = { mesh, patch }
      this.refresh()
    })
  }
  move(e: PointerEvent) {
    if (this.penId !== undefined && e.pointerId !== this.penId) return
    if (e.pointerType === 'touch' && !this.pointers.has(e.pointerId)) return
    const p = this.point(e)
    this.drawShift = e.shiftKey
    if (this.pointers.has(e.pointerId)) {
      const old = [...this.pointers.values()]
      this.pointers.set(e.pointerId, p)
      if (old.length > 1) {
        const [a, b] = [...this.pointers.values()]
        this.zoom(a.distanceTo(b) / Math.max(1, old[0].distanceTo(old[1])), a.clone().lerp(b, 0.5))
        this.pan((a.x + b.x - old[0].x - old[1].x) / 2, (a.y + b.y - old[0].y - old[1].y) / 2)
        return
      }
    }
    const g = this.gesture
    if (ed.path && (!g || g.type === 'path')) {
      const point = this.plane(p)
      ed.path.hover = point ? [point.x, point.y] : undefined
      this.refresh()
    }
    if (!g) {
      if (this.pickingSolid() && e.pointerType === 'mouse' && !e.buttons && !ed.panel) this.previewFace(p)
      if (ed.edgeOverlay && ed.edgeOverlay.edges.length < 1000 && e.pointerType === 'mouse') {
        const key = this.nearestEdge(p, 10)
        if (key !== this.edgeHover) {
          this.edgeHover = key
          this.refresh()
        }
      }
      if (ed.drawing) {
        this.cursor = this.plane(p)
        this.refresh()
      }
      return
    }
    const threshold = e.pointerType === 'touch' && (ed.tool === 'select' || g.type === 'finish-edge') ? 7 : 3
    if (!g.dragged && p.distanceTo(g.from) < threshold) return
    this.lastTap = undefined
    this.edgeTap = undefined
    if (g.type === 'pick-profile' && g.profile) {
      if (!ed.pullSketch(g.profile.item, g.profile.at, false)) return
      g.type = 'pull-profile'
      g.profileAxis = this.pullVector(ed.profilePull!.anchor)
    }
    if (g.type === 'pull-profile' && g.profileAxis) {
      g.dragged = true
      const delta = p.clone().sub(g.from)
      const by = delta.dot(g.profileAxis) / g.profileAxis.lengthSq()
      const unit = ed.snapping && !e.shiftKey ? Math.min(1, ed.step) : 0.01
      const mm = round(Math.round(by / unit) * unit)
      if (ed.profilePull?.distance !== mm) ed.previewPull(mm)
      return
    }
    if (g.offsetControl && ed.alignment) {
      g.dragged = true
      this.previewOffset(g.offsetControl, p.clone().sub(g.from), e.shiftKey)
      return
    }
    if (g.guideControl && ed.construction) {
      g.dragged = true
      this.adjustPlane(g.guideControl, p.clone().sub(g.from), e.shiftKey)
      return
    }
    if (g.type === 'form-face') {
      if (!g.dragged && !g.facePress) {
        g.facePress = ed.startFaceEdit()
        g.facePress?.start()
      }
      g.dragged = true
      if (g.facePress && g.facePress === ed.surface)
        this.dragPress(g.facePress, p.clone().sub(g.from), e.shiftKey)
      return
    }
    if (g.type === 'finish-edge') {
      if (!g.dragged && g.edge) {
        const control =
          ed.direct && !ed.direct.dirty && ed.direct.matches(g.edge) >= 0
            ? ed.direct
            : ed.pickDirect(g.edge, g.additive)
        if (control && control.press()) g.control = control
      }
      g.dragged = true
      if (g.control && g.control === ed.direct)
        g.control.move(p.x - g.from.x, p.y - g.from.y, this.scale, e.shiftKey && !g.additive)
      return
    }
    const dx = p.x - g.prev.x,
      dy = p.y - g.prev.y
    const f = g.feature
    if (!g.dragged && f && ['move', 'h', 'size'].includes(g.type) && ed.sel?.id !== f.id) ed.select(f.id)
    g.dragged = true
    g.prev = p
    if (g.type === 'hole') {
      const point = this.plane(p)
      if (point) g.holeAt = [point.x, point.y]
      this.refresh()
      return
    }
    if (g.type === 'pan' || g.type === 'region') this.pan(dx, dy)
    if (g.type === 'orbit') {
      this.az -= dx * 0.008
      this.el = clamp(this.el + dy * 0.008, -PI / 2, PI / 2)
    }
    if (g.type === 'path' && ed.path?.drag && ed.path.hover) {
      ed.path.dragTo(
        ed.path.hover,
        ed.snapping ? ed.step : 0,
        ed.objects ? (ed.compact ? 13 : 7) / this.scale : 0,
      )
    }
    if (g.type === 'draw') {
      this.cursor = this.plane(p)
      if (ed.tool === 'freehand' && this.cursor) this.stroke.push([this.cursor.x, this.cursor.y])
    }
    if (f) {
      const delta = p.clone().sub(g.from)
      const step = ed.snapping ? ed.step : 0.01
      if (g.type === 'point' && ed.tool === 'vertices') {
        this.cursor = this.plane(p)
        if (this.cursor)
          g.blocked = !ed.reshape(
            { kind: 'point', point: [round(this.cursor.x), round(this.cursor.y)] },
            true,
            f,
          )
      }
      if (g.type === 'axis' && g.axis) {
        if (g.axis === 'rotate') {
          const center = this.screen(this.origin(f))
          const angle = ((g.from.clone().sub(center).angle() - p.clone().sub(center).angle()) * 180) / PI
          const unit = ed.snapping ? 5 : 0.1
          ed.edit({ rotation: f.rotation + Math.round(angle / unit) * unit }, true, f.id)
        } else {
          const axis = g.axis as 'x' | 'y' | 'z'
          const vector = this.direction(f, axis)
          const dist = delta.dot(vector) / Math.max(0.000001, vector.lengthSq())
          ed.edit({ [axis]: f[axis] + Math.round(dist / step) * step }, true, f.id)
        }
      }
      if (g.type === 'move') {
        const plane = new T.Plane(world(v(0, 0, 1), f.plane), -f.z)
        const p0 = this.cast(g.from).ray.intersectPlane(plane, v()),
          p1 = this.cast(p).ray.intersectPlane(plane, v())
        const d = p0 && p1 ? local(p1.sub(p0), f.plane) : v(delta.x / this.scale, -delta.y / this.scale)
        ed.edit({ x: f.x + Math.round(d.x / step) * step, y: f.y + Math.round(d.y / step) * step }, true, f.id)
      }
      if (g.type === 'diameter' && g.diameter) {
        const dir = this.radialAxis(g.diameter)
        const unit = e.shiftKey ? 0.01 : ed.snapping ? Math.min(1, ed.step) : 0.01
        const distance = (2 * delta.dot(dir)) / dir.lengthSq()
        const size = round(Math.max(0.1, g.diameter.size + Math.round(distance / unit) * unit))
        ed.sizeDiameter(g.diameter, size, true)
      }
      if (g.type === 'face' && g.grip) {
        const { face, fs } = g.grip,
          unit = ed.snapping ? Math.min(1, ed.step) : 0.01
        const by = Math.round(this.pulledBy(f, delta, face) / unit) * unit
        ed.pushFace(face, Math.max(0.1, sizeAfter(fs, face, by)), true)
      }
      if (g.type === 'h') {
        const s = ed.snapping ? Math.min(1, ed.step) : 0.01
        const h =
          (f.support && f.op === 'cut' ? -f.h : f.h) +
          Math.round(this.pulledBy(f, delta) / s) * s * (f.symmetric ? 2 : 1)
        ed.pull(f, h)
      }
      if (g.type === 'size')
        ed.edit(
          {
            size: Math.max(0, Math.round((f.size - (delta.y / this.scale) * 0.22) * 10) / 10),
            finish: ed.tool === 'fillet' ? 'fillet' : 'chamfer',
          },
          true,
          f.id,
        )
    }
    this.refresh()
  }
  up(e: PointerEvent, cancel = false, reason = 'The browser interrupted the drag.') {
    if (!this.pointers.delete(e.pointerId)) return
    const pulling = this.pullWatch?.event.pointerId === e.pointerId
    if (pulling) this.stopWatchingPull()
    // A pen or mouse release can leave a partly hidden drag handle or a
    // previous toolbar button focused. Return keyboard control to the
    // viewport only after a real canvas gesture. Tab navigation is unchanged.
    if (!cancel && document.activeElement instanceof HTMLButtonElement) document.activeElement.blur()
    if (e.pointerId === this.penId) this.penId = undefined
    const g = this.gesture
    if (cancel || g?.type === 'pan' || g?.navigation) this.lastTap = undefined
    this.gesture = undefined
    if (!g || g.navigation || ed.fitCheck || ed.section || ed.tool === 'sweep' || ed.tool === 'loft') return
    if (g.profile && (g.type === 'pick-profile' || (g.arrow && !g.dragged && !ed.profilePull && !ed.start))) {
      if (!cancel && !g.dragged) {
        this.lastTap = undefined
        ed.pullSketch(g.profile.item, g.profile.at)
      }
      return
    }
    if (ed.profilePull) {
      if (g.type === 'pull-profile') {
        if (!cancel && g.dragged && ed.profilePull.preview) ed.applyRegions()
        else if (!cancel && !g.dragged && g.arrow) {
          const box = this.gizmo.querySelector('input')
          box?.focus()
          box?.select()
        } else ed.previewPull(0)
      } else if (!cancel && !g.dragged && g.type === 'orbit') {
        if (g.profile) ed.pullSketch(g.profile.item, g.profile.at, false)
        else ed.use('select')
      }
      this.refresh()
      return
    }
    if (ed.alignment) {
      if (g.offsetControl) {
        if (!cancel && g.dragged) this.previewOffset(g.offsetControl, this.point(e).sub(g.from), e.shiftKey)
        if (g.dragged || cancel) ed.setAlignment({ gap: cancel ? g.offsetControl.start : ed.alignment.gap })
        else {
          const input = document.querySelector<HTMLInputElement>(
            '.align-panel input[aria-label="Alignment gap"]',
          )
          input?.focus()
          input?.select()
        }
      } else if (!cancel && !g.dragged && g.type === 'orbit') this.placeAlignment(this.point(e))
      return
    }
    if (ed.construction) {
      if (g.guideControl) {
        if (cancel) {
          ed.construction[g.guideControl.field] = g.guideControl.start
          ed.notify()
        } else if (g.dragged) this.adjustPlane(g.guideControl, this.point(e).sub(g.from), e.shiftKey)
        else {
          const label = g.guideControl.field === 'dz' ? 'Plane offset' : 'Plane angle'
          const entry = document.querySelector<HTMLInputElement>(
            '.plane-panel input[aria-label="' + label + '"]',
          )
          entry?.focus()
          entry?.select()
        }
        return
      }
      if (!cancel && !g.dragged && g.type === 'orbit') this.placeGuide(this.point(e))
      return
    }
    if (g.batchPick) {
      if (!cancel && !g.dragged && !ed.batch?.mode) {
        const id = g.hit?.object.userData.root
        if (id) ed.toggleBody(id)
        else if (!e.shiftKey && !e.metaKey && !e.ctrlKey) ed.select('')
      }
      return
    }
    if (g.type === 'form-face' && g.facePress) {
      if (g.facePress === ed.surface) {
        if (g.dragged && !cancel) this.dragPress(g.facePress, this.point(e).sub(g.from), e.shiftKey)
        g.facePress.end(cancel)
      }
      return
    }
    if (g.type === 'finish-edge') {
      if (g.control && g.control === ed.direct) {
        if (g.dragged && !cancel) {
          const p = this.point(e)
          g.control.move(p.x - g.from.x, p.y - g.from.y, this.scale, e.shiftKey && !g.additive)
        }
        g.control.release(cancel)
      } else if (g.edge && !cancel && !g.dragged && this.pickingSolid()) {
        const last = this.edgeTap
        const quick =
          last &&
          ed.direct &&
          !g.additive &&
          last.device === e.pointerType &&
          e.timeStamp - last.when < 410 &&
          last.point.distanceTo(g.from) <= (e.pointerType === 'touch' ? 12 : 4)
        if (quick && ed.direct?.visibleRoot === g.edge.id) {
          ed.selectBody(this.meshes.find((m) => m.id === g.edge!.id))
          this.edgeTap = undefined
        } else {
          ed.pickDirect(g.edge, g.additive)
          this.edgeTap = { when: e.timeStamp, device: e.pointerType, point: g.from }
        }
      }
      this.refresh()
      return
    }
    if (ed.holes) {
      if (!cancel && g.type === 'hole') {
        const point = this.plane(this.point(e))
        const d = ed.holes
        if (g.boltIndex !== undefined) {
          if (g.dragged && point) ed.setHoles(aimCircle(d, g.boltIndex, [point.x, point.y]))
        } else if (g.holeIndex !== undefined) {
          const next = { ...d, active: g.holeIndex, error: undefined }
          ed.setHoles(g.dragged && point ? placeCenter(next, [point.x, point.y], 0, true) : next)
        } else if (point) ed.setHoles(placeCenter(d, [point.x, point.y], (ed.compact ? 13 : 7) / this.scale))
      }
      this.refresh()
      return
    }
    if (ed.path) {
      if (ed.path.drag) {
        const dragged = g.dragged
        ed.path.endDrag(dragged && !cancel)
        if (dragged) {
          ed.path.hover = undefined
          this.refresh()
          return
        }
      }
      const first = ed.path.selectedStart
      ed.path.hover = ed.path.selectedStart = undefined
      if (g.type === 'path' && !cancel) {
        const reach = (ed.compact || e.pointerType === 'touch' ? 18 : 10) / this.scale
        if (first && g.dragged && this.point(e).distanceTo(g.from) >= 6) ed.path.hit(first, reach)
        const tapped = this.plane(this.point(e), false),
          point = this.plane(this.point(e))
        if (point)
          ed.path.hit([point.x, point.y], reach, tapped && !g.dragged ? [tapped.x, tapped.y] : undefined)
      }
      this.refresh()
      return
    }
    if (ed.tool === 'edges') {
      if (!cancel && !g.dragged && g.type === 'orbit' && ed.edgeOverlay) {
        const key = this.nearestEdge(g.from, ed.compact || e.pointerType === 'touch' ? 19 : 11)
        if (key) ed.edgeOverlay.toggle(key)
        else ed.toast('Tap closer to a visible edge.')
      }
      return
    }
    if (g.type === 'diameter' && g.dragged) {
      ed.finishDiameter(cancel)
      this.refresh()
      return
    }
    if (cancel) {
      if (pulling) this.revertPull(g, reason)
      else ed.end(true)
      this.startPoint = undefined
      this.refresh()
      return
    }
    const p = this.point(e)
    if (g.type === 'point' || g.type === 'edge') {
      this.cursor = undefined
      if (g.blocked) {
        ed.end(true)
        ed.toast(
          g.feature?.rules?.some((r) => r.type === 'fixed' && r.i === ed.vertex)
            ? 'Unpin this point in Constraints to move it.'
            : 'Invalid outline. The point was returned to its start.',
        )
      }
    } else if (g.type === 'region') {
      const d = ed.regions
      if (!g.dragged && d) {
        const hit = this.plane(p, false)
        const area = hit && regionAt(d.areas, [hit.x, hit.y])
        if (area) ed.pickRegion(d.areas.indexOf(area))
      }
    } else if (g.type === 'draw') {
      this.cursor = this.plane(p)
      const f = this.profile()
      if (ed.tool === 'freehand') {
        const shape = recognize(this.stroke, (ed.compact ? 5 : 3) / this.scale)
        const profile = shape?.closed && toShape(shape.curves)
        this.stroke = []
        if (profile) ed.addProfile(profile)
        else ed.toast('Draw one closed shape and finish near your starting point.')
      } else if (ed.tool === 'regular' || ed.tool === 'slot') {
        const profile = this.special()
        if (profile) {
          this.cursor = this.startPoint = undefined
          ed.addProfile(profile)
        }
      } else if (ed.tool === 'polygon' && this.cursor) {
        const next = this.cursor.toArray()
        const first = ed.points[0]
        if (first && ed.points.length >= 3 && this.screen(world(v(...first), ed.workplane)).distanceTo(p) < 16)
          ed.polygon()
        else if (!ed.points.length || v(...ed.points.at(-1)!).distanceTo(this.cursor) > 0.01) {
          ed.points = [...ed.points, next]
          ed.notify()
        }
      } else if (f && f.w >= 0.1 && f.d >= 0.1) {
        this.startPoint = this.cursor = undefined
        ed.sketch(f.x, f.y, f.w, f.d)
      }
    } else if (!g.dragged && g.type !== 'pan' && g.type !== 'axis') {
      if (ed.tool === 'measure') {
        this.measure(p, g.hit)
      } else if (
        g.hit?.object.userData.root &&
        (ed.tool === 'select' || (['extrude', 'fillet', 'chamfer', 'revolve'].includes(ed.tool) && !!ed.sel?.h))
      ) {
        const active = ed.selection
        if (
          !g.arrow ||
          !active ||
          (active.kind === 'face' &&
            g.hit.faceIndex != null &&
            containsTriangle(active, g.hit.object.userData.solid, g.hit.faceIndex))
        )
          this.selectSurface(g.hit, g.from, e)
      } else if (g.feature && !g.arrow) ed.select(g.feature.id)
      else if (!g.arrow && ed.tool !== 'combine') ed.select('')
    }
    // The first corner can exist only in the stage until the opposite point
    // is placed. Let the lesson prompt follow it without editing the design.
    if (g.type === 'draw' && this.startPoint && ed.tutorial && !ed.tutorial.paused) ed.notify()
    if (g.type === 'h' && g.dragged && ed.start) ed.finishPull()
    if (pulling && g.dragged && ed.start && g.feature) {
      // Validate the full-resolution solid before writing history or autosave.
      // The normal render reuses the kernel's cached result. Zero-height
      // sketches and intentional returns to sketch mode remain supported.
      const feature = ed.fs.find((f) => f.id === g.feature!.id)
      if (feature?.h) {
        const body = resultOf(ed.doc, feature).body
        let issue = ''
        try {
          const solids = buildSolids(expand(ed.fs), ed.doc.combines)
          if (!solids.some((solid) => solid.id === body)) issue = 'That distance would remove the entire body.'
        } catch {
          issue = 'The new faces could not form a solid.'
        }
        if (issue) {
          this.revertPull(g, issue, 'Try a smaller change.')
          this.refresh()
          return
        }
      }
    }
    ed.end()
    this.refresh()
  }
  // Promote on pointer-up, not pointer-down. A drag on the second press
  // must still be able to pull a face, and a pinch must never select a body.
  selectSurface(hit: T.Intersection, at: T.Vector2, e: PointerEvent) {
    const mesh = hit.object.userData.solid as SolidMesh
    const tri = hit.faceIndex
    if (tri == null || !hit.face || !mesh) return
    const active = ed.selection
    const last = this.lastTap
    const device = e.pointerType
    const quick =
      last &&
      active &&
      last.selection === active &&
      last.device === device &&
      active.mesh.id === mesh.id &&
      e.timeStamp - last.when < 420 &&
      at.distanceTo(last.at) <= (device === 'touch' ? 14 : 5)
    // If a face was already selected before a double click, its first click
    // promotes it. Do not let the trailing click demote the body again.
    if (quick && active?.kind === 'body') {
      this.lastTap = undefined
      return
    }
    if (active?.kind === 'face' && (containsTriangle(active, mesh, tri) || quick)) {
      ed.selectBody(mesh)
    } else {
      const face = faceSelection(mesh, tri, hit.face.normal.toArray(), hit.point.toArray())
      const support = face?.flat ? this.face(hit) : undefined
      ed.tool = 'select'
      ed.select(this.owner(hit) || mesh.id, false, face, support && reference(support))
    }
    this.lastTap = { when: e.timeStamp, at, device, selection: ed.selection }
  }
  private surfaceAxis(form: FaceEdit) {
    const dir = this.screen(v(...form.normal)).sub(this.screen(v()))
    if (dir.length() < this.scale * 0.2) dir.set(0, -this.scale)
    if (form.shell) dir.negate()
    return dir.setLength(Math.max(dir.length(), this.scale * 0.5))
  }
  private dragPress(form: FaceEdit, delta: T.Vector2, fine: boolean) {
    const axis = this.surfaceAxis(form)
    const value = delta.dot(axis) / axis.lengthSq()
    form.drag(
      value * (fine ? 0.1 : form.shell ? 0.25 : 1),
      fine ? 0.01 : form.shell ? 0.1 : ed.snapping ? Math.min(1, ed.step) : 0.01,
    )
  }
  private radialAxis(grip: DiameterGrip) {
    const dir = this.screen(v(...grip.direction)).sub(this.screen(v()))
    // Looking straight down the radius makes the projection degenerate.
    // Give the grip a stable horizontal drag direction in that view.
    if (dir.length() < 0.25 * this.scale) return new T.Vector2(this.scale, 0)
    return dir.setLength(Math.max(this.scale * 0.5, dir.length()))
  }
  pulledBy(f: Feature, delta: T.Vector2, face?: Face) {
    const dir = this.pullVector(f, face)
    return delta.dot(dir) / dir.lengthSq()
  }
  special() {
    const a = this.startPoint,
      b = this.cursor
    if (!a || !b || a.distanceTo(b) < 0.1) return
    const origin: Pt = [a.x, a.y],
      p: Pt = [b.x, b.y]
    if (ed.tool === 'slot') return toShape(slot(origin, p, ed.slotWidth))
    if (ed.tool === 'regular')
      return toShape(
        regularPolygon(origin, ed.sides, a.distanceTo(b), { rotation: angleOf([b.x - a.x, b.y - a.y]) }),
      )
  }
  profile() {
    const a = this.startPoint,
      b = this.cursor
    if (!a || !b) return
    if (ed.tool === 'circle') {
      // The practice targets describe exact dimensions, even on a coarse grid.
      // Preserve the normal diameter increment for any other gesture.
      const onTarget = this.snapHit?.practiceTarget && ed.tutorial?.id === ed.doc.id && !ed.tutorial.paused
      const step = ed.snapping && !onTarget ? ed.step : 0.01
      const d = round(Math.round((a.distanceTo(b) * 2) / step) * step)
      return { x: a.x, y: a.y, w: d, d }
    }
    const dx = b.x - a.x,
      dy = b.y - a.y,
      w = Math.abs(dx)
    const guided = this.snapHit?.practiceTarget && ed.tutorial?.id === ed.doc.id && !ed.tutorial.paused
    const d =
      !guided && (ed.square || this.drawShift || Math.abs(w - Math.abs(dy)) * this.scale < 10)
        ? w
        : Math.abs(dy)
    return { x: a.x + dx / 2, y: a.y + ((Math.sign(dy) || 1) * d) / 2, w, d }
  }
  projectSnaps() {
    if (!ed.drawing && !ed.path && !ed.holes && ed.tool !== 'vertices') return
    const shapes = ed.fs.filter(
      (f) =>
        !f.hidden &&
        !ed.isExcluded(f) &&
        !(ed.tool === 'vertices' && f.id === ed.doc.selected) &&
        !f.mesh &&
        !f.revolve &&
        (f.plane || 'xy') === ed.workplane &&
        !ed.fs.find((root) => root.id === f.body)?.hidden,
    )
    this.candidates = shapes.flatMap(featureCurves)
    this.centers = shapes.map((f) => ({ p: [f.x, f.y], id: f.id, kind: 'center' }))
    for (const s of ed.doc.paths || [])
      if (!s.hidden && s.plane === ed.workplane && s.id !== ed.path?.item.id) {
        this.candidates.push(...withoutText(s.curves))
        if (s.sketch) this.centers.push(...places(s.sketch))
      }
    if (ed.face) {
      for (const loop of [ed.face.outline, ...(ed.face.openings ?? [])])
        for (const curve of loop) this.candidates.push(curve)
      this.centers.push({ p: ed.face.center, id: 'face', kind: 'center' })
    }
  }
  lastSection?: typeof ed.section
  private adjustPlane({ field, start, gain }: GuideControl, delta: T.Vector2, fine: boolean) {
    if (!ed.construction) return
    const step = fine ? 0.01 : field === 'angle' ? 1 : ed.snapping ? Math.min(ed.step, 1) : 0.1
    const limit = field === 'angle' ? 360 : 10000
    const amount = start + delta.dot(gain) * (fine ? 0.1 : 1)
    ed.construction[field] = round(clamp(Math.round(amount / step) * step, -limit, limit))
    ed.notify()
  }
  private previewOffset({ start, gain }: AlignControl, delta: T.Vector2, fine: boolean) {
    if (!ed.alignment) return
    const step = fine ? 0.01 : ed.snapping ? Math.min(ed.step, 1) : 0.1
    const amount = start + delta.dot(gain) * (fine ? 0.1 : 1)
    ed.alignment.gap = round(clamp(Math.round(amount / step) * step, -10000, 10000))
    ed.notify()
  }
  private placeAlignment(p: T.Vector2) {
    const state = ed.alignment
    if (!state || state.slot === 'review') return
    const hit = this.pick(p)
    const seed = this.directAt(p, this.touchInput, hit)
    let ref: AlignRef | undefined
    try {
      if (seed?.diameter) {
        const mesh = this.meshes.find((m) => m.id === seed.id)
        if (mesh) ref = alignRim(mesh, seed)
      }
      if (!ref && hit?.object.userData.solid && hit.face) {
        const selection = faceSelection(
          hit.object.userData.solid as SolidMesh,
          hit.faceIndex ?? 0,
          hit.face.normal.toArray(),
          hit.point.toArray(),
        )
        if (selection) ref = alignFace(selection)
      }
      if (!ref) throw Error('Pick a flat face or the edge of a circle.')
      ed.setAlignment(setReference(state, nativeReference(ed.doc, ref)))
    } catch (e) {
      ed.setAlignment({ error: e instanceof Error ? e.message : 'Pick a flat face or a circular rim.' })
    }
  }
  private placeGuide(p: T.Vector2) {
    const draft = ed.construction
    if (!draft) return
    const hit = this.pick(p)
    if (draft.mode === 'points') {
      let best = this.touchInput ? 22 : 15
      let corner: T.Vector3 | undefined
      // Prefer the nearest visible vertex. A tap inside a face accepts
      // that actual surface position, never a point on a hidden far wall.
      for (const mesh of this.meshes) {
        if (hit && hit.object.userData.root !== mesh.id) continue
        for (let i = 0; i < mesh.edges.length; i += 3) {
          const end = v().fromArray(mesh.edges, i)
          const dist = this.screen(end).distanceTo(p)
          if (dist > best || (hit && end.distanceTo(hit.point) * this.scale > best * 3 + 1)) continue
          if (
            Math.abs(best - dist) < 0.001 &&
            corner &&
            corner.distanceTo(this.cam.position) < end.distanceTo(this.cam.position)
          )
            continue
          corner = end
          best = dist
        }
      }
      const point = corner ?? hit?.point ?? this.plane(p)
      if (!point) return ed.toast('Tap three points on the model or grid.')
      if (draft.points.length >= 3) draft.points = []
      if (draft.points.some((q) => point.distanceTo(v(...q)) < 1e-5)) return ed.toast('Tap a different point.')
      draft.points.push(point.toArray())
    } else if (draft.mode === 'tilt' && draft.axis === 'edge') {
      const edge = this.directAt(p, this.touchInput, hit)
      if (!edge) return ed.toast('Tap a straight edge in the starting plane.')
      const start = v().fromArray(edge.points),
        end = v().fromArray(edge.points, edge.points.length - 3)
      if (Math.abs(start.distanceTo(end) - edge.length) > 0.0001) return ed.toast('Choose a straight edge.')
      draft.edge = { start: start.toArray(), end: end.toArray() }
    } else {
      const face = this.face(hit)
      if (!face) return ed.toast('Pick a flat face or choose a plane from the list.')
      draft[draft.slot] = fromFace(face)
      if (draft.slot === 'first' && draft.mode === 'midway') draft.slot = 'second'
      draft.edge = undefined
    }
    ed.notify()
  }
  measure(p: T.Vector2, hit?: T.Intersection) {
    const mode = ed.measureMode,
      solid = hit?.object.userData.root
    const mesh = this.meshes.find((m) => m.id === solid)
    if (mode === 'edges' || mode === 'faces') {
      let found: Inspection | undefined
      if (mode === 'faces') {
        if (mesh && hit?.faceIndex != null) found = pickPatch(mesh, hit.faceIndex)
        if (!found) return ed.toast('Tap a flat surface on a solid.')
      } else {
        let best = Infinity,
          index = -1,
          winner: SolidMesh | undefined
        const max = ed.compact || this.touchInput ? 20 : 12
        const a = v(),
          b = v()
        for (const m of mesh ? [mesh] : this.meshes) {
          for (let i = 0; i < m.edges.length; i += 6) {
            a.fromArray(m.edges, i)
            b.fromArray(m.edges, i + 3)
            const u = this.screen(a),
              seg = this.screen(b).sub(u)
            if (seg.lengthSq() < 0.0001) continue
            const d = p.clone().sub(u)
            const t = clamp(d.dot(seg) / seg.lengthSq(), 0, 1)
            const pixels = d.addScaledVector(seg, -t).length()
            if (pixels > max) continue
            const point = a.lerp(b, t)
            // At a silhouette the pointer can land just beyond the solid. Break
            // projected ties by depth, favoring the end closest to the camera.
            const depth =
              mesh && hit
                ? point.distanceTo(hit.point) * this.scale
                : point.distanceTo(this.cam.position) * 0.00001
            if (mesh && depth > max * 3) continue
            const score = pixels + depth * 0.18
            if (score < best) {
              best = score
              index = i / 6
              winner = m
            }
          }
        }
        found = winner && pickEdge(winner, index)
        if (!found) return ed.toast('Tap closer to a visible edge.')
      }
      ed.inspections = ed.inspections.length === 1 ? [ed.inspections[0], found] : [found]
    } else {
      let pt = hit?.point.clone() || this.plane(p)
      let near = ed.compact || this.touchInput ? 17 : 13
      for (const m of mesh ? [mesh] : this.meshes) {
        for (let i = 0; i < m.edges.length; i += 3) {
          const end = v().fromArray(m.edges, i)
          const dist = this.screen(end).distanceTo(p)
          if (dist > near) continue
          if (hit && end.distanceTo(hit.point) * this.scale > near * 3 + 1) continue
          if (
            !hit &&
            pt &&
            Math.abs(near - dist) < 0.0001 &&
            pt.distanceTo(this.cam.position) < end.distanceTo(this.cam.position)
          )
            continue
          pt = end
          near = dist
        }
      }
      if (!pt) return
      const limit = mode === 'angle' ? 3 : 2
      if (ed.points.length >= limit) ed.points = []
      if (mode === 'angle' && ed.points.length && pt.distanceTo(v(...ed.points.at(-1)!)) < 1e-7)
        return ed.toast('Pick a different point.')
      ed.points = [...ed.points, pt.toArray()]
    }
    ed.status = ''
    ed.notify()
  }
  markPatches() {
    for (const child of this.solids.children) {
      if (!(child instanceof T.Mesh)) continue
      const sel = child.geometry.getAttribute('sel') as T.BufferAttribute
      sel.array.fill(0)
      ed.inspections.forEach((item, i) => {
        if (item.kind !== 'face' || item.id !== child.userData.root) return
        for (const t of item.triangles) sel.array.fill(i ? 0.52 : 1, t * 3, t * 3 + 3)
      })
      sel.needsUpdate = true
    }
    this.marked = ed.inspections
  }
  // Change selection without rebuilding geometry, shaders or snap indices.
  // Face and body clicks on the same feature can leave doc.selected unchanged.
  paintSelection() {
    const selection = ed.highlighted
    for (const obj of this.solids.children) {
      if (!(obj instanceof T.Mesh)) continue
      const mesh = obj.userData.solid as SolidMesh
      const attr = obj.geometry.getAttribute('sel') as T.BufferAttribute
      const active = selection?.mesh.id === mesh.id
      if (!active && this.painted?.mesh.id !== mesh.id) continue
      obj.material.uniforms.selectedPatch.value = active && selection.kind === 'face' ? selection.patch : -1
      // Face changes only set a uniform. The body tint covers every triangle.
      if (this.painted?.kind === 'body' || selection?.kind === 'body') {
        attr.array.fill(active && selection?.kind === 'body' ? -1 : 0)
        attr.needsUpdate = true
      }
      const wire = obj.userData.wire as T.LineSegments<T.BufferGeometry, T.LineBasicMaterial>
      wire.material.color.set(active && selection.kind === 'body' ? 0x0b3898 : 0x27374e)
    }
    this.painted = selection
  }
  rebuild() {
    this.hoveredEdge = undefined
    this.hover = undefined
    this.hoverPoint = undefined
    this.painted = undefined
    this.marked = undefined

    this.displayedFit = undefined
    this.lastSection = ed.section
    const fs = expand(ed.evaluation)
    this.projectSnaps()
    const sel = ed.profilePull
      ? ed.profilePull.preview?.features.find((f) => f.id === ed.profilePull?.preview?.selected)
      : ed.sel
    const prior = ed.visibleError
    try {
      this.meshes = buildSolids(fs, ed.combines, !!ed.start, ed.section).filter(
        (mesh) => !ed.excluded.has(mesh.id),
      )
      ed.visibleError = ''
    } catch (err) {
      this.meshes = []
      ed.visibleError = 'This geometry could not be built. Adjust dimensions or undo.'
      console.warn(err)
    }
    if (ed.renewFace && !ed.start) {
      const prev = ed.renewFace
      ed.renewFace = undefined
      const mesh = this.meshes.find((m) => m.id === prev.mesh.id)
      const support = ed.selectedFace
      if (support && !ed.selection) {
        ed.selection = mesh ? refreshFace(mesh, prev, support) : undefined
        if (!ed.selection) ed.touched = undefined
        ed.notify()
      }
    }
    dispose(this.solids)
    dispose(this.others)
    for (const m of this.meshes) {
      const geo = new T.BufferGeometry()
      const f = ed.visibleFeatures.find((f) => f.id === m.id)!
      const material = surface(this.depth.depthTexture!, this.size, m.otherSide ? '#6398d9' : f.color)
      const selected = new Float32Array(m.positions.length / 3)
      const cavity = new Float32Array(m.positions.length / 3)
      const cutters = new Set(ed.fs.filter((f) => f.op === 'cut').map((f) => f.id))
      for (let i = 0; i < m.owners.length; i++)
        if (cutters.has(m.owners[i].split('~')[0])) cavity.fill(1, 3 * i, 3 * i + 3)
      geo.setAttribute('cavity', new T.BufferAttribute(cavity, 1))
      const patchIds = new Float32Array(selected.length)
      if (m.patches) for (let i = 0; i < m.patches.length; i++) patchIds.fill(m.patches[i], 3 * i, 3 * i + 3)
      geo.setAttribute('patchId', new T.BufferAttribute(patchIds, 1))
      if (ed.section)
        markFace(selected, m, m.otherSide ? { ...ed.section, flip: !ed.section.flip } : ed.section)
      const highlight =
        !ed.section &&
        !ed.selection &&
        !ed.direct &&
        !ed.surface &&
        !ed.holes &&
        ed.tool !== 'edges' &&
        ed.tool !== 'sweep' &&
        ed.tool !== 'loft' &&
        !ed.inPlane &&
        ed.tool !== 'combine' &&
        ed.tool !== 'measure'
      const touched = ed.selectedFace
      const height = (plane: Plane | undefined) => {
        const [x, y, z] = frameOf(plane).z
        return (a: Float32Array, i: number) => a[i] * x + a[i + 1] * y + a[i + 2] * z
      }
      const over = height(touched?.plane),
        above = height(sel?.plane)
      if (ed.batch && !ed.batch.preview && ed.batch.ids.includes(m.id))
        selected.fill(m.id === ed.batch.ids[0] ? -1 : -2)
      else if (ed.movingBody && sel?.id === m.id) selected.fill(0.48)
      else if (sel && highlight) {
        for (let i = 0; i < m.owners.length; i++) {
          if (m.owners[i].split('~')[0] !== sel.id) continue
          const k = 9 * i,
            level = above(m.positions, k)
          const top =
            Math.abs(above(m.positions, k + 3) - level) < 1e-4 &&
            Math.abs(above(m.positions, k + 6) - level) < 1e-4 &&
            above(m.normals, k) > 0.8
          const on =
            touched &&
            m.owners[i] === touched.of &&
            over(m.normals, k) * touched.side > 0.99 &&
            [0, 3, 6].every((j) => Math.abs(over(m.positions, k + j) - touched.level) < 0.02)
          const weight =
            touched && ed.tool === 'select'
              ? on
                ? 1
                : 0
              : sel.mesh || sel.revolve
                ? ed.tool === 'move'
                  ? 0.56
                  : 0.31
                : sel.op === 'cut'
                  ? 0.72
                  : top
                    ? 1
                    : ed.tool === 'move'
                      ? 0.56
                      : 0
          selected.fill(weight, 3 * i, 3 * i + 3)
        }
      }
      if (ed.alignment) {
        const { moving, fixed } = ed.alignment
        const ref =
          m.id === fixed?.id ? fixed : m.id === moving?.id && !ed.alignmentPreview ? moving : undefined
        if (m.id === ed.alignmentPreview?.selected) selected.fill(-1)
        else if (ref && ref.patch !== undefined && m.patches)
          for (let i = 0; i < m.owners.length; i++) {
            if (m.patches[i] === ref.patch) selected.fill(ref === moving ? -1 : -2, i * 3, i * 3 + 3)
          }
      }
      geo.setAttribute('position', new T.BufferAttribute(m.positions, 3))
      geo.setAttribute('normal', new T.BufferAttribute(m.normals, 3))
      geo.setAttribute('sel', new T.BufferAttribute(selected, 1))
      const body = new T.Mesh(geo, material)
      body.userData.solid = m
      body.userData.owners = m.owners
      body.userData.root = m.id
      material.uniforms.ghost.value = ed.wire && !ed.section
      material.transparent = ed.wire && !ed.section
      this.solids.add(body)
      const lines = new T.BufferGeometry()
      lines.setAttribute('position', new T.BufferAttribute(m.edges, 3))
      const wire = new T.LineSegments(
        lines,
        new T.LineBasicMaterial({
          color: 0x27374e,
          transparent: true,
          opacity: 0.83,
          depthTest: !ed.wire || !!ed.section,
          depthWrite: false,
        }),
      )
      if (ed.section?.split?.both) {
        const v = ed.section,
          { gap, spread } = ed.section.split
        const apart = gap || (spread ? v.bounds.diagonal * 0.17 : 0)
        const offset = (planeSign(v) * (m.otherSide ? -1 : 1) * apart) / 2
        body.position.setComponent(v.axis, offset)
        wire.position.copy(body.position)
      }
      body.userData.wire = wire
      wire.renderOrder = 3
      this.others.add(wire)
      if (
        !ed.section &&
        !ed.fitCheck &&
        !ed.alignment &&
        !ed.wire &&
        !f.mesh &&
        !ed.combines.some((c) => c.a === m.id && !c.hidden) &&
        !f.revolve &&
        (!f.plane || f.plane === 'xy') &&
        Math.abs(f.z) < 0.01 &&
        f.shape !== 'polygon'
      ) {
        const level = Math.min(f.w, f.d) * 0.17
        const shadow = new T.Mesh(
          new T.PlaneGeometry(f.w + level * 6, f.d + level * 6),
          shadowMaterial(f.w, f.d, f.shape === 'circle' ? f.w / 2 : f.radius, level),
        )
        shadow.rotation.z = (f.rotation * PI) / 180
        shadow.position.set(f.x, f.y, -0.025)
        shadow.renderOrder = -5
        shadow.userData.floor = true
        this.others.add(shadow)
      }
    }
    for (const f of fs) {
      if (
        ed.section ||
        ed.fitCheck ||
        ed.alignment ||
        ed.tool === 'regions' ||
        (ed.tool === 'vertices' && f.id === sel?.id) ||
        ed.isExcluded(f) ||
        f.hidden ||
        f.h ||
        ed.fs.find((a) => a.id === f.body)?.hidden
      )
        continue
      const loops = outlines(f),
        id = f.id.split('~')[0]
      const flat = (points: T.Vector3[]) => points.map((p) => new T.Vector2(p.x, p.y))
      const shapes = loops.filter((o) => !o.hole).map((o) => new T.Shape(flat(o.points)))
      for (const { points } of loops.filter((o) => o.hole)) {
        const [p] = flat(points),
          around = shapes.filter((s) =>
            inRing(
              [p.x, p.y],
              s.getPoints().map((q) => [q.x, q.y]),
            ),
          ),
          size = (s: T.Shape) => Math.abs(T.ShapeUtils.area(s.getPoints()))
        around.sort((a, b) => size(a) - size(b))[0]?.holes.push(new T.Path(flat(points)))
      }
      const fill = new T.Mesh(
        new T.ShapeGeometry(shapes),
        new T.MeshBasicMaterial({
          color: 0x4788ff,
          transparent: true,
          opacity: 0.25,
          side: T.DoubleSide,
          depthTest: false,
          depthWrite: false,
        }),
      )
      fill.position.copy(world(v(0, 0, f.z), f.plane))
      const { x, y, z } = frameOf(f.plane)
      fill.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(v(...x), v(...y), v(...z)))
      fill.userData.sketch = id
      fill.renderOrder = 4
      this.others.add(fill)
      for (const { points } of loops) {
        const wire = new T.LineLoop(
          new T.BufferGeometry().setFromPoints(points.map((p) => world(p, f.plane))),
          new T.LineBasicMaterial({ color: 0x2563ed, depthTest: false, transparent: true }),
        )
        wire.renderOrder = 5
        this.others.add(wire)
      }
    }
    if (ed.tool === 'combine' && ed.combo?.b && ed.preview && !this.meshes.find((m) => m.id === ed.combo!.a))
      ed.visibleError = 'Empty result. Try moving the shapes or swapping their order.'
    if (!ed.section && !ed.start && !ed.excluded.size && ed.evaluation === ed.fs) {
      const issues = throughSeats(ed.fs, this.meshes)
      const map = new Map<string, string>()
      for (const [owner, hole] of issues) map.set(hole.id, seatMessage(new Map([[owner, hole]])))
      const changed =
        map.size !== ed.seatProblems.size || [...map].some(([id, msg]) => ed.seatProblems.get(id) !== msg)
      ed.seatProblems = map
      if (changed && map.size) ed.toast(seatMessage(issues))
      else if (changed) ed.notify()
    }
    if (prior !== ed.visibleError || ed.section || ed.tool === 'measure') ed.notify()
  }
  render() {
    if (this.lastTool !== ed.tool || this.lastId !== ed.doc.id) {
      this.startPoint = this.cursor = undefined
      this.edgeHover = ''
      this.lastTool = ed.tool
      this.lastId = ed.doc.id
    }
    this.camera()
    const key = JSON.stringify([
      ed.combines,
      ed.batch?.ids,
      !!ed.fitCheck,
      ed.alignment?.slot,
      ed.alignment?.moving?.id,
      ed.alignment?.moving?.patch,
      ed.alignment?.fixed?.id,
      ed.alignment?.fixed?.patch,
      ed.alignment?.before,
      [...ed.excluded],
      ed.workplane,
      ed.direct ? 'edge' : ed.selection ? null : ed.doc.selected,
      ed.selection ? undefined : ed.touched,
      ed.face && reference(ed.face),
      ed.tool,
      ed.movingBody,
      ed.wire,
      !!ed.start,
    ])
    if (key !== this.lastKey || this.lastSection !== ed.section || this.lastFs !== ed.visibleFeatures) {
      this.lastFs = ed.visibleFeatures
      this.lastKey = key
      this.rebuild()
    }
    if (this.displayedFit !== ed.fitCheck || (!ed.fitCheck && this.fitMarkers.children.length)) {
      dispose(this.fitMarkers)
      this.displayedFit = ed.fitCheck
      if (ed.fitCheck) markFit(this.solids, this.fitMarkers, ed.fitCheck)
    }
    const plan = ed.alignmentPreview
    const drag = this.gesture?.offsetControl
    if (drag && plan && ed.alignment) {
      // Move the rendered body during the drag. Rebuild CAD data at release,
      // avoiding a full re-tessellation of an imported assembly per event.
      const body = this.solids.children.find((o) => o.userData.root === plan.selected)
      if (body) {
        body.position.fromArray(plan.normal).multiplyScalar(ed.alignment.gap - drag.start)
        body.userData.wire?.position.copy(body.position)
      }
    }
    if (this.painted !== ed.highlighted) this.paintSelection()
    if (this.lastTap && this.lastTap.selection !== ed.selection) this.lastTap = undefined
    if (ed.tool === 'measure' && this.marked !== ed.inspections) this.markPatches()
    const pitch = ed.step * Math.pow(5, Math.ceil(Math.log(11 / (ed.step * this.scale)) / Math.log(5)))
    this.grid.material.uniforms.pitch.value = pitch
    this.grid.material.uniforms.strength.value = clamp(Math.abs(sin(this.el)) * 4, 0, 1)
    const pl = ed.inPlane ? ed.workplane : 'xy'
    const center = local(this.target.clone(), pl)
    center.z = ed.inPlane ? ed.plane + (ed.face ? ed.face.side * 0.023 : -0.01) : -0.03
    this.grid.position.copy(world(center, pl))
    this.grid.quaternion.setFromRotationMatrix(
      new T.Matrix4().makeBasis(
        ...([v(1), v(0, 1), v(0, 0, 1)].map((p) => world(p, pl)) as [T.Vector3, T.Vector3, T.Vector3]),
      ),
    )
    this.grid.material.uniforms.origin.value.set(center.x, center.y)
    if (ed.inPlane) this.grid.material.uniforms.strength.value = 1
    this.grid.scale.setScalar((Math.max(this.width, this.height) * 100) / this.scale)
    this.grid.visible = false
    this.fitMarkers.visible = false
    this.others.visible = false
    this.renderer.setRenderTarget(this.depth)
    this.scene.overrideMaterial = this.plain
    this.renderer.render(this.scene, this.cam)
    this.renderer.setRenderTarget(null)
    this.scene.overrideMaterial = null
    this.grid.visible = ed.grid && (ed.inPlane || this.el >= 0)
    this.fitMarkers.visible = true
    this.others.visible = true
    for (const obj of this.others.children) if (obj.userData.floor) obj.visible = this.el > 0.04
    for (const obj of this.solids.children as T.Mesh<T.BufferGeometry, T.ShaderMaterial>[]) {
      obj.material.uniforms.hoverPatch.value =
        this.hover && obj.userData.solid === this.hover.mesh && !ed.panel ? this.hover.patch : -1
      obj.material.uniforms.range.value =
        (this.cam.far - this.cam.near) * this.scale * this.renderer.getPixelRatio()
      obj.material.uniforms.ao.value = clamp(this.scale * 8, 10, 70) * this.renderer.getPixelRatio()
    }
    this.renderer.render(this.scene, this.cam)
    this.overlay()
    this.orientation()
  }
  orientation() {
    const right = v(1).applyQuaternion(this.cam.quaternion)
    const up = this.cam.up
    const forward = v(0, 0, 1).applyQuaternion(this.cam.quaternion)
    const x = v(1),
      y = v(0, 1),
      z = v(0, 0, 1)
    const pt = (p: T.Vector3) => [58 + p.dot(right) * 24, 58 - p.dot(up) * 24]
    const faces: [string, T.Vector3, T.Vector3, T.Vector3, string][] = [
      ['top', z, x, y, '#ffffff'],
      ['front', y.clone().negate(), x, z, '#edf1f7'],
      ['right', x, y, z, '#d9e1ed'],
      ['bottom', z.clone().negate(), x, y.clone().negate(), '#e6ebf3'],
      ['back', y, x.clone().negate(), z, '#e6ebf3'],
      ['left', x.clone().negate(), y.clone().negate(), z, '#e6ebf3'],
    ]
    let html = ''
    for (const [name, n, h, k, color] of faces) {
      if (forward.dot(n) < 0.001) continue
      const [a, b] = pt(n)
      html +=
        '<g data-face="' +
        name +
        '" transform="matrix(' +
        [right.dot(h), -up.dot(h), -right.dot(k), up.dot(k), a, b].join(' ') +
        ')"><rect x="-24" y="-24" width="48" height="48" rx="2" fill="' +
        color +
        '" stroke="#9aa9bf" vector-effect="non-scaling-stroke"/><text x="0" y="3.8" text-anchor="middle" fill="#4b5a70" font-size="10" font-weight="650">' +
        name.toUpperCase() +
        '</text></g>'
    }
    this.cube.innerHTML = html
    const axes = [
      ['X', x, '#dc5360'],
      ['Y', y, '#249a78'],
      ['Z', z, '#2966e5'],
    ] as const
    document.getElementById('triad')!.innerHTML =
      axes
        .map(([label, dir, color]) => {
          const i = dir.dot(right),
            j = -dir.dot(up)
          if (Math.hypot(i, j) < 0.19) return ''
          return (
            '<g transform="translate(46 50)"><line x2="' +
            i * 32 +
            '" y2="' +
            j * 32 +
            '" stroke="' +
            color +
            '" stroke-width="1.7" stroke-linecap="round"/><text x="' +
            i * 42 +
            '" y="' +
            (j * 42 + 4) +
            '" text-anchor="middle" font-size="12" font-weight="660" fill="' +
            color +
            '">' +
            label +
            '</text></g>'
          )
        })
        .join('') + '<circle cx="46" cy="50" r="3" fill="#708099"/>'
  }
  transformHandles(f: Feature) {
    const center = this.screen(this.origin(f))
    const length = ed.compact ? 64 : 84
    let parts = ''
    const angles: number[] = []
    for (const [axis, col] of [
      ['x', '#dd4759'],
      ['y', '#139974'],
      ['z', '#2668ef'],
    ]) {
      const d = this.direction(f, axis)
      if (d.length() / this.scale < 0.135) continue
      d.normalize()
      angles.push(d.angle())
      const target = d.clone().multiplyScalar(length)
      const tx = target.x,
        ty = target.y
      parts +=
        '<g data-axis="' +
        axis +
        '" style="pointer-events:all;cursor:grab;touch-action:none"><line pointer-events="stroke" stroke="transparent" stroke-width="34" stroke-linecap="round" x2="' +
        tx +
        '" y2="' +
        ty +
        '"/><line stroke="white" stroke-width="6" x2="' +
        tx +
        '" y2="' +
        ty +
        '"/><line stroke="' +
        col +
        '" stroke-width="3" x2="' +
        tx +
        '" y2="' +
        ty +
        '"/><circle cx="' +
        tx +
        '" cy="' +
        ty +
        '" r="13" fill="' +
        col +
        '" stroke="white" stroke-width="2"/><text x="' +
        tx +
        '" y="' +
        (ty + 4) +
        '" text-anchor="middle" font-size="11" font-weight="700" fill="white">' +
        axis.toUpperCase() +
        '</text></g>'
    }
    if (!f.revolve && (!ed.movingBody || !f.h || (resultRoot(ed.doc, f) && !resultGroup(ed.doc, [f]).locked))) {
      angles.sort((a, b) => a - b)
      let best = -1,
        angle = 0
      angles.forEach((a, i) => {
        const delta = (angles[i + 1] ?? angles[0] + 2 * PI) - a
        if (delta > best) {
          best = delta
          angle = a + delta / 2
        }
      })
      const x = cos(angle) * length,
        y = sin(angle) * length
      parts +=
        '<g data-axis="rotate" transform="translate(' +
        x +
        ' ' +
        y +
        ')" style="pointer-events:all;cursor:grab;touch-action:none"><circle r="14" fill="white" stroke="#9eacc5"/><path d="M5 -2A6 6 0 1 0 6 2 M6 -7V-1H0" fill="none" stroke="#25477d" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"/></g>'
    }
    return (
      '<g transform="translate(' +
      center.x +
      ' ' +
      center.y +
      ')" style="filter:drop-shadow(0 2px 2px #16264028)">' +
      parts +
      '<circle r="6" fill="#fff" stroke="#41526d" stroke-width="2"/></g>'
    )
  }
  private alignmentOverlay() {
    this.alignControl = undefined
    const state = ed.alignment
    if (!state) return ''
    const plan = ed.alignmentPreview
    const drag = this.gesture?.offsetControl
    const shift = plan && drag ? v(...plan.normal).multiplyScalar(state.gap - drag.start) : v()
    const parts: string[] = []
    const screen = (p: AlignRef['center']) => this.screen(v(...p))
    for (const ref of [state.fixed, state.moving]) {
      if (!ref) continue
      const moving = ref === state.moving
      const project = (p: AlignRef['center']) =>
        moving && plan ? this.screen(v(...moveAligned(plan.motion, p)).add(shift)) : screen(p)
      const color = moving ? '#175ff0' : '#e8810a'
      const { x, y } = project(state.mode === 'points' ? ref.tap : ref.center)
      if (ref.ring) {
        const points = ref.ring.map((p) => project(p).toArray().join(',')).join(' ')
        parts.push(
          '<polyline points="' +
            points +
            '" fill="none" stroke="' +
            color +
            '" stroke-width="3" stroke-linejoin="round"/>',
        )
      }
      const r = moving ? 5 : 9
      parts.push(
        '<g transform="translate(' +
          x +
          ' ' +
          y +
          ')" data-reference="' +
          (moving ? 'moving' : 'fixed') +
          '"><circle r="' +
          (r + 1) +
          '" stroke="white" fill="none" stroke-width="4"/><circle r="' +
          r +
          '" stroke="' +
          color +
          '" stroke-width="3" fill="' +
          (moving ? 'white' : 'none') +
          '"/></g>',
      )
    }
    if (state.moving && state.fixed) {
      const a = plan ? this.screen(v(...plan.end).add(shift)) : screen(state.moving.center)
      const b = screen(plan ? plan.anchor : state.fixed.center)
      if (a.distanceTo(b) > 9)
        parts.unshift(
          '<line x1="' +
            a.x +
            '" y1="' +
            a.y +
            '" x2="' +
            b.x +
            '" y2="' +
            b.y +
            '" stroke="#2757c4" stroke-width="2" stroke-dasharray="5 4"/>',
        )
    }
    if (plan) {
      const origin = this.screen(v(...plan.end).add(shift))
      const dir = screen(plan.normal).sub(this.screen(v()))
      if (dir.length() < this.scale * 0.28) dir.set(0, -this.scale)
      const gain = dir.clone().divideScalar(dir.lengthSq())
      const at = origin.clone().addScaledVector(dir.normalize(), 55)
      at.set(clamp(at.x, 33, this.width - 33), clamp(at.y, 36, this.height - 36))
      this.alignControl = { at, gain, start: state.gap }
      const angle = 90 + (Math.atan2(dir.y, dir.x) * 180) / Math.PI
      const left = at.x + 110 > this.width
      const x = left ? -55 : 55
      parts.push(
        '<line x1="' +
          origin.x +
          '" y1="' +
          origin.y +
          '" x2="' +
          at.x +
          '" y2="' +
          at.y +
          '" stroke="#205cf7" stroke-width="2"/><g transform="translate(' +
          at.x +
          ' ' +
          at.y +
          ')"><g data-align="gap" transform="rotate(' +
          angle +
          ')"><circle r="15" fill="#1c5de4" stroke="white" stroke-width="2"/><path d="M-5 -3 L0 -8 L5 -3 M-5 3 L0 8 L5 3" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/></g><rect x="' +
          (x - 36) +
          '" y="-12" width="72" height="24" rx="7" fill="white" stroke="#ccdafa"/><text x="' +
          x +
          '" y="4" text-anchor="middle" font-size="11" font-weight="600" fill="#1448af">' +
          round(state.gap) +
          ' mm</text></g>',
      )
    }
    return parts.join('')
  }
  overlay() {
    if (ed.fitCheck || ed.alignment) {
      this.handles.innerHTML = ''
      const lesson = ed.tutorial
      let html = this.alignmentOverlay()
      if (
        lesson?.id === ed.doc.id &&
        !lesson.paused &&
        lesson.task === 'align' &&
        ed.alignment &&
        ed.alignment.slot !== 'review'
      ) {
        const stem = ed.fs.find((f) => f.name === 'Gauge stem'),
          boss = ed.fs.find((f) => f.name === 'Angled boss')
        if (stem && boss) {
          const positions = [
            world(v(stem.x + 4, stem.y, stem.z + stem.h), stem.plane),
            world(v(4.1, 0, boss.z + boss.h), boss.plane),
          ]
          html += overlayShapes(
            [
              [0, 0],
              [1, 0],
            ],
            ([n]) => this.screen(positions[n]).toArray(),
            'align',
            0,
          )
        }
      }
      this.layer.innerHTML = this.drawn = html
      this.gizmo.style.display = this.edgeGrip.style.display = this.surfaceGrip.style.display = 'none'
      return
    }
    const profile = ed.profilePull
    const f = profile
      ? {
          ...profile.anchor,
          z: profile.anchor.z + profile.distance * (ed.regions?.face?.side ?? 1),
          op: 'new' as const,
        }
      : ed.sel
    this.handles.innerHTML = ed.tool === 'move' && f && !f.hidden ? this.transformHandles(f) : ''
    let html = ''
    const pt = (v3: T.Vector3) => this.screen(v3).toArray().join(',')
    const path = (arr: T.Vector3[], fill = 'none', open = false, color = '#2864f2', weight = 2) =>
      '<polyline points="' +
      arr.map(pt).join(' ') +
      (open ? '' : ' ' + pt(arr[0])) +
      '" fill="' +
      fill +
      '" stroke="' +
      color +
      '" stroke-linejoin="round" stroke-width="' +
      weight +
      '"/>'
    const dot = (p: T.Vector3, r = 4) =>
      '<circle cx="' +
      this.screen(p).x +
      '" cy="' +
      this.screen(p).y +
      '" r="' +
      r +
      '" stroke="#2864f2" stroke-width="2" fill="white"/>'
    const label = (p: T.Vector2, text: string) => {
      const w = text.length * 7.6 + 18
      return (
        '<g transform="translate(' +
        clamp(p.x, w / 2 + 4, this.width - w / 2 - 4) +
        ' ' +
        clamp(p.y, 18, this.height - 18) +
        ')"><rect x="' +
        -w / 2 +
        '" y="-14" width="' +
        w +
        '" height="28" rx="7" fill="#235be6"/><text x="0" y="4" fill="white" font-size="12" font-weight="600" text-anchor="middle">' +
        text +
        '</text></g>'
      )
    }
    const diameter = ed.diameter
    this.gizmo.classList.toggle('diameter-grip', !!diameter)
    const show =
      f &&
      !ed.selectedBody &&
      !ed.direct &&
      !ed.surface &&
      (ed.selection?.kind !== 'face' || !!ed.grabbed || ed.pullTop || !!diameter) &&
      (!f.through || !!ed.grabbed || !!diameter) &&
      !ed.holes &&
      (!f.drill || !!diameter) &&
      !f.mesh &&
      !f.revolve &&
      !f.hidden &&
      !ed.inPlane &&
      !ed.fs.find((a) => a.id === f.body)?.hidden &&
      !['construction', 'sweep', 'edges', 'loft', 'section', 'combine', 'measure', 'move'].includes(ed.tool) &&
      !ed.wire
    this.gizmo.style.display = show ? 'flex' : 'none'
    if (f && show) {
      const finish = ed.tool === 'chamfer' || ed.tool === 'fillet'
      const down = f.op === 'cut' && !!f.support
      const side = faceOf(ed.fs, f.on, f.plane)?.side ?? 1
      const grip = ed.grabbed
      this.gizmo.classList.toggle('down', down && !f.on && !grip && !diameter)
      const ctr = grip ? v(...grip.center, grip.level) : v(f.x, f.y, f.z + (down === side > 0 ? 0 : f.h))
      if (f.pattern && !grip) {
        const [x, y] = offsets(f)[0]
        ctr.x += x
        ctr.y += y
      }
      if (finish) ctr.x += f.w * 0.36
      const p = diameter ? this.screen(v(...diameter.point)) : this.screen(world(ctr, grip?.plane ?? f.plane))
      if (!finish && !grip && !diameter && f.id === 'boss') {
        p.y -= f.d * 0.355 * this.scale * Math.sin(this.el)
      }
      const arrow = this.gizmo.querySelector<HTMLElement>('.arrow')!
      const input = this.gizmo.querySelector<HTMLElement>('.number-box')
      const axis = diameter
        ? this.radialAxis(diameter).normalize()
        : this.pullVector(f, grip)
            .normalize()
            .multiplyScalar(!grip && down ? -1 : 1)
      if (!finish && (diameter || grip || f.on || (f.plane && f.plane !== 'xy'))) {
        const angle = Math.atan2(axis.x, -axis.y)
        arrow.style.transformOrigin = '22px 78px'
        arrow.style.top = '-78px'
        arrow.style.transform = 'rotate(' + angle + 'rad)'
        arrow.style.cursor = Math.abs(axis.x) > 0.65 ? 'ew-resize' : 'ns-resize'
        const normal = new T.Vector2(-axis.y, axis.x)
        const side = normal.y > 0 ? -1 : 1
        const center = p
          .clone()
          .addScaledVector(axis, 59)
          .addScaledVector(normal, 44 * side)
        if (input) {
          input.style.left = clamp(center.x - 38, 5, this.width - 81) - p.x + 'px'
          input.style.top = clamp(center.y - 16, 5, this.height - 37) - p.y + 'px'
        }
      } else {
        arrow.style.transformOrigin = arrow.style.top = arrow.style.transform = arrow.style.cursor = ''
        if (input) input.style.left = input.style.top = ''
      }
      this.gizmo.classList.toggle('flip', p.x > this.width - 107)
      // A newly placed numeric input must not steal a second tap on the face.
      if (input && this.lastTap && ed.selection?.kind === 'face') {
        const tap = this.lastTap.at
        const lx = p.x + (input.style.left ? parseFloat(input.style.left) : p.x > this.width - 107 ? -94 : 17)
        const ly = p.y + (input.style.top ? parseFloat(input.style.top) : -69)
        if (tap.x >= lx - 12 && tap.x <= lx + 88 && tap.y >= ly - 12 && tap.y <= ly + 44) {
          const left = tap.x > this.width / 2 ? tap.x - 100 : tap.x + 24
          input.style.left = clamp(left, 5, this.width - 81) - p.x + 'px'
        }
      }
      this.gizmo.style.left = p.x + 'px'
      this.gizmo.style.top = p.y + 'px'
      if (p.x < 0 || p.x > this.width || p.y < 0 || p.y > this.height) this.gizmo.style.display = 'none'
      if (diameter) {
        const from = this.screen(v(...diameter.center))
        html +=
          '<line data-guide="radial" x1="' +
          from.x +
          '" y1="' +
          from.y +
          '" x2="' +
          p.x +
          '" y2="' +
          p.y +
          '" stroke="#215cf3" stroke-width="1.5" stroke-dasharray="4 3" />'
      }
      if (!profile && !diameter && !grip && (!f.h || finish || ed.tool === 'move' || f.op === 'cut')) {
        for (const [x, y] of offsets(f))
          for (const { points } of outlines(f))
            html += path(
              points.map((p) => world(p.add(v(x, y, down === side > 0 ? 0 : f.h)), f.plane)),
              'none',
              false,
              '#2362f5',
              2,
            )
      }
    }
    if (
      (ed.doc.paths?.length || ed.path) &&
      !['construction', 'sweep', 'edges', 'loft', 'section', 'regions'].includes(ed.tool)
    ) {
      html += pathOverlay(
        ed.doc.paths || [],
        ed.path,
        this.scale,
        (ed.compact ? 18 : 10) / this.scale,
        ([x, y], z, pl) => this.screen(world(v(x, y, z), pl)).toArray(),
        ([x, y], text) => label(new T.Vector2(x, y), text),
        this.snapHit,
        ed.tool === 'select' && !ed.direct ? (s) => this.visiblePath(s) : undefined,
        this.hoveredProfile,
      )
    }
    if (ed.holes && !ed.holes.orbit) {
      let d = ed.holes
      const g = this.gesture
      if (g?.holeAt && g.boltIndex !== undefined) d = aimCircle(d, g.boltIndex, g.holeAt)
      else if (g?.holeAt) {
        // Temporary marker only. A pinch or cancelled touch leaves the draft intact.
        const active = g.holeIndex ?? (d.existing || d.circle ? d.active : d.centers.length)
        const centers = d.centers.slice()
        centers[active] = g.holeAt
        d = { ...d, active, centers }
      }
      if (d.circle && d.centers[0]) {
        const [x, y] = d.centers[0],
          loc = this.screen(world(v(x, y, d.face.level), d.face.plane))
        const r = (this.scale * d.circle.diameter) / 2
        html +=
          '<g data-guide="bolt-circle" transform="translate(' +
          loc.x +
          ' ' +
          loc.y +
          ')" fill="none" stroke="#245ce9"><circle r="' +
          r +
          '" stroke-width="1.5" stroke-dasharray="7 3 2 3"/><circle r="6" fill="white" stroke-width="2"/><path d="M-11 0H11M0 -11V11"/></g>'
      }
      for (const [i, [x, y]] of drillPoints(d).entries()) {
        const p = this.screen(world(v(x, y, d.face.level), d.face.plane))
        const radius = (this.scale * d.diameter) / 2
        const head = d.drill.style === 'plain' ? radius : (this.scale * d.drill.head) / 2
        const color = i === d.active ? '#1958ed' : '#164875'
        html +=
          '<g data-hole="' +
          i +
          '" transform="translate(' +
          p.x +
          ' ' +
          p.y +
          ')" stroke="' +
          color +
          '" stroke-width="2">'
        if (head !== radius) html += '<circle r="' + head + '" fill="#377cf026" stroke-dasharray="4 2"/>'
        html += '<circle r="' + radius + '" fill="#3d77ff44"/><path d="M-6 0H6M0 -6V6"/></g>'
        if (i === d.active)
          html += label(
            p.clone().add(new T.Vector2(0, -head - 22)),
            (d.circle ? d.circle.count + ' × ' : '') + 'Ø ' + round(d.diameter) + ' mm',
          )
      }
    }
    const trace = (points: ArrayLike<number>, color: string, ghost = false) => {
      let path = ''
      const a = v(),
        b = v()
      let last = ''
      for (let i = 0; i + 5 < points.length; i += 6) {
        a.fromArray(points, i)
        b.fromArray(points, i + 3)
        const u = pt(a),
          next = pt(b)
        path += (last === u ? '' : 'M' + u) + 'L' + next
        last = next
      }
      if (!path) return ''
      return (
        '<g data-guide="direct-edge" stroke-linecap="round" fill="none" ' +
        (ghost ? 'stroke-dasharray="4 5" opacity=".72"' : '') +
        '><path stroke="white" stroke-width="' +
        (ghost ? 4 : 6) +
        '" d="' +
        path +
        '"/><path stroke="' +
        color +
        '" stroke-width="' +
        (ghost ? 1.8 : 3.5) +
        '" d="' +
        path +
        '"/></g>'
      )
    }
    if (this.hoveredEdge && !this.gesture) html += trace(this.hoveredEdge.points, '#fc8a16')
    const form = ed.surface
    this.surfaceGrip.style.display = 'none'
    if (form && !form.error) {
      const p = this.screen(v(...form.anchor)),
        dir = this.surfaceAxis(form).normalize()
      const angle = Math.atan2(dir.x, -dir.y)
      this.surfaceGrip.style.left = clamp(p.x, 39, this.width - 39) + 'px'
      this.surfaceGrip.style.top = clamp(p.y, 44, this.height - 44) + 'px'
      this.surfaceGrip.style.transform = 'translate(-50%,-50%) rotate(' + angle + 'rad)'
      this.surfaceGrip.style.display = 'flex'
      const from = this.screen(v(...form.point))
      if (!form.shell && form.amount)
        html +=
          '<line data-guide="face-pull" x1="' +
          from.x +
          '" y1="' +
          from.y +
          '" x2="' +
          p.x +
          '" y2="' +
          p.y +
          '" stroke="#2362f5" stroke-width="1.5" stroke-dasharray="4 3"/>'
    }
    const edge = ed.direct
    this.edgeGrip.style.display = 'none'
    if (edge && edge.traces.length) {
      for (const t of edge.traces) html += trace(t.points, '#1058ff', edge.dirty || edge.preview)
      const at = this.screen(v(...edge.anchor))
      if (!edge.error && at.x >= 0 && at.y >= 0 && at.x <= this.width && at.y <= this.height) {
        let x = at.x,
          y = at.y,
          left = x > this.width - 150
        // Give small round rims room for a second tap or a different pick.
        // The leader identifies the chosen rim even on concentric holes.
        const diameter = edge.diameter
        if (diameter && diameter * this.scale < Math.min(135, this.width * 0.38)) {
          const points = edge.traces.at(-1)!.points
          let lo = at.x,
            hi = at.x
          for (let i = 0; i + 2 < points.length; i += 3) {
            const u = this.screen(v().fromArray(points, i)).x
            lo = Math.min(lo, u)
            hi = Math.max(hi, u)
          }
          left = lo > this.width - hi
          x = left ? lo - 34 : hi + 34
          y = clamp(at.y, 47, Math.max(47, this.height - (ed.compact ? 112 : 55)))
          if ((x < 128 && left) || (x > this.width - 128 && !left)) {
            x = clamp(x, 24, this.width - 24)
            y = clamp(y + (at.y > this.height / 2 ? -66 : 66), 46, this.height - 46)
            left = x > this.width / 2
          }
          if (edge.add && !edge.dragging) {
            const menu = this.canvas.parentElement?.querySelector('.edge-group-menu')
            if (menu)
              y = clamp(
                y,
                46,
                Math.max(46, menu.getBoundingClientRect().top - this.canvas.getBoundingClientRect().top - 49),
              )
          }
          html +=
            '<g data-guide="rim-leader"><line x1="' +
            at.x +
            '" y1="' +
            at.y +
            '" x2="' +
            x +
            '" y2="' +
            y +
            '" stroke="white" stroke-width="3"/><line x1="' +
            at.x +
            '" y1="' +
            at.y +
            '" x2="' +
            x +
            '" y2="' +
            y +
            '" stroke="#2359ef" stroke-width="1.5" stroke-dasharray="4 2"/><circle cx="' +
            at.x +
            '" cy="' +
            at.y +
            '" r="3.5" fill="#1756f6" stroke="white" stroke-width="1.5"/></g>'
        }
        this.edgeGrip.style.left = clamp(x, 23, this.width - 23) + 'px'
        this.edgeGrip.style.top = clamp(y, 43, this.height - 43) + 'px'
        this.edgeGrip.style.display = 'flex'
        this.edgeGrip.classList.toggle('left-label', left)
      }
    }
    if (ed.edgeOverlay) {
      const { keys, edges } = ed.edgeOverlay
      for (const { key, points } of edges) {
        const on = keys.includes(key)
        if (!on && (this.gesture || this.edgeHover !== key)) continue
        const pts = []
        for (let j = 0; j + 5 < points.length; j += 6)
          pts.push(v().fromArray(points, j), v().fromArray(points, j + 3))
        if (pts.length)
          html +=
            '<g data-guide="picked-edge">' +
            path(pts, 'none', true, '#ffffff', 6) +
            path(pts, 'none', true, on ? '#2058f4' : '#f38b22', on ? 4 : 3) +
            '</g>'
      }
    }
    this.planeControl = undefined
    if (ed.construction) {
      const d = ed.construction
      const preview = assessPlane(d)
      const extent = (Math.min(this.width, this.height) * 0.26) / this.scale
      const square = (g: PlaneGuide, ghost = false) => {
        const span = extent * (ghost ? 0.7 : 1)
        const corners = [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ].map(([x, y]) => world(v(x * span, y * span, 0), g.plane).add(v(...g.anchor)))
        return ghost
          ? '<g stroke-dasharray="5 3">' + path(corners, '#4975aa12', false, '#637d9e', 1.7) + '</g>'
          : path(corners, '#2267f72b', false, 'white', 4) + path(corners, 'none', false, '#2160f5', 2)
      }
      html += '<g data-guide="plane-preview">'
      if (d.mode !== 'points') html += square(d.first, true)
      if (d.mode === 'midway' && d.second) html += square(d.second, true)
      if ('guide' in preview) {
        const { guide, line } = preview
        const c = v(...guide.anchor),
          tip = world(v(0, 0, 0.42 * extent), guide.plane).add(c)
        html += square(guide)
        if (d.mode === 'offset') html += path([v(...d.first.anchor), c], 'none', true, '#075be0', 1.5)
        if (line) {
          const direction = v(...line.end)
            .sub(v(...line.start))
            .normalize()
          html += path(
            [
              c.clone().addScaledVector(direction, -1.2 * extent),
              c.clone().addScaledVector(direction, 1.2 * extent),
            ],
            'none',
            true,
            '#ed8621',
            3,
          )
        }
        html += path([c, tip], 'none', true, '#1f61fb', 2.5) + dot(c) + dot(tip, 3)
        if (d.mode === 'offset' || d.mode === 'tilt') {
          const field = d.mode === 'offset' ? 'dz' : 'angle'
          const at = this.screen(tip)
          const dir = this.screen(world(v(0, 0, 1), d.first.plane)).sub(this.screen(v()))
          const gain =
            field === 'angle'
              ? new T.Vector2(0, -0.5)
              : dir.length() > 0.25 * this.scale
                ? dir.clone().divideScalar(dir.lengthSq())
                : new T.Vector2(0, -1 / this.scale)
          const limit = at.y < 50 ? 30 : -28
          this.planeControl = { field, at, gain, start: d[field] }
          html +=
            '<g data-guide="plane-grip">' +
            dot(tip, 8) +
            '<circle cx="' +
            at.x +
            '" cy="' +
            at.y +
            '" r="4" fill="#2362ff"/>' +
            label(at.clone().add(new T.Vector2(0, limit)), d.mode === 'offset' ? d.dz + ' mm' : d.angle + '°') +
            '</g>'
        }
      }
      if (d.mode === 'points' && d.points.length) {
        const vertices = d.points.map((p) => v(...p))
        if (vertices.length > 1) html += path(vertices, 'none', vertices.length < 3, '#eb8e27', 2)
        html += vertices.map((p) => dot(p, 5)).join('')
      }
      html += '</g>'
    }
    if (ed.tool === 'loft' && ed.loftGuide) {
      const layer = ed.loftGuide
      const outline3 = outline(layer).map((p) => world(p, layer.plane))
      html +=
        '<g data-guide="section">' +
        path(outline3, '#1d61f615', false, '#ffffff', 4) +
        path(outline3, 'none', false, '#2564f5', 2) +
        '</g>'
    }
    if (ed.tool === 'vertices' && f?.points) {
      const pts = vertices(f).map(([x, y]) => world(v(x, y, f.z), f.plane))
      const from = pts[ed.vertex],
        to = pts[(ed.vertex + 1) % pts.length]
      html += path(pts, '#4385ff28') + path([from, to], 'none', true, '#1d52ee', 4)
      for (const [i, p] of pts.entries()) {
        if (i !== ed.vertex) html += dot(p, ed.compact ? 5 : 4)
      }
      html +=
        '<g data-vertex="' +
        ed.vertex +
        '">' +
        dot(from, ed.compact ? 9 : 7) +
        dot(from, 3).replace('fill="white"', 'fill="#2864f2"') +
        '</g>'
      if (this.gesture?.type === 'point' && this.gesture.blocked && this.cursor) {
        const ghost = world(this.cursor, f.plane)
        html += path([pts.at(ed.vertex - 1)!, ghost, to], 'none', true, '#d14b51', 2)
      } else {
        const hit = this.gesture?.type === 'point' && this.snapHit
        const text = hit && hit.kind !== 'grid' && hit.label ? hit.label : round(from.distanceTo(to)) + ' mm'
        const pos = this.screen(from.clone().lerp(to, 0.5))
        html += label(pos.add(new T.Vector2(0, -24)), text)
      }
    }
    if (ed.tool === 'regions' && ed.regions) {
      const { paths, picked, plane, level } = ed.regions
      for (const [i, loops] of paths.entries()) {
        if (profile && (i !== profile.index || profile.preview)) continue
        const shape = loops
          .map((loop) => 'M' + loop.map(([x, y]) => pt(world(v(x, y, level), plane))).join('L') + 'Z')
          .join('')
        const on = picked.has(i)
        html +=
          '<path data-region="' +
          i +
          '" data-picked="' +
          on +
          '" d="' +
          shape +
          '" fill-rule="evenodd" fill="' +
          (on ? '#2461ed' : '#a9c5ff') +
          '" fill-opacity="' +
          (on ? 0.78 : 0.38) +
          '" stroke="#235bdd" stroke-width="1.65" stroke-linejoin="round"/>'
      }
    }
    if (ed.drawing) {
      const s = this.profile()
      const z = ed.plane
      if (ed.tool === 'freehand') {
        if (this.stroke.length)
          html += path(
            this.stroke.map((p) => world(v(...p, z), ed.workplane)),
            'none',
            true,
          )
      } else if (ed.tool === 'regular' || ed.tool === 'slot') {
        const f = this.special()
        if (f) {
          html += path(
            outline({ ...f, z } as Feature).map((p) => world(p, ed.workplane)),
            '#3a7aff33',
          )
          html += label(
            this.screen(world(v(f.x, f.y + f.d / 2, z), ed.workplane)).add(new T.Vector2(0, -23)),
            round(f.w) + ' × ' + round(f.d) + ' mm',
          )
        }
      } else if (ed.tool === 'polygon' && ed.points.length) {
        const pts = ed.points.map((p) => world(v(...p), ed.workplane))
        const line = this.cursor ? [...pts, world(this.cursor, ed.workplane)] : pts
        html += path(line, '#4385ff20', true) + pts.map((p, i) => dot(p, i ? 3 : 6)).join('')
      } else if (s && s.w > 0 && s.d > 0) {
        const pts = outline({
          ...ed.fs[0],
          ...s,
          z,
          radius: 0,
          rotation: 0,
          shape: ed.tool === 'circle' ? 'circle' : 'rect',
        })
        html += path(
          pts.map((p) => world(p, ed.workplane)),
          '#3a7aff33',
        )
        const a = this.screen(world(v(s.x, s.y + s.d / 2, z), ed.workplane)),
          b = this.screen(world(v(s.x + s.w / 2, s.y, z), ed.workplane))
        html += label(a.add(new T.Vector2(0, -22)), (ed.tool === 'circle' ? 'Ø ' : '') + round(s.w) + ' mm')
        if (ed.tool === 'rect') html += label(b.add(new T.Vector2(44, 0)), round(s.d) + ' mm')
      }
      if (this.startPoint) html += dot(world(this.startPoint, ed.workplane))
      if (this.cursor) {
        html += dot(world(this.cursor, ed.workplane))
        const hit = this.snapHit
        if (hit && ed.objects && hit.kind !== 'grid' && hit.kind !== 'free') {
          for (const guide of hit.guides)
            html +=
              '<g stroke-dasharray="4 4">' +
              path(
                guide.map((p) => world(v(...p, z), ed.workplane)),
                'none',
                true,
                '#0b987b',
                1.5,
              ) +
              '</g>'
          const where = this.screen(world(this.cursor, ed.workplane)).add(new T.Vector2(49, 26))
          html += label(where, hit.label).replace('#235be6', '#147f6b')
        }
      }
    }
    if (ed.tool === 'measure' && ed.inspections.length) {
      const [first, second] = ed.inspections
      const both = second && comparePicks(first, second)
      ed.inspections.forEach((a, i) => {
        if (a.kind !== 'edge') return
        const pts = a.chain.map((p) => v(...p))
        html += path(pts, 'none', true, 'white', 6) + path(pts, 'none', true, i ? '#109074' : '#235be6', 3.5)
        if (a.center) html += dot(v(...a.center), 4)
        else html += dot(pts[0]) + dot(pts[1])
      })
      if (both?.link && both.distance! > 0.0001)
        html += path(
          both.link.map((p) => v(...p)),
          'none',
          true,
        )
    }
    if (ed.tool === 'measure' && ed.points.length) {
      const pts = ed.points.map((p) => v(...p))
      if (ed.measureMode === 'angle') {
        if (pts.length > 1) html += path(pts, 'none', true)
        const angle = angleAt(ed.points)
        if (angle !== undefined)
          html += label(this.screen(pts[1]).add(new T.Vector2(0, -26)), round(angle) + '°')
      } else if (pts.length === 2) {
        html += path(pts, 'none', true)
        html += label(
          this.screen(pts[0].clone().lerp(pts[1], 0.5)).add(new T.Vector2(0, -22)),
          round(pts[0].distanceTo(pts[1])) + ' mm',
        )
      }
      html += pts.map((p) => dot(p)).join('')
    }
    const lesson = ed.tutorial
    if (lesson && lesson.id === ed.doc.id && !lesson.paused) {
      const chain = ed.path?.chain.length ?? 0
      const faceOwner = lesson.task === 'grips' ? dialOf(ed.doc) : ed.fs[0]
      const hasFace = ed.selectedFace?.key === 'top' && ed.selectedFace.of === faceOwner?.id
      const points = guidedTargets(lesson.task, ed.doc, ed.tool, chain, hasFace)
      const pickingFace = ed.tool === 'select'
      const level = pickingFace
        ? (faceOwner?.z ?? 0) + (faceOwner?.h ?? 0)
        : lesson.task === 'measure'
          ? (ed.fs[0]?.h || 0) - 3
          : ed.plane
      html += overlayShapes(
        points,
        ([x, y]) =>
          this.screen(
            world(v(x, y, level), pickingFace || lesson.task === 'measure' ? 'xy' : ed.workplane),
          ).toArray(),
        lesson.task,
        chain,
      )
    }
    // Building the same picture again would cost as much as the first time.
    if (html !== this.drawn) this.layer.innerHTML = this.drawn = html
  }
}
