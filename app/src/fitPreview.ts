import * as T from 'three'
import type { Clash } from './interference'

export type FitView = {
  ids: string[]
  previous: string
  selection: string[]
  current?: Clash
  display: 'pair' | 'whole' | 'common'
}

// Transient inspection geometry. All triangle positions are in world
// coordinates. Materials here are independent of the saved body colors.
export function markFit(solids: T.Group, markers: T.Group, view: FitView) {
  const c = view.current
  for (const object of solids.children as T.Mesh<T.BufferGeometry, T.ShaderMaterial>[]) {
    const id = object.userData.root
    const wire = object.userData.wire as T.LineSegments<T.BufferGeometry, T.LineBasicMaterial>
    const which = !c ? 0 : id === c.a ? 1 : id === c.b ? 2 : 0
    const visible = !c || view.display === 'whole' || (view.display === 'pair' && !!which)
    object.visible = wire.visible = visible
    if (!visible) continue
    const selected = object.geometry.getAttribute('sel') as T.BufferAttribute
    selected.array.fill(-which)
    selected.needsUpdate = true
    object.material.uniforms.ghost.value = !!c
    object.material.transparent = !!c
    object.material.depthWrite = !c
    wire.material.depthTest = !c
    wire.material.color.set(which === 1 ? 0x155aca : which === 2 ? 0xb36912 : 0x334964)
    wire.material.opacity = which ? 0.76 : c ? 0.19 : 0.83
  }
  if (!c) return
  if (c.overlap) {
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(c.overlap, 3))
    geo.computeVertexNormals()
    const material = new T.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: T.FrontSide,
      vertexShader: `varying vec3 n;void main(){ n=normalMatrix*normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec3 n;void main(){ vec3 N=normalize(n);float f=clamp(.38+.62*dot(N,normalize(vec3(-.5,.76,.55))),0.,1.);gl_FragColor=vec4(mix(vec3(.74,.06,.18),vec3(1.,.31,.22),f),.98); }`,
    })
    const highlight = new T.Mesh(geo, material)
    highlight.renderOrder = 6
    markers.add(highlight)
  }
  if (c.points) {
    const geo = () =>
      new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(new Float32Array(c.points!), 3))
    const color = c.kind === 'gap' ? 0xd04a19 : 0x028369
    const line = new T.LineSegments(
      geo(),
      new T.LineBasicMaterial({ color, depthTest: false, transparent: true }),
    )
    line.renderOrder = 6
    markers.add(line)
    for (const [i, size] of [13, 9].entries()) {
      const points = new T.Points(
        geo(),
        new T.PointsMaterial({
          color: i ? color : 0xffffff,
          size,
          sizeAttenuation: false,
          depthTest: false,
          transparent: true,
        }),
      )
      points.renderOrder = 7 + i
      markers.add(points)
    }
  }
}
