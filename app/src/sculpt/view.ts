import type { referenceParts } from './draft'
import * as T from 'three'
import { boundingBox, type Vec3 } from '../measurements'
import type { Brush, StrokeHistory } from './brush'

type Settings = { brush: Brush; color: string; wire: boolean; orbit: boolean; others: boolean }
type Hit = { point: Vec3; normal: Vec3 }
type Pointer = { x: number; y: number }
type Drag = {
  id: number
  mode: 'orbit' | 'pan' | 'paint'
  start: Pointer
  last: Pointer
  hit?: Hit
  brush: Brush
}
type Preset = 'home' | 'front' | 'right' | 'top'
const coords = (e: PointerEvent): Pointer => ({ x: e.clientX, y: e.clientY })
const pressure = (e: PointerEvent) => (e.pointerType === 'pen' && e.pressure > 0 ? 0.15 + 0.85 * e.pressure : 1)
function mirror(v: Vec3, axis: number): Vec3 {
  return [axis === 0 ? -v[0] : v[0], axis === 1 ? -v[1] : v[1], axis === 2 ? -v[2] : v[2]]
}

export function sculptView(
  canvas: HTMLCanvasElement,
  history: StrokeHistory,
  initial: Settings,
  onCommit: (brush: Brush) => void,
  nearby?: ReturnType<typeof referenceParts>,
) {
  let settings = initial
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera()
  camera.up.set(0, 0, 1)
  const renderer = new T.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  const geo = new T.BufferGeometry()
  geo.setAttribute('position', new T.BufferAttribute(history.surface.positions, 3).setUsage(T.DynamicDrawUsage))
  geo.setAttribute('normal', new T.BufferAttribute(history.brush.normals, 3).setUsage(T.DynamicDrawUsage))
  geo.setIndex(new T.BufferAttribute(history.surface.triangles, 1))
  const paint = new T.BufferAttribute(new Float32Array(history.surface.positions.length), 3).setUsage(
    T.DynamicDrawUsage,
  )
  geo.setAttribute('color', paint)
  const protectedTint = new T.Color('#5031a7')
  const refreshPaint = () => {
    const base = new T.Color(settings.color)
    const { mask } = history.brush
    for (let i = 0; i < mask.length; i++) {
      const m = mask[i]
      paint.setXYZ(
        i,
        base.r * (1 - m) + protectedTint.r * m,
        base.g * (1 - m) + protectedTint.g * m,
        base.b * (1 - m) + protectedTint.b * m,
      )
    }
    paint.needsUpdate = true
  }
  const surface = new T.Mesh(
    geo,
    new T.MeshStandardMaterial({ vertexColors: true, metalness: 0.04, roughness: 0.62 }),
  )
  const wire = new T.Mesh(
    geo,
    new T.MeshBasicMaterial({
      color: 0x19293d,
      wireframe: true,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
    }),
  )
  wire.visible = settings.wire
  wire.renderOrder = 1
  const sky = new T.HemisphereLight(0xfffaff, 0xcdd6e9, 1.12)
  sky.position.set(0, 0, 1)
  const key = new T.DirectionalLight(0xfff9ef, 2.85)
  const fill = new T.DirectionalLight(0xe1f0ff, 0.6)
  const rim = new T.DirectionalLight(0xfff9f1, 2.5)
  scene.add(surface, wire, sky, key, fill, rim)
  // Neighboring parts are visual references only. Raycasts always target
  // the editable surface, and toggling references never replaces its history.
  const context = new T.Group()
  const neighbors =
    nearby?.parts.map(({ mesh: m, color }) => {
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.BufferAttribute(m.positions, 3))
      g.setAttribute('normal', new T.BufferAttribute(m.normals, 3))
      const part = new T.Mesh(
        g,
        new T.MeshStandardMaterial({
          color: color || '#9caec2',
          metalness: 0.08,
          roughness: 0.6,
          transparent: true,
          opacity: 0.62,
          depthWrite: true,
        }),
      )
      const outline = new T.BufferGeometry()
      outline.setAttribute('position', new T.BufferAttribute(m.edges, 3))
      const lines = new T.LineSegments(
        outline,
        new T.LineBasicMaterial({ color: 0x253b59, transparent: true, opacity: 0.5, depthWrite: false }),
      )
      part.renderOrder = 1
      lines.renderOrder = 2
      context.add(part, lines)
      return { part, lines }
    }) || []
  if (nearby) {
    context.matrix.fromArray(nearby.frame).invert()
    context.matrixAutoUpdate = false
    scene.add(context)
  }
  const brushRings = [0, 1].map((i) => {
    const ring = new T.Group()
    for (const [r, color, opacity] of [
      [1.022, 0x0e2d50, 0.7],
      [1, 0xffffff, 1],
      [0.954, 0x0e2d50, 0.58],
      [0.075, 0xffffff, 0.95],
    ]) {
      const geometry = new T.RingGeometry(r === 0.075 ? 0 : r - 0.027, r, 96)
      const mat = new T.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: opacity * (i ? 0.72 : 1),
        side: T.DoubleSide,
        depthTest: false,
        depthWrite: false,
      })
      const shape = new T.Mesh(geometry, mat)
      shape.renderOrder = 3
      ring.add(shape)
    }
    ring.visible = false
    scene.add(ring)
    return ring
  })
  const axisLine = new T.Line(
    new T.BufferGeometry().setFromPoints([new T.Vector3(), new T.Vector3()]),
    new T.LineDashedMaterial({ color: 0x5066ad, transparent: true, opacity: 0.45 }),
  )
  scene.add(axisLine)
  const pivot = new T.Vector3(),
    eye = new T.Vector3(),
    right = new T.Vector3(),
    up = new T.Vector3()
  const cast = new T.Raycaster()
  const normalZ = new T.Vector3(0, 0, 1)
  let yaw = 0.53,
    pitch = 0.52,
    zoom = 1,
    span = 1,
    pixel = 1,
    width = 1,
    height = 1
  let dirty = 0
  const draw = () => {
    if (!dirty)
      dirty = requestAnimationFrame(() => {
        dirty = 0
        renderer.render(scene, camera)
      })
  }
  function orient() {
    const range = (span * 0.64) / zoom
    pixel = (2 * range) / Math.min(width, height)
    camera.left = (-width * pixel) / 2
    camera.right = (width * pixel) / 2
    camera.top = (height * pixel) / 2
    camera.bottom = (-height * pixel) / 2
    camera.near = span * 0.001
    camera.far = span * 20
    eye.set(Math.sin(yaw) * Math.cos(pitch), -Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch))
    camera.position.copy(pivot).addScaledVector(eye, span * 5)
    camera.lookAt(pivot)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    right.set(1, 0, 0).applyQuaternion(camera.quaternion)
    up.set(0, 1, 0).applyQuaternion(camera.quaternion)
    key.position.copy(eye).multiplyScalar(0.9).addScaledVector(right, -0.95).addScaledVector(up, 1.35)
    fill.position.copy(eye).addScaledVector(right, 2)
    rim.position.copy(eye).multiplyScalar(-1.5).addScaledVector(right, 1).addScaledVector(up, 0.9)
    draw()
  }
  function fit(view: Preset = 'home') {
    const bounds = boundingBox(history.surface.positions)
    pivot.fromArray(bounds.center)
    span = Math.max(...bounds.size)
    zoom = 1
    yaw = view === 'right' ? Math.PI / 2 : view === 'home' ? 0.53 : 0
    pitch = view === 'top' ? Math.PI / 2 - 0.00001 : view === 'home' ? 0.52 : 0
    orient()
  }
  function resize() {
    width = Math.max(1, canvas.clientWidth)
    height = Math.max(1, canvas.clientHeight)
    renderer.setSize(width, height, false)
    orient()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  function updateSurface() {
    refreshPaint()
    geo.attributes.position.needsUpdate = true
    geo.attributes.normal.needsUpdate = true
    geo.computeBoundingSphere()
    draw()
  }
  function ring(hit?: Hit) {
    const axis = { off: -1, x: 0, y: 1, z: 2 }[settings.brush.mirror]
    for (let i = 0; i < brushRings.length; i++) {
      const el = brushRings[i]
      el.visible = !!hit && (!i || axis >= 0)
      if (!hit || !el.visible) continue
      const pos = i ? mirror(hit.point, axis) : hit.point
      const normal = i ? mirror(hit.normal, axis) : hit.normal
      el.position.fromArray(pos)
      el.quaternion.setFromUnitVectors(normalZ, new T.Vector3(...normal).normalize())
      el.scale.setScalar(settings.brush.radius)
    }
    draw()
  }
  function set(next: Settings) {
    settings = next
    wire.visible = next.wire
    context.visible = next.others
    refreshPaint()
    canvas.style.cursor = next.orbit ? 'grab' : 'crosshair'
    const { mirror: axis } = next.brush
    axisLine.visible = axis !== 'off'
    if (axis !== 'off') {
      const v = axis === 'z' ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 0, 1)
      const p = axisLine.geometry.getAttribute('position')
      for (const i of [0, 1]) {
        const k = (i - 0.5) * span * 1.28
        p.setXYZ(i, k * v.x, k * v.y, k * v.z)
      }
      p.needsUpdate = true
      axisLine.geometry.computeBoundingSphere()
      axisLine.material.dashSize = span * 0.018
      axisLine.material.gapSize = span * 0.011
      axisLine.computeLineDistances()
    }
    ring()
  }
  function hitAt(p: Pointer): Hit | undefined {
    const rect = canvas.getBoundingClientRect()
    cast.setFromCamera(
      new T.Vector2((2 * (p.x - rect.left)) / width - 1, 1 - (2 * (p.y - rect.top)) / height),
      camera,
    )
    const h = cast.intersectObject(surface, false)[0]
    if (!h?.face) return
    const n = (h.normal || h.face.normal).clone().normalize()
    return { point: h.point.toArray(), normal: n.toArray() }
  }
  function adjustZoom(factor: number) {
    zoom = Math.min(12, Math.max(0.28, zoom * factor))
    orient()
  }
  function orbit(dx: number, dy: number) {
    yaw -= dx * 0.009
    pitch = Math.min(Math.PI / 2 - 0.00001, Math.max(-Math.PI / 2 + 0.00001, pitch + dy * 0.009))
    orient()
  }
  const down = new Map<number, Pointer>()
  let drag: Drag | undefined
  function finish(cancel = false) {
    if (drag?.mode === 'paint') {
      if (cancel) {
        history.cancel()
        updateSurface()
      } else if (history.commit()) onCommit(drag.brush)
    }
    drag = undefined
    ring()
    canvas.style.cursor = settings.orbit ? 'grab' : 'crosshair'
  }
  function start(e: PointerEvent) {
    if (e.pointerType === 'mouse' && e.button > 2) return
    e.preventDefault()
    canvas.focus({ preventScroll: true })
    canvas.setPointerCapture(e.pointerId)
    const p = coords(e)
    down.set(e.pointerId, p)
    if (down.size > 1) {
      finish(true)
      return
    }
    const brush = { ...settings.brush }
    if (brush.mask) {
      if (e.shiftKey || e.button === 5) brush.mask = 'erase'
    } else if (e.shiftKey) brush.mode = 'smooth'
    else if (e.ctrlKey || e.metaKey || e.button === 5) brush.mode = 'carve'
    const hit =
      !history.active && !settings.orbit && !e.altKey && (e.button === 0 || e.button === 5)
        ? hitAt(p)
        : undefined
    const mode = hit ? 'paint' : e.button === 1 ? 'pan' : 'orbit'
    drag = { mode, id: e.pointerId, start: p, last: p, hit, brush }
    if (hit) {
      history.begin()
      if (brush.mask || brush.mode !== 'grab') {
        history.apply(brush, { ...hit, pressure: pressure(e) })
        updateSurface()
      }
      ring(hit)
    } else {
      ring()
      canvas.style.cursor = 'grabbing'
    }
  }
  const pinch = () => {
    const [a, b] = down.values()
    return { distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  }
  function move(e: PointerEvent) {
    const p = coords(e)
    if (down.size >= 2 && down.has(e.pointerId)) {
      const last = pinch()
      down.set(e.pointerId, p)
      const next = pinch()
      adjustZoom(next.distance / last.distance)
      orbit(next.x - last.x, next.y - last.y)
      return
    }
    if (!drag || drag.id !== e.pointerId) {
      if (!down.size && !settings.orbit && e.pointerType !== 'touch') ring(hitAt(p))
      return
    }
    down.set(e.pointerId, p)
    const dx = p.x - drag.last.x,
      dy = p.y - drag.last.y
    if (drag.mode === 'pan') {
      pivot.addScaledVector(right, -dx * pixel).addScaledVector(up, dy * pixel)
      orient()
    } else if (drag.mode === 'orbit') orbit(dx, dy)
    else if (drag.hit && !drag.brush.mask && drag.brush.mode === 'grab') {
      const delta = right
        .clone()
        .multiplyScalar((p.x - drag.start.x) * pixel)
        .addScaledVector(up, (drag.start.y - p.y) * pixel)
      delta.clampLength(0, drag.brush.radius * 1.4)
      history.apply(drag.brush, { ...drag.hit, pressure: pressure(e), delta: delta.toArray() })
      updateSurface()
      ring({ ...drag.hit, point: delta.add(new T.Vector3(...drag.hit.point)).toArray() })
    } else {
      const spacing = Math.max(1, (drag.brush.radius * 0.12) / pixel)
      const distance = Math.hypot(dx, dy)
      if (distance < spacing * 0.6) return
      const count = Math.min(20, Math.max(1, Math.round(distance / spacing)))
      let hit: Hit | undefined
      for (let i = 1; i <= count; i++) {
        hit = hitAt({ x: drag.last.x + (dx * i) / count, y: drag.last.y + (dy * i) / count })
        if (hit) history.apply(drag.brush, { ...hit, pressure: pressure(e) })
      }
      updateSurface()
      ring(hit)
    }
    drag.last = p
  }
  function end(e: PointerEvent) {
    down.delete(e.pointerId)
    if (drag?.id === e.pointerId) finish(e.type === 'pointercancel')
  }
  const leave = () => {
    if (!drag) ring()
  }
  const prevent = (e: Event) => e.preventDefault()
  const wheel = (e: WheelEvent) => {
    e.preventDefault()
    adjustZoom(Math.exp(-e.deltaY * 0.0017))
    ring()
  }
  const keydown = (e: KeyboardEvent) => {
    const key = e.key
    if (key.startsWith('Arrow')) {
      e.preventDefault()
      orbit(
        key === 'ArrowLeft' ? 18 : key === 'ArrowRight' ? -18 : 0,
        key === 'ArrowUp' ? 18 : key === 'ArrowDown' ? -18 : 0,
      )
    } else if (key === '+' || key === '=' || key === '-') {
      e.preventDefault()
      adjustZoom(key === '-' ? 0.84 : 1.18)
    }
  }
  const cleanup = new AbortController()
  const signal = cleanup.signal
  canvas.addEventListener('contextmenu', prevent, { signal })
  canvas.addEventListener('pointerdown', start, { signal })
  canvas.addEventListener('pointermove', move, { signal })
  canvas.addEventListener('pointerup', end, { signal })
  canvas.addEventListener('pointercancel', end, { signal })
  canvas.addEventListener('lostpointercapture', end, { signal })
  canvas.addEventListener('pointerleave', leave, { signal })
  canvas.addEventListener('keydown', keydown, { signal })
  canvas.addEventListener('wheel', wheel, { passive: false, signal })
  fit()
  resize()
  set(initial)
  return {
    set,
    fit,
    refresh: updateSurface,
    adjustZoom,
    dispose() {
      observer.disconnect()
      cleanup.abort()
      if (dirty) cancelAnimationFrame(dirty)
      if (history.active) history.cancel()
      for (const group of brushRings)
        for (const shape of group.children as T.Mesh<T.RingGeometry, T.MeshBasicMaterial>[]) {
          shape.geometry.dispose()
          shape.material.dispose()
        }
      for (const { part, lines } of neighbors) {
        part.geometry.dispose()
        part.material.dispose()
        lines.geometry.dispose()
        lines.material.dispose()
      }
      axisLine.geometry.dispose()
      axisLine.material.dispose()
      geo.dispose()
      surface.material.dispose()
      wire.material.dispose()
      renderer.dispose()
    },
  }
}
