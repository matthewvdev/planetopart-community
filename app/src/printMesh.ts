// The renderer stores Float32 positions. Tiny Boolean slivers can collapse
// there even if the double-precision model is valid. Recover only exact
// coincidences at output precision, without rounding or bridging real gaps.
const invalid =
  'This body has an open or overlapping print mesh. Check thin walls and touching faces, or export STEP.'
const next = (i: number) => (i % 3 === 2 ? i - 2 : i + 1)
export function printMesh(p: Float32Array) {
  if (!p.length || p.length % 9) throw Error(invalid)
  const stride = p.length / 3
  const vertices = new Uint32Array(stride)
  const triangles = new Uint32Array(stride)
  const offsets = new Uint32Array(stride / 3)
  const index = new Map<string, number>()
  let used = 0
  const vertex = (i: number) => {
    const key = p[i] + ',' + p[i + 1] + ',' + p[i + 2]
    const prior = index.get(key)
    if (prior !== undefined) return prior
    const id = index.size
    index.set(key, id)
    vertices[id] = i
    return id
  }
  for (let i = 0; i < p.length; i += 9) {
    const a = p[i + 3] - p[i],
      b = p[i + 4] - p[i + 1],
      c = p[i + 5] - p[i + 2]
    const d = p[i + 6] - p[i],
      e = p[i + 7] - p[i + 1],
      f = p[i + 8] - p[i + 2]
    const nx = b * f - c * e,
      ny = c * d - a * f,
      nz = a * e - b * d
    if (!Number.isFinite(nx + ny + nz)) throw Error('Invalid print mesh coordinate.')
    if (nx === 0 && ny === 0 && nz === 0) continue
    offsets[used / 3] = i
    triangles[used++] = vertex(i)
    triangles[used++] = vertex(i + 3)
    triangles[used++] = vertex(i + 6)
  }
  if (!used) throw Error(invalid)
  const count = index.size
  index.clear()
  // Every undirected edge must have exactly two oppositely wound uses.
  const edges = new Map<number, number>()
  const mate = new Uint32Array(used)
  for (let i = 0; i < used; i++) {
    const a = triangles[i],
      b = triangles[next(i)]
    const key = Math.min(a, b) * stride + Math.max(a, b)
    const other = edges.get(key)
    if (other === undefined) edges.set(key, i)
    else {
      if (other === -1 || triangles[other] !== b) throw Error(invalid)
      edges.set(key, -1)
      mate[i] = other
      mate[other] = i
    }
  }
  if (edges.size * 2 !== used) throw Error(invalid)
  edges.clear()
  // Crossing paired edges around each vertex must form a single closed fan.
  // This catches two shells that touch at only a point within the same body.
  const seen = new Uint8Array(count),
    walked = new Uint8Array(used)
  for (let start = 0; start < used; start++) {
    if (walked[start]) continue
    const v = triangles[start]
    if (seen[v]) throw Error(invalid)
    seen[v] = 1
    let i = start
    do {
      walked[i] = 1
      i = next(mate[i])
    } while (i !== start)
  }
  return {
    vertices: vertices.subarray(0, count),
    triangles: triangles.subarray(0, used),
    offsets: offsets.subarray(0, used / 3),
  }
}

export function faceNormal(p: Float32Array, a: number, out: Float32Array, offset: number) {
  const ux = p[a + 3] - p[a],
    uy = p[a + 4] - p[a + 1],
    uz = p[a + 5] - p[a + 2]
  const vx = p[a + 6] - p[a],
    vy = p[a + 7] - p[a + 1],
    vz = p[a + 8] - p[a + 2]
  const x = uy * vz - uz * vy,
    y = uz * vx - ux * vz,
    z = ux * vy - uy * vx
  const inv = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
  out[offset] = x * inv
  out[offset + 1] = y * inv
  out[offset + 2] = z * inv
}
