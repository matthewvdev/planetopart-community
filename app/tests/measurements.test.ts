import assert from 'node:assert/strict'
import { base, expand, sample, type Feature } from '../src/model.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import {
  angleBetweenVectors,
  boundingBox,
  centroid,
  edgeSegmentLength,
  edgeToEdgeDistance,
  measureAssembly,
  measureFeature,
  measureSolid,
  measureTriangles,
  mergeBoundingBoxes,
  pointToEdgesDistance,
  pointToPointDistance,
  pointToSegmentDistance,
  pointToTrianglesDistance,
  signedVolume,
  surfaceArea,
  totalEdgeLength,
  volume,
  type Vec3,
} from '../src/measurements.ts'

function near(a: number, b: number, tol = 1e-6, label = '') {
  assert.ok(Math.abs(a - b) <= tol, `${label ? label + ': ' : ''}${a} != ${b} (diff ${Math.abs(a - b)}, tol ${tol})`)
}

function nearVec(a: Vec3, b: Vec3, tol = 1e-6, label = '') {
  near(a[0], b[0], tol, `${label}[0]`)
  near(a[1], b[1], tol, `${label}[1]`)
  near(a[2], b[2], tol, `${label}[2]`)
}

/** Builds an exact outward-CCW non-indexed box mesh from [x0,x1] x [y0,y1] x [z0,z1]. */
function makeBoxMesh(
  x0: number, x1: number,
  y0: number, y1: number,
  z0: number, z1: number,
  flipWinding = false,
): Float64Array {
  const tris: number[] = []
  const quad = (a: Vec3, b: Vec3, c: Vec3, d: Vec3) => {
    if (flipWinding) {
      tris.push(...a, ...c, ...b, ...a, ...d, ...c)
    } else {
      tris.push(...a, ...b, ...c, ...a, ...c, ...d)
    }
  }
  // Bottom (-Z)
  quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0])
  // Top (+Z)
  quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1])
  // Front (-Y)
  quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1])
  // Back (+Y)
  quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0])
  // Left (-X)
  quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0])
  // Right (+X)
  quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1])
  return Float64Array.from(tris)
}

async function runTests() {
  let passed = 0
  const test = async (name: string, fn: () => void | Promise<void>) => {
    await fn()
    passed++
    console.log(`  PASS  ${name}`)
  }

  console.log('Running src/measurements.ts tests...')

  // 1. Exact box + far-from-origin precision + inverted winding
  await test('exact surface area, volume, bounds, and centroid on shifted and far-from-origin boxes', () => {
    // 10 x 20 x 30 box at [100, 110] x [200, 220] x [300, 330]
    const box = makeBoxMesh(100, 110, 200, 220, 300, 330)
    const m = measureTriangles(box)
    assert.equal(m.triangleCount, 12)
    assert.equal(m.hasVolume, true)
    near(m.surfaceArea, 2 * (10 * 20 + 20 * 30 + 10 * 30))
    near(m.signedVolume, 6000)
    near(m.volume, 6000)
    nearVec(m.bounds.min, [100, 200, 300])
    nearVec(m.bounds.max, [110, 220, 330])
    nearVec(m.bounds.size, [10, 20, 30])
    nearVec(m.bounds.center, [105, 210, 315])
    near(m.bounds.diagonal, Math.hypot(10, 20, 30))
    nearVec(m.centroid, [105, 210, 315])
    nearVec(m.surfaceCentroid, [105, 210, 315])

    // Standalone scalar helpers agree
    near(surfaceArea(box), 2200)
    near(signedVolume(box), 6000)
    near(volume(box), 6000)
    nearVec(centroid(box), [105, 210, 315])

    // Far-from-origin stability check: 10 x 20 x 30 box at (1e5, -2e5, 3e5)
    const far = makeBoxMesh(100000, 100010, -200000, -199980, 300000, 300030)
    const fm = measureTriangles(far)
    near(fm.volume, 6000, 1e-7, 'far volume')
    near(fm.surfaceArea, 2200, 1e-7, 'far area')
    nearVec(fm.centroid, [100005, -199990, 300015], 1e-7, 'far centroid')

    // Inverted winding: negative signedVolume, positive volume, exact centroid
    const inv = makeBoxMesh(0, 10, 0, 20, 0, 30, true)
    const im = measureTriangles(inv)
    near(im.signedVolume, -6000)
    near(im.volume, 6000)
    nearVec(im.centroid, [5, 10, 15])
  })

  // 2. Exact asymmetric tetrahedron & zero-volume open sheet fallback
  await test('exact tetrahedron volume/centroid and zero-volume open sheet surface centroid fallback', () => {
    // Right tetrahedron with vertices (0,0,0), (6,0,0), (0,8,0), (0,0,12)
    // Volume = (6*8*12)/6 = 96; Centroid = (1.5, 2, 3)
    const A: Vec3 = [0, 0, 0], B: Vec3 = [6, 0, 0], C: Vec3 = [0, 8, 0], D: Vec3 = [0, 0, 12]
    const tet = Float32Array.from([
      ...A, ...C, ...B, // bottom (-Z)
      ...A, ...B, ...D, // -Y face
      ...A, ...D, ...C, // -X face
      ...B, ...C, ...D, // slanted face
    ])
    const tm = measureTriangles(tet)
    near(tm.volume, 96, 1e-4)
    nearVec(tm.centroid, [1.5, 2, 3], 1e-4)
    const expectedArea = 24 + 36 + 48 + 0.5 * Math.hypot(96, 72, 48)
    near(tm.surfaceArea, expectedArea, 1e-4)

    // Open planar L-sheet (zero volume) -> centroid falls back to area-weighted surface centroid
    // Square [0,2]x[0,2] (area 4, center (1,1)) + rect [2,4]x[0,1] (area 2, center (3,0.5))
    // Surface centroid = ((4*1 + 2*3)/6, (4*1 + 2*0.5)/6, 5) = (10/6, 5/6, 5)
    const sheet = Float32Array.from([
      0, 0, 5, 2, 0, 5, 2, 2, 5,
      0, 0, 5, 2, 2, 5, 0, 2, 5,
      2, 0, 5, 4, 0, 5, 4, 1, 5,
      2, 0, 5, 4, 1, 5, 2, 1, 5,
    ])
    const sm = measureTriangles(sheet)
    assert.equal(sm.hasVolume, false)
    near(sm.volume, 0)
    near(sm.surfaceArea, 6, 1e-5)
    nearVec(sm.surfaceCentroid, [10 / 6, 5 / 6, 5], 1e-5)
    nearVec(sm.centroid, [10 / 6, 5 / 6, 5], 1e-5)
  })

  // 3. Point-to-segment and point-to-edges distance on packed Float32Array
  await test('pointToSegmentDistance and pointToEdgesDistance handle interior, endpoints, degenerate and multi-edge Float32Arrays', () => {
    const seg = pointToSegmentDistance([5, 4, 3], [0, 0, 0], [10, 0, 0])
    near(seg.distance, 5)
    near(seg.t, 0.5)
    near(seg.segmentLength, 10)
    nearVec(seg.closest, [5, 0, 0])

    const before = pointToSegmentDistance([-3, 4, 0], [0, 0, 0], [10, 0, 0])
    near(before.distance, 5)
    near(before.t, 0)
    nearVec(before.closest, [0, 0, 0])

    const after = pointToSegmentDistance([13, 0, 4], [0, 0, 0], [10, 0, 0])
    near(after.distance, 5)
    near(after.t, 1)
    nearVec(after.closest, [10, 0, 0])

    // Zero-length degenerate segment
    const deg = pointToSegmentDistance([4, 3, 0], [1, -1, 0], [1, -1, 0])
    near(deg.distance, 5)
    near(deg.t, 0)
    near(deg.segmentLength, 0)
    nearVec(deg.closest, [1, -1, 0])

    // Multi-segment edge Float32Array
    const edges = Float32Array.from([
      0, 0, 0, 10, 0, 0,    // seg 0: length 10
      10, 0, 0, 10, 20, 0,  // seg 1: length 20
      10, 20, 0, 10, 20, 5, // seg 2: length 5
    ])
    near(totalEdgeLength(edges), 35)
    near(edgeSegmentLength(edges, 1), 20)
    near(edgeSegmentLength(edges, 99), 0)

    const hit = pointToEdgesDistance([13, 12, 4], edges)
    assert.ok(hit)
    assert.equal(hit.segmentIndex, 1)
    near(hit.distance, 5)
    near(hit.t, 0.6)
    nearVec(hit.closest, [10, 12, 0])
    nearVec(hit.delta, [-3, 0, -4])
    assert.equal(pointToEdgesDistance([0, 0, 0], new Float32Array(3)), null)
  })

  // 4. Point-to-triangles across all 7 Voronoi regions + degenerate triangle
  await test('pointToTrianglesDistance covers all 7 Voronoi regions and degenerate triangles', () => {
    // Triangle in XY plane: A=(0,0,0), B=(10,0,0), C=(0,10,0)
    const tri = Float32Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0])
    const cases: Array<[string, Vec3, Vec3, number]> = [
      ['vertex A', [-3, -4, 0], [0, 0, 0], 5],
      ['vertex B', [13, -4, 0], [10, 0, 0], 5],
      ['vertex C', [-3, 14, 0], [0, 10, 0], 5],
      ['edge AB', [4, -3, 4], [4, 0, 0], 5],
      ['edge AC', [-3, 6, 4], [0, 6, 0], 5],
      ['edge BC', [8, 8, 0], [5, 5, 0], Math.hypot(3, 3)],
      ['interior', [2, 3, 7], [2, 3, 0], 7],
    ]
    for (const [label, q, expectedClosest, expectedDist] of cases) {
      const hit = pointToTrianglesDistance(q, tri, ['face1'])
      assert.ok(hit, label)
      near(hit.distance, expectedDist, 1e-5, label)
      nearVec(hit.closest, expectedClosest, 1e-5, label)
      nearVec(hit.normal, [0, 0, 1], 1e-5, `${label} normal`)
      assert.equal(hit.owner, 'face1')
    }

    // Collinear degenerate triangle should not produce NaN
    const degen = Float32Array.from([0, 0, 0, 5, 0, 0, 10, 0, 0])
    const dHit = pointToTrianglesDistance([4, 3, 0], degen)
    assert.ok(dHit)
    near(dHit.distance, 3, 1e-5)
    nearVec(dHit.closest, [4, 0, 0], 1e-5)
  })

  // 5. Edge-to-edge 3D distance (skew, intersecting, parallel, degenerate)
  await test('edgeToEdgeDistance handles skew, intersecting, parallel, and degenerate 3D segments', () => {
    // Skew perpendicular segments: (t, 0, 0) and (5, u, 7) => dist = 7, closest (5,0,0) & (5,0,7), angle 90
    const skew = edgeToEdgeDistance([0, 0, 0], [10, 0, 0], [5, -4, 7], [5, 6, 7])
    near(skew.distance, 7)
    nearVec(skew.closestA, [5, 0, 0])
    nearVec(skew.closestB, [5, 0, 7])
    near(skew.angle, 90)
    assert.equal(skew.parallel, false)

    // Intersecting segments at (5, 5, 0)
    const inter = edgeToEdgeDistance([0, 0, 0], [10, 10, 0], [0, 10, 0], [10, 0, 0])
    near(inter.distance, 0)
    nearVec(inter.closestA, [5, 5, 0])
    nearVec(inter.closestB, [5, 5, 0])
    near(inter.angle, 90)

    // Parallel offset segments separated by 3 in Y and 4 in Z => dist = 5
    const par = edgeToEdgeDistance([0, 0, 0], [10, 0, 0], [2, 3, 4], [8, 3, 4])
    near(par.distance, 5)
    near(par.angle, 0)
    assert.equal(par.parallel, true)

    // Parallel non-overlapping segments along X separated by gap
    const parGap = edgeToEdgeDistance([0, 0, 0], [4, 0, 0], [7, 4, 0], [12, 4, 0])
    near(parGap.distance, 5)
    nearVec(parGap.closestA, [4, 0, 0])
    nearVec(parGap.closestB, [7, 4, 0])
    assert.equal(parGap.parallel, true)

    // Degenerate point segment vs line segment
    const deg = edgeToEdgeDistance([5, 3, 4], [5, 3, 4], [0, 0, 0], [10, 0, 0])
    near(deg.distance, 5)
    nearVec(deg.closestB, [5, 0, 0])

    // Point-to-point & angle helpers
    const pp = pointToPointDistance([1, 2, 3], [4, 6, 3])
    near(pp.distance, 5)
    nearVec(pp.delta, [3, 4, 0])
    nearVec(pp.midpoint, [2.5, 4, 3])
    near(angleBetweenVectors([1, 0, 0], [0, 1, 0]), 90)
    near(angleBetweenVectors([1, 0, 0], [-1, 0, 0]), 180)
    near(angleBetweenVectors([0, 0, 0], [1, 0, 0]), 0)
  })

  // 6. Manifold SolidMesh integration: L-prism exact volume vs surface centroid, Bearing mount, Assembly
  await test('Manifold SolidMesh integration: L-prism, Bearing mount, feature areas, edges, and assembly centroid', async () => {
    await initKernel()

    // Non-convex L-prism via Manifold: [0,10]x[0,10]x[0,10] + [10,20]x[0,4]x[0,10]
    const blockA: Feature = {
      ...base, id: 'a', name: 'A', op: 'new', body: 'a', shape: 'rect',
      x: 5, y: 5, z: 0, w: 10, d: 10, h: 10, radius: 0, size: 0,
    }
    const blockB: Feature = {
      ...base, id: 'b', name: 'B', op: 'join', body: 'a', shape: 'rect',
      x: 15, y: 2, z: 0, w: 10, d: 4, h: 10, radius: 0, size: 0,
    }
    const [lMesh] = buildSolids([blockA, blockB])
    const lm = measureSolid(lMesh)
    // Exact volume = 1000 + 400 = 1400
    // Exact volume centroid = (55/7, 29/7, 5)
    // Exact surface area = 2*(140) [top+bottom] + (20+4+10+6+10+10)*10 [perimeter=60 * h=10] = 280 + 600 = 880
    // Exact total sharp edges = 2*60 (top+bottom perimeter) + 6*10 (6 vertical corners) = 180
    near(lm.volume, 1400, 1e-2, 'L-prism volume')
    near(lm.volume, lMesh.volume, 1e-2, 'L-prism matches Manifold volume')
    near(lm.surfaceArea, 880, 1e-2, 'L-prism area')
    near(lm.totalEdgeLength, 180, 1e-2, 'L-prism totalEdgeLength')
    nearVec(lm.centroid, [55 / 7, 29 / 7, 5], 1e-3, 'L-prism volume centroid')
    nearVec(lm.bounds.min, [0, 0, 0], 1e-3)
    nearVec(lm.bounds.max, [20, 10, 10], 1e-3)

    // Point-to-edge on L-prism:
    // (13, 8, 5) is closest to vertical corner (10, 10, z) at distance hypot(3, 2) = sqrt(13)
    const outerEdge = pointToEdgesDistance([13, 8, 5], lMesh.edges)
    assert.ok(outerEdge)
    near(outerEdge.distance, Math.hypot(3, 2), 1e-3, 'L-prism outer corner edge distance')
    nearVec(outerEdge.closest, [10, 10, 5], 1e-3, 'L-prism outer corner edge closest')

    // (12, 6, 5) is closest to inner reflex vertical corner (10, 4, z) at distance hypot(2, 2) = sqrt(8)
    const reflexEdge = pointToEdgesDistance([12, 6, 5], lMesh.edges)
    assert.ok(reflexEdge)
    near(reflexEdge.distance, Math.hypot(2, 2), 1e-3, 'L-prism reflex edge distance')
    nearVec(reflexEdge.closest, [10, 4, 5], 1e-3, 'L-prism reflex edge closest')

    // Bearing mount sample()
    const [mount] = buildSolids(expand(sample().features))
    const mm = measureSolid(mount)
    const relVolErr = Math.abs(mm.volume - mount.volume) / mount.volume
    assert.ok(relVolErr < 1e-4, `Bearing mount volume mismatch: ${mm.volume} vs ${mount.volume}`)
    // Symmetric in X and Y around origin
    near(mm.centroid[0], 0, 1e-2, 'mount centroid X')
    near(mm.centroid[1], 0, 1e-2, 'mount centroid Y')
    assert.ok(mm.centroid[2] > 5 && mm.centroid[2] < 20, `unexpected mount centroid Z: ${mm.centroid[2]}`)
    nearVec(mm.bounds.min, [-58, -40, 0], 1e-2)
    nearVec(mm.bounds.max, [58, 40, 33], 1e-2)

    // Sum of featureAreas equals total surfaceArea
    assert.ok(mm.featureAreas)
    const areaByOwnerSum = Object.values(mm.featureAreas).reduce((s, a) => s + a, 0)
    near(areaByOwnerSum, mm.surfaceArea, 1e-2, 'featureAreas sum')

    const bossInfo = measureFeature(mount, 'boss')
    near(bossInfo.surfaceArea, mm.featureAreas['boss'], 1e-2)
    near(bossInfo.bounds.min[2], 15, 1e-2)
    near(bossInfo.bounds.max[2], 33, 1e-2)

    // Assembly measurement of 2 boxes: [0,10]^3 (vol 1000, c=(5,5,5)) and [20,40]x[0,10]x[0,10] (vol 2000, c=(30,5,5))
    const b1: Feature = { ...blockA, id: 'b1', body: 'b1', x: 5, y: 5, z: 0, w: 10, d: 10, h: 10 }
    const b2: Feature = { ...blockA, id: 'b2', body: 'b2', x: 30, y: 5, z: 0, w: 20, d: 10, h: 10 }
    const assembly = measureAssembly(buildSolids([b1, b2]))
    assert.equal(assembly.bodyCount, 2)
    near(assembly.volume, 3000, 1e-2)
    nearVec(assembly.centroid, [(1000 * 5 + 2000 * 30) / 3000, 5, 5], 1e-3)
    nearVec(assembly.bounds.min, [0, 0, 0], 1e-3)
    nearVec(assembly.bounds.max, [40, 10, 10], 1e-3)
  })

  // 7. Empty and malformed-length inputs
  await test('handles empty arrays and trailing partial floats safely', () => {
    const empty = measureTriangles(new Float32Array(0))
    assert.equal(empty.triangleCount, 0)
    assert.equal(empty.volume, 0)
    assert.equal(empty.surfaceArea, 0)
    assert.equal(empty.bounds.empty, true)
    assert.equal(boundingBox(new Float32Array(2)).empty, true)
    assert.equal(mergeBoundingBoxes([empty.bounds]).empty, true)
    assert.equal(pointToTrianglesDistance([0, 0, 0], new Float32Array(8)), null)
    assert.equal(pointToEdgesDistance([0, 0, 0], new Float32Array(5)), null)
    const emptyAsm = measureAssembly([])
    assert.equal(emptyAsm.bodyCount, 0)
    assert.equal(emptyAsm.bounds.empty, true)
  })

  console.log(`\nAll ${passed} measurement test suites passed!`)
}

runTests().catch(err => {
  console.error(err)
  process.exit(1)
})
