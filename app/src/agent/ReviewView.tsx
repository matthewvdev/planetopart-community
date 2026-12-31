import { isSurface } from './buildSteps'
import { useLayoutEffect, useRef, useState } from 'react'
import { Expand, Layers, RotateCcw } from 'lucide-react'
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { PreviewGeometry as Review } from './variableRevision'
import { boundingBox } from '../measurements'
import { Miniature } from '../Miniature'

type Pose = { direction: T.Vector3; zoom: number }
function mount(
  canvas: HTMLCanvasElement,
  review: Review,
  pick: (id: string) => void,
  reference?: Review,
  view?: Pose,
  highlight?: string,
  overlap?: Float32Array,
) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera()
  camera.up.set(0, 0, 1)
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  controls.minZoom = 0.25
  controls.maxZoom = 12
  controls.zoomSpeed = 0.7
  const sky = new T.HemisphereLight(0xffffff, 0xc1d0e9, 1.6)
  sky.position.set(0, 0, 1)
  const key = new T.DirectionalLight(0xffffff, 2)
  key.position.set(-3, -5, 8)
  const rim = new T.DirectionalLight(0xe3f2ff, 1.3)
  rim.position.set(4, 3, 2)
  scene.add(sky, key, rim)
  const all = new T.Box3()
  const parts = review.meshes.map((m) => {
    const color = review.doc.features.find((x) => x.id === m.id)?.color
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(m.positions, 3))
    geo.setAttribute('normal', new T.BufferAttribute(m.normals, 3))
    geo.computeBoundingBox()
    // Faces have their original feature IDs even after a cut or an array.
    // Tint only those triangles without mutating the display or export mesh.
    const marked = !!highlight && m.owners.some((id) => isSurface(id, highlight))
    if (marked && highlight) {
      const colors = new Float32Array(m.positions.length)
      const base = new T.Color(color)
      const ink = new T.Color('#2464fa')
      m.owners.forEach((id, i) => {
        const shade = isSurface(id, highlight) ? ink : base
        for (let k = 0; k < 3; k++) shade.toArray(colors, i * 9 + k * 3)
      })
      geo.setAttribute('color', new T.BufferAttribute(colors, 3))
    }
    const part = new T.Mesh(
      geo,
      new T.MeshStandardMaterial({
        color: marked ? 0xffffff : color,
        vertexColors: marked,
        roughness: 0.6,
        metalness: 0.08,
      }),
    )
    const edges = new T.BufferGeometry()
    edges.setAttribute('position', new T.BufferAttribute(m.edges, 3))
    const lines = new T.LineSegments(
      edges,
      new T.LineBasicMaterial({ color: 0x153760, transparent: true, opacity: 0.42 }),
    )
    part.add(lines)
    part.name = m.id
    scene.add(part)
    const box = geo.boundingBox!
    all.union(box)
    return { id: m.id, part, lines, box, center: box.getCenter(new T.Vector3()) }
  })
  const intersection = overlap?.length
    ? new T.Mesh(
        new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(overlap, 3)),
        new T.MeshStandardMaterial({
          color: 0xf14213,
          emissive: 0x761909,
          roughness: 0.72,
          side: T.FrontSide,
          depthTest: true,
          depthWrite: true,
          transparent: true,
          opacity: 1,
        }),
      )
    : undefined
  if (intersection) {
    intersection.geometry.computeVertexNormals()
    intersection.renderOrder = 10
    scene.add(intersection)
  }
  const ordered = parts.slice().sort((a, b) => a.center.z - b.center.z)
  const maxSize = Math.max(...review.size)
  // A size change should be visible at the same scale and orientation when
  // switching between the original and a rebuilt project.
  const context = new T.Box3()
  for (const body of reference?.meshes || []) {
    const b = boundingBox(body.positions)
    context.expandByPoint(new T.Vector3(...b.min))
    context.expandByPoint(new T.Vector3(...b.max))
  }
  all.union(context)
  const origin = all.getCenter(new T.Vector3())
  const draw = () => renderer.render(scene, camera)
  const frame = new T.Box3().copy(all)
  const size = () => {
    const { clientWidth: w, clientHeight: h } = canvas
    if (!w || !h) return
    const aspect = w / h
    const radius = Math.max(0.01, frame.getSize(new T.Vector3()).length() * 0.56)
    const half = radius / Math.min(1, aspect)
    camera.top = half
    camera.bottom = -half
    camera.left = -half * aspect
    camera.right = half * aspect
    camera.near = radius * 0.001
    camera.far = radius * 20
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
    draw()
  }
  const fit = (reset = false) => {
    const dir = reset
      ? new T.Vector3(0.68, -1, 0.85).normalize()
      : camera.position.clone().sub(controls.target).normalize()
    controls.target.copy(frame.getCenter(new T.Vector3()))
    camera.position.copy(controls.target).addScaledVector(dir, frame.getSize(new T.Vector3()).length() * 2.2)
    camera.zoom = 1
    camera.lookAt(controls.target)
    controls.update()
    size()
  }
  let apart = false
  const change = (selected: string, explode: boolean) => {
    frame.makeEmpty()
    for (const { id, part, lines, center, box } of parts) {
      part.position.set(0, 0, 0)
      const faded = !!intersection || (!!selected && id !== selected)
      // A material compiled as opaque ignores opacity until Three rebuilds
      // its shader. Recompile only when a part changes highlight state.
      if (part.material.transparent !== faded) {
        part.material.transparent = faded
        part.material.needsUpdate = true
      }
      part.material.opacity = faded ? (intersection ? 0.25 : 0.12) : 1
      part.material.depthWrite = !faded
      lines.visible = !faded
      if (explode) {
        // Lift concentric components apart. Side-by-side parts also spread out.
        const i = ordered.findIndex((p) => p.id === id)
        const scale = 0.28 * Math.min(1, 6 / parts.length)
        part.position.copy(center).sub(origin).multiplyScalar(0.38)
        part.position.z += (i - (ordered.length - 1) / 2) * maxSize * scale
      }
      frame.union(box.clone().translate(part.position))
    }
    if (!explode) frame.union(context)
    if (apart !== explode) fit()
    apart = explode
    draw()
  }
  const observer = new ResizeObserver(size)
  observer.observe(canvas)
  controls.addEventListener('change', draw)
  const ray = new T.Raycaster()
  let from: T.Vector2 | undefined
  const down = (e: PointerEvent) => {
    from = e.isPrimary ? new T.Vector2(e.clientX, e.clientY) : undefined
  }
  const up = (e: PointerEvent) => {
    if (!from || from.distanceTo(new T.Vector2(e.clientX, e.clientY)) > 5) return
    const r = canvas.getBoundingClientRect()
    ray.setFromCamera(
      new T.Vector2((2 * (e.clientX - r.left)) / r.width - 1, 1 - (2 * (e.clientY - r.top)) / r.height),
      camera,
    )
    const hit = ray.intersectObjects(
      parts.map((q) => q.part),
      false,
    )[0]
    pick(hit?.object.name || '')
  }
  const turn = (event: KeyboardEvent) => {
    if (!event.key.startsWith('Arrow')) return
    event.preventDefault()
    const delta = camera.position.clone().sub(controls.target)
    const axis =
      event.key === 'ArrowLeft' || event.key === 'ArrowRight'
        ? camera.up
        : new T.Vector3(1, 0, 0).applyQuaternion(camera.quaternion)
    delta.applyAxisAngle(axis, ['ArrowRight', 'ArrowUp'].includes(event.key) ? 0.22 : -0.22)
    camera.position.copy(controls.target).add(delta)
    controls.update()
  }
  canvas.addEventListener('pointerdown', down)
  canvas.addEventListener('pointerup', up)
  canvas.addEventListener('keydown', turn)
  fit(true)
  if (view) {
    camera.position
      .copy(controls.target)
      .addScaledVector(view.direction, frame.getSize(new T.Vector3()).length() * 2.2)
    camera.zoom = view.zoom
    camera.updateProjectionMatrix()
    controls.update()
  }
  return {
    change,
    reset: () => fit(true),
    dispose() {
      const pose = { direction: camera.position.clone().sub(controls.target).normalize(), zoom: camera.zoom }
      observer.disconnect()
      controls.dispose()
      canvas.removeEventListener('pointerdown', down)
      canvas.removeEventListener('pointerup', up)
      canvas.removeEventListener('keydown', turn)
      for (const { part, lines } of parts) {
        part.geometry.dispose()
        part.material.dispose()
        lines.geometry.dispose()
        lines.material.dispose()
      }
      intersection?.geometry.dispose()
      intersection?.material.dispose()
      renderer.dispose()
      // Effect cleanup also runs before a rebuild using this same canvas.
      // Only release the WebGL context after the canvas leaves the DOM.
      queueMicrotask(() => {
        if (!canvas.isConnected) renderer.forceContextLoss()
      })
      return pose
    },
  }
}

export function ReviewView({
  review,
  reference,
  highlight,
  overlap,
  selected,
  choose,
}: {
  review: Review
  reference?: Review
  highlight?: string
  overlap?: Float32Array
  selected: string
  choose: (id: string) => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const scene = useRef<ReturnType<typeof mount> | undefined>(undefined)
  const pose = useRef<Pose | undefined>(undefined)
  const [apart, spread] = useState(false)
  const [flat, fallback] = useState(false)
  const callback = useRef(choose)
  callback.current = choose
  useLayoutEffect(() => {
    if (flat || !ref.current) return
    try {
      const view = mount(
        ref.current,
        review,
        (id) => callback.current(id),
        reference,
        pose.current,
        highlight,
        overlap,
      )
      scene.current = view
      return () => {
        scene.current = undefined
        pose.current = view.dispose()
      }
    } catch {
      fallback(true)
    }
  }, [review, reference, flat, highlight, overlap])
  useLayoutEffect(() => {
    scene.current?.change(selected, !overlap && apart)
  }, [selected, apart, review, reference, highlight, overlap])
  const colors = flat
    ? new Map(
        review.doc.features.map((f) => [
          f.id,
          Array.from(f.color.slice(1).match(/../g) || [], (pair) => parseInt(pair, 16)),
        ]),
      )
    : undefined
  return (
    <div className="review-view">
      {flat ? (
        <Miniature
          meshes={review.meshes}
          width={640}
          height={460}
          label="Draft preview"
          colors={colors}
          focus={selected}
        />
      ) : (
        <canvas
          tabIndex={0}
          ref={ref}
          aria-label="3D draft preview. Drag or use the arrow keys to rotate. Select a body to highlight it."
        />
      )}
      {!flat && (
        <div className="review-controls">
          <button title="Reset view" aria-label="Reset preview" onClick={() => scene.current?.reset()}>
            <RotateCcw size={16} />
          </button>
          {!overlap && review.meshes.length > 1 && (
            <button aria-pressed={apart} onClick={() => spread(!apart)}>
              {apart ? <Layers size={16} /> : <Expand size={16} />}
              {apart ? 'Assemble' : 'Explode'}
            </button>
          )}
        </div>
      )}
      <small>{review.size.map((v) => Number(v.toFixed(2))).join(' × ')} mm</small>
    </div>
  )
}
