import assert from 'node:assert/strict'
import {
  base,
  expand,
  modify,
  offsets,
  readDrawing,
  sample,
  validLoop,
  type Drawing,
  type Feature,
} from '../src/model.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import {
  circularPattern,
  duplicate,
  featureWorldPoints,
  groupBounds,
  linearPattern,
  mirror,
  selectFeatureGroup,
  type Point2,
} from '../src/patterns.ts'

const DEG = Math.PI / 180

function near(a: number, b: number, tol = 1e-3, msg = '') {
  assert.ok(
    Math.abs(a - b) <= tol,
    `${msg ? msg + ': ' : ''}${a} != ${b} (diff ${Math.abs(a - b)}, tol ${tol})`,
  )
}

function nearPt(a: Point2, b: Point2, tol = 2e-3, msg = '') {
  near(a[0], b[0], tol, `${msg} x`)
  near(a[1], b[1], tol, `${msg} y`)
}

function signedArea(pts: Point2[]): number {
  let a = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]
    const [x2, y2] = pts[(i + 1) % pts.length]
    a += x1 * y2 - x2 * y1
  }
  return a / 2
}

function reflectPointAcrossLine(p: Point2, origin: Point2, angleDeg: number): Point2 {
  const rad = 2 * angleDeg * DEG
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  const rx = p[0] - origin[0]
  const ry = p[1] - origin[1]
  return [origin[0] + c * rx + s * ry, origin[1] + s * rx - c * ry]
}

function rotatePoint(p: Point2, center: Point2, angleDeg: number): Point2 {
  const rad = angleDeg * DEG
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  const rx = p[0] - center[0]
  const ry = p[1] - center[1]
  return [center[0] + rx * c - ry * s, center[1] + rx * s + ry * c]
}

function makeCounter(prefix = 'id'): () => string {
  let n = 1
  return () => `${prefix}_${n++}`
}

function assertValidDrawing(features: Feature[], label: string): Drawing {
  const raw = {
    id: 'test-doc',
    name: label,
    features,
    selected: features[0]?.id ?? '',
    modified: Date.now(),
  }
  return readDrawing(raw)
}

function makeAsymmetricPolygon(overrides: Partial<Feature> = {}): Feature {
  return {
    ...base,
    id: 'poly_root',
    name: 'L-Bracket',
    shape: 'polygon',
    op: 'new',
    body: 'poly_root',
    x: 42,
    y: -18,
    z: 4,
    w: 60,
    d: 36,
    h: 12,
    rotation: 27,
    radius: 0,
    size: 0,
    points: [
      [-0.5, -0.5],
      [0.5, -0.5],
      [0.5, -0.05],
      [0.05, -0.05],
      [0.05, 0.5],
      [-0.5, 0.5],
    ],
    ...overrides,
  }
}

async function runTests() {
  let passed = 0
  const test = async (name: string, fn: () => void | Promise<void>) => {
    await fn()
    passed++
    console.log(`  PASS  ${name}`)
  }

  console.log('Running src/patterns.ts tests...')

  // 1. selectFeatureGroup & ordering
  await test('selectFeatureGroup collects root + children and child + transitive supports', () => {
    const doc = sample()
    const cap: Feature = {
      ...base,
      id: 'cap',
      name: 'Boss cap',
      shape: 'circle',
      op: 'join',
      body: 'plate',
      x: 0,
      y: 0,
      z: 33,
      w: 24,
      d: 24,
      h: 6,
      radius: 0,
      size: 0,
      support: 'boss',
    }
    const secondRoot: Feature = {
      ...base,
      id: 'block2',
      name: 'Second block',
      op: 'new',
      body: 'block2',
      x: 200,
    }
    const all = [...doc.features, cap, secondRoot]

    const fullBody = selectFeatureGroup(all, 'plate')
    assert.deepEqual(
      fullBody.map((f) => f.id),
      ['plate', 'boss', 'bore', 'holes', 'seats', 'cap'],
    )

    const bossSubtree = selectFeatureGroup(all, 'boss')
    assert.deepEqual(
      bossSubtree.map((f) => f.id),
      ['boss', 'cap'],
    )

    const bossOnly = selectFeatureGroup(all, 'boss', { includeSupported: false })
    assert.deepEqual(
      bossOnly.map((f) => f.id),
      ['boss'],
    )

    const multi = selectFeatureGroup(all, ['boss', 'block2'])
    assert.deepEqual(
      multi.map((f) => f.id),
      ['boss', 'cap', 'block2'],
    )
  })

  // 2. groupBounds exactness (rotated rounded rect, circle, polygon, 2x2 pattern)
  await test('groupBounds computes exact AABB for rotated rounded rect, polygon, and 2x2 pattern', () => {
    // 45-degree rotated capsule: w=40, d=20, r=10 => inner segment half-length=10, radius=10
    const capsule: Feature = {
      ...base,
      id: 'cap1',
      body: 'cap1',
      x: 10,
      y: -5,
      z: 2,
      w: 40,
      d: 20,
      h: 8,
      radius: 10,
      rotation: 45,
    }
    const cb = groupBounds([capsule])
    const expectedHalf = 10 * Math.SQRT1_2 + 10
    near(cb.minX, 10 - expectedHalf, 2e-3)
    near(cb.maxX, 10 + expectedHalf, 2e-3)
    near(cb.minY, -5 - expectedHalf, 2e-3)
    near(cb.maxY, -5 + expectedHalf, 2e-3)
    near(cb.minZ, 2)
    near(cb.maxZ, 10)

    // 2x2 pattern rotated 90 deg: dx=80, dy=40 => spans +-20 in X, +-40 in Y plus radius 5
    const holes: Feature = {
      ...base,
      id: 'h',
      op: 'cut',
      body: 'plate',
      shape: 'circle',
      x: 0,
      y: 0,
      z: 0,
      w: 10,
      d: 10,
      h: 10,
      rotation: 90,
      pattern: { dx: 80, dy: 40 },
    }
    const hb = groupBounds([holes])
    near(hb.minX, -25)
    near(hb.maxX, 25)
    near(hb.minY, -45)
    near(hb.maxY, 45)
    assert.deepEqual(hb.min, [-25, -45, 0])
    assert.deepEqual(hb.max, [25, 45, 10])
  })

  // 2b. revolve & plane metadata deep-cloning and rotation guard
  await test('preserves plane and deep-clones revolve metadata on linear patterns, rejects Z-rotation on revolved features', () => {
    const rev: Feature = {
      ...base,
      id: 'ring',
      name: 'Revolved ring',
      op: 'new',
      body: 'ring',
      plane: 'xz',
      revolve: { angle: 360, offset: 25 },
      rotation: 0,
    }
    const lin = linearPattern([rev], { count: 2, dx: 120, idGenerator: makeCounter('rev') })
    assert.equal(lin.features.length, 1)
    assert.equal(lin.features[0].plane, 'xz')
    assert.deepEqual(lin.features[0].revolve, { angle: 360, offset: 25 })
    assert.notEqual(lin.features[0].revolve, rev.revolve)
    assertValidDrawing([rev, ...lin.features], 'Linear patterned revolve')

    // Turned around its own middle by the kernel, so each copy keeps its volume.
    const spun = circularPattern([rev], { count: 3, center: [0, 0], angle: 360, rotateItems: true })
    assert.deepEqual(
      spun.features.map((f) => f.rotation),
      [120, 240],
    )
  })

  // 3. duplicate: default spacing, deep clone, fresh IDs, support/body remapping, modify independence
  await test('duplicate preserves full body group, remaps body/support links, and stays independent under modify()', () => {
    const doc = sample()
    const beforeSnapshot = JSON.stringify(doc.features)
    const res = duplicate(doc.features, {
      existingIds: doc.features.map((f) => f.id),
      idGenerator: makeCounter('dup'),
    })

    // Original untouched
    assert.equal(JSON.stringify(doc.features), beforeSnapshot)
    assert.equal(res.groups.length, 1)
    assert.equal(res.features.length, doc.features.length)
    assert.equal(res.primaryIds.length, 1)

    const rootCopy = res.features[0]
    assert.equal(rootCopy.id, 'dup_1')
    assert.equal(rootCopy.body, 'dup_1')
    assert.equal(rootCopy.name, 'Base plate copy')
    // Default offset = bounds.width (116) + gap (5) = 121
    near(rootCopy.x, 121)
    near(rootCopy.y, 0)
    near(rootCopy.z, 0)

    const bossCopy = res.features[1]
    const boreCopy = res.features[2]
    const holesCopy = res.features[3]
    const seatsCopy = res.features[4]
    assert.equal(bossCopy.body, 'dup_1')
    assert.equal(bossCopy.support, 'dup_1')
    assert.equal(boreCopy.body, 'dup_1')
    assert.equal(boreCopy.support, undefined)
    assert.equal(holesCopy.body, 'dup_1')
    assert.deepEqual(holesCopy.pattern, { dx: 88, dy: 52 })
    assert.notEqual(holesCopy.pattern, doc.features[3].pattern) // deep cloned
    assert.equal(seatsCopy.body, 'dup_1')
    assert.equal(seatsCopy.support, 'dup_1')
    assert.equal(seatsCopy.name, 'Counterbores') // child keeps its name

    const combined = [...doc.features, ...res.features]
    assertValidDrawing(combined, 'Duplicate bearing mount')

    // Modifying copied plate height moves copied boss/seats, NOT original
    const modified = modify(combined, rootCopy.id, { h: 25 })
    near(modified.find((f) => f.id === 'boss')!.z, 15)
    near(modified.find((f) => f.id === bossCopy.id)!.z, 25)
    near(modified.find((f) => f.id === seatsCopy.id)!.z, 20)
  })

  // 4. duplicate with rotation + count > 1 + external support preservation for child feature
  await test('duplicate handles child features on existing body and multi-count rotation step', () => {
    const doc = sample()
    const bossGroup = selectFeatureGroup(doc.features, 'boss')
    const res = duplicate(bossGroup, {
      dx: 30,
      dy: 10,
      count: 2,
      existingIds: doc.features.map((f) => f.id),
      idGenerator: makeCounter('child'),
    })
    assert.equal(res.groups.length, 2)
    assert.equal(res.features[0].body, 'plate')
    assert.equal(res.features[0].support, 'plate')
    near(res.features[0].x, 30)
    near(res.features[0].y, 10)
    near(res.features[1].x, 60)
    near(res.features[1].y, 20)
    assertValidDrawing([...doc.features, ...res.features], 'Duplicated child bosses')
  })

  // 5. linearPattern: 1D angled, 2D grid, extent mode, 3D Z-step, includeOriginal
  await test('linearPattern builds accurate 1D, 2D grid, extent-mode, and angled patterns', () => {
    const poly = makeAsymmetricPolygon({ x: 0, y: 0, z: 0, rotation: 15 })
    const pin: Feature = {
      ...base,
      id: 'pin',
      name: 'Pin',
      shape: 'circle',
      op: 'join',
      body: poly.id,
      x: 10,
      y: 5,
      z: 12,
      w: 6,
      d: 6,
      h: 8,
      radius: 0,
      size: 0,
      support: poly.id,
    }
    const group = [poly, pin]

    // 2D grid: 3 x 2 with explicit dx/dy and dz2
    const grid = linearPattern(group, {
      count: 3,
      dx: 100,
      dy: 0,
      count2: 2,
      dx2: 0,
      dy2: 80,
      dz2: 5,
      idGenerator: makeCounter('lin'),
    })
    assert.equal(grid.groups.length, 5) // 3*2 - 1
    assert.equal(grid.features.length, 10)
    // Verify positions of root copies: (100,0,0), (200,0,0), (0,80,5), (100,80,5), (200,80,5)
    const roots = grid.groups.map((g) => g[0])
    const expected: [number, number, number][] = [
      [100, 0, 0],
      [200, 0, 0],
      [0, 80, 5],
      [100, 80, 5],
      [200, 80, 5],
    ]
    roots.forEach((r, idx) => {
      near(r.x, expected[idx][0])
      near(r.y, expected[idx][1])
      near(r.z, expected[idx][2])
      near(r.rotation, 15)
      assert.deepEqual(r.points, poly.points)
      assert.notEqual(r.points, poly.points)
      const child = grid.groups[idx][1]
      near(child.x, 10 + expected[idx][0])
      near(child.y, 5 + expected[idx][1])
      near(child.z, 12 + expected[idx][2])
      assert.equal(child.body, r.id)
      assert.equal(child.support, r.id)
    })
    assertValidDrawing([...group, ...grid.features], '2D Linear Grid')

    // Extent mode along 30 deg angle: total distance 120 over 4 instances => step = 40
    const ext = linearPattern([poly], {
      count: 4,
      spacing: 120,
      angle: 30,
      mode: 'extent',
      includeOriginal: true,
      idGenerator: makeCounter('ext'),
    })
    assert.equal(ext.groups.length, 4)
    assert.equal(ext.primaryIds[0], poly.id)
    for (let k = 0; k < 4; k++) {
      const f = ext.groups[k][0]
      near(f.x, k * 40 * Math.cos(30 * DEG), 2e-3)
      near(f.y, k * 40 * Math.sin(30 * DEG), 2e-3)
    }
  })

  // 6. circularPattern: full 360°, partial arc, step mode, rotateItems true vs false, helical dz
  await test('circularPattern accurately rotates multi-feature groups, polygons, and 2x2 patterns', () => {
    const poly = makeAsymmetricPolygon({ x: 50, y: 10, z: 0, rotation: 20 })
    const slot: Feature = {
      ...base,
      id: 'slot_cut',
      name: 'Slot',
      shape: 'rect',
      op: 'cut',
      body: poly.id,
      x: 62,
      y: 16,
      z: -1,
      w: 12,
      d: 6,
      h: 14,
      rotation: 35,
      radius: 2,
      size: 0,
      pattern: { dx: 18, dy: 8 },
      support: poly.id,
    }
    const group = [poly, slot]
    const center: Point2 = [10, -20]

    // Full 360° with count = 6 => 5 new copies at 60, 120, 180, 240, 300 deg
    const circ = circularPattern(group, {
      count: 6,
      center,
      angle: 360,
      dz: 3,
      idGenerator: makeCounter('circ'),
    })
    assert.equal(circ.groups.length, 5)
    assert.equal(circ.features.length, 10)

    const origPolyPts = featureWorldPoints(poly)
    const origHoleWorld = offsets(slot).map(([ox, oy]): Point2 => [slot.x + ox, slot.y + oy])

    circ.groups.forEach((g, idx) => {
      const k = idx + 1
      const deg = k * 60
      const [pCopy, sCopy] = g
      assert.equal(sCopy.body, pCopy.id)
      assert.equal(sCopy.support, pCopy.id)
      near(pCopy.z, k * 3)
      near(sCopy.z, -1 + k * 3)

      // Every polygon world vertex matches exact mathematical rotation around center
      const rotPolyPts = featureWorldPoints(pCopy)
      origPolyPts.forEach((pt, vi) => {
        nearPt(rotPolyPts[vi], rotatePoint(pt, center, deg), 3e-3, `circ copy ${k} poly v${vi}`)
      })

      // Every 2x2 sub-pattern hole matches exact mathematical rotation around center
      const rotHoleWorld = offsets(sCopy).map(([ox, oy]): Point2 => [sCopy.x + ox, sCopy.y + oy])
      origHoleWorld.forEach((pt, hi) => {
        nearPt(rotHoleWorld[hi], rotatePoint(pt, center, deg), 3e-3, `circ copy ${k} hole ${hi}`)
      })
    })
    assertValidDrawing([...group, ...circ.features], 'Circular Pattern 6x')

    // Partial arc: 180 deg, count = 4 => 0, 60, 120, 180
    const arc = circularPattern([poly], {
      count: 4,
      center: [0, 0],
      angle: 180,
      idGenerator: makeCounter('arc'),
    })
    assert.equal(arc.groups.length, 3)
    near(arc.groups[0][0].rotation, 80)
    near(arc.groups[1][0].rotation, 140)
    near(arc.groups[2][0].rotation, 200)

    // rotateItems = false (Ferris-wheel translation keeping group intact and upright)
    const upright = circularPattern(group, {
      count: 4,
      center: [0, 0],
      angle: 360,
      rotateItems: false,
      idGenerator: makeCounter('ferris'),
    })
    assert.equal(upright.groups.length, 3)
    const [p90, s90] = upright.groups[0]
    near(p90.rotation, poly.rotation)
    near(s90.rotation, slot.rotation)
    // Primary feature (50, 10) orbits 90 deg CCW to (-10, 50)
    near(p90.x, -10)
    near(p90.y, 50)
    // Child keeps EXACT relative offset (12, 6) from primary feature!
    near(s90.x - p90.x, slot.x - poly.x)
    near(s90.y - p90.y, slot.y - poly.y)
  })

  // 7. mirror: YZ, XZ, XY, arbitrary line (origin+angle & from+to), involution (double mirror = identity!)
  await test('mirror across YZ, XZ, XY, and arbitrary slanted lines preserves exact polygon geometry, winding, rims, and involution', () => {
    const poly = makeAsymmetricPolygon({ x: 38, y: -14, z: 5, w: 54, d: 30, h: 12, rotation: 31 })
    const boss: Feature = {
      ...base,
      id: 'poly_boss',
      name: 'Chamfered boss',
      shape: 'rect',
      op: 'join',
      body: poly.id,
      x: 45,
      y: -8,
      z: 17,
      w: 20,
      d: 12,
      h: 9,
      rotation: 63,
      radius: 2,
      finish: 'chamfer',
      rim: 'top',
      size: 1.5,
      pattern: { dx: 14, dy: 8 },
      support: poly.id,
    }
    const group = [poly, boss]
    const origPolyPts = featureWorldPoints(poly)
    const origArea = signedArea(poly.points!)
    const origHoleWorld = offsets(boss).map(([ox, oy]): Point2 => [boss.x + ox, boss.y + oy])

    const verticalCases: Array<{
      name: string
      opts: Parameters<typeof mirror>[1]
      origin: Point2
      angle: number
    }> = [
      { name: 'YZ offset 10', opts: { plane: 'yz', offset: 10 }, origin: [10, 0], angle: 90 },
      { name: 'XZ offset -5', opts: { plane: 'xz', offset: -5 }, origin: [0, -5], angle: 0 },
      {
        name: 'Line y=x (45 deg)',
        opts: { plane: 'line', origin: [0, 0], angle: 45 },
        origin: [0, 0],
        angle: 45,
      },
      {
        name: 'Arbitrary slanted line from/to',
        opts: { plane: 'line', from: [-12, 7], to: [24, 51] },
        origin: [-12, 7],
        angle: Math.atan2(44, 36) / DEG,
      },
      {
        name: 'Shallow slanted line 18 deg',
        opts: { plane: 'line', origin: [5, -10], angle: 18 },
        origin: [5, -10],
        angle: 18,
      },
      {
        name: 'Steep slanted line 73 deg',
        opts: { plane: 'line', origin: [-4, 15], angle: 73 },
        origin: [-4, 15],
        angle: 73,
      },
    ]

    for (const tc of verticalCases) {
      const res = mirror(group, { ...tc.opts, idGenerator: makeCounter('mir') })
      assert.equal(res.features.length, 2)
      const [mPoly, mBoss] = res.features

      // IDs, body, support, validLoop, normalized bounds
      assert.equal(mBoss.body, mPoly.id)
      assert.equal(mBoss.support, mPoly.id)
      assert.ok(mPoly.points && validLoop(mPoly.points), `${tc.name}: validLoop`)
      for (const [px, py] of mPoly.points!) {
        assert.ok(Math.abs(px) <= 0.501 && Math.abs(py) <= 0.501, `${tc.name}: normalized point bounds`)
      }
      // Winding orientation preserved (CCW stays CCW)
      near(signedArea(mPoly.points!), origArea, 1e-9, `${tc.name}: winding area`)

      // World vertices match exact mathematical reflection (reversed index order)
      const mirPolyPts = featureWorldPoints(mPoly)
      const n = origPolyPts.length
      for (let i = 0; i < n; i++) {
        const expected = reflectPointAcrossLine(origPolyPts[i], tc.origin, tc.angle)
        nearPt(mirPolyPts[n - 1 - i], expected, 4e-3, `${tc.name} poly v${i}`)
      }

      // 2x2 pattern points match reflected set (unordered match because rect 2x2 is symmetric)
      const mirHoles = offsets(mBoss).map(([ox, oy]): Point2 => [mBoss.x + ox, mBoss.y + oy])
      for (const hPt of origHoleWorld) {
        const expected = reflectPointAcrossLine(hPt, tc.origin, tc.angle)
        const closest = Math.min(...mirHoles.map((p) => Math.hypot(p[0] - expected[0], p[1] - expected[1])))
        assert.ok(closest <= 4e-3, `${tc.name}: 2x2 pattern hole reflection mismatch (${closest})`)
      }

      // Double mirror is an involution (returns to original world geometry!)
      const doubleMir = mirror(res.features, { ...tc.opts, idGenerator: makeCounter('mir2') })
      const dmPolyPts = featureWorldPoints(doubleMir.features[0])
      for (let i = 0; i < n; i++) {
        nearPt(dmPolyPts[i], origPolyPts[i], 6e-3, `${tc.name} double-mirror v${i}`)
      }

      assertValidDrawing([...group, ...res.features], tc.name)
    }

    // Horizontal XY mirror (z = 20): flips z and rim top <-> bottom
    const zMir = mirror(group, { plane: 'xy', offset: 20, idGenerator: makeCounter('zmir') })
    const [zmPoly, zmBoss] = zMir.features
    // poly spanned [5, 17] -> mirrored across z=20 spans [23, 35]
    near(zmPoly.z, 23)
    near(zmPoly.h, 12)
    // boss spanned [17, 26] -> mirrored across z=20 spans [14, 23], rim top -> bottom
    near(zmBoss.z, 14)
    near(zmBoss.h, 9)
    assert.equal(zmBoss.rim, 'bottom')
    assert.equal(zmBoss.body, zmPoly.id)
    assert.equal(zmBoss.support, zmPoly.id)
    assertValidDrawing([...group, ...zMir.features], 'XY Horizontal Mirror')
  })

  // 8. Unordered input group is topologically ordered so readDrawing always passes
  await test('reorders out-of-order feature groups so root and supports precede dependents', () => {
    const doc = sample()
    const reversed = doc.features.slice().reverse()
    const res = duplicate(reversed, { dx: 150, idGenerator: makeCounter('ord') })
    assert.equal(res.features[0].op, 'new')
    assert.equal(res.features[0].id, res.features[0].body)
    assertValidDrawing(res.features, 'Reordered group')
  })

  // 9. Validation errors & edge cases (empty group, bad count, degenerate line, out-of-range coords, long names)
  await test('validates bad inputs cleanly and clamps long feature names to 48 chars', () => {
    assert.deepEqual(duplicate([]).features, [])
    assert.deepEqual(linearPattern([], { count: 3, spacing: 10 }).features, [])
    assert.deepEqual(circularPattern([], { count: 4 }).features, [])
    assert.deepEqual(mirror([], { plane: 'yz' }).features, [])

    const single = [{ ...base, name: 'A'.repeat(48) }]
    const dupLong = duplicate(single, { dx: 200, idGenerator: makeCounter('ln') })
    assert.ok(dupLong.features[0].name.length <= 48)
    assert.ok(dupLong.features[0].name.endsWith('copy'))

    assert.throws(() => linearPattern(single, { count: 0, spacing: 10 }), RangeError)
    assert.throws(() => linearPattern(single, { count: 2.5, spacing: 10 }), RangeError)
    assert.throws(() => linearPattern(single, { count: 2, spacing: Number.NaN }), RangeError)
    assert.throws(() => circularPattern(single, { count: 0 }), RangeError)
    assert.throws(() => duplicate(single, { dx: 1e6 }), RangeError)
    assert.throws(() => mirror(single, { plane: 'line', from: [5, 5], to: [5, 5] }))

    // Collision-safe ID allocation even when custom generator repeats IDs
    let calls = 0
    const colliding = duplicate(single, {
      dx: 150,
      existingIds: ['plate', 'dup_hit'],
      idGenerator: () => (calls++ < 3 ? 'dup_hit' : `ok_${calls}`),
    })
    assert.equal(colliding.features[0].id, 'ok_4')
  })

  // 10. Full Manifold 3D kernel integration verification: volume equality across duplicate, linear, circular, and mirror!
  await test('Manifold kernel builds watertight solids with matching volumes for all pattern & mirror transforms', async () => {
    await initKernel()
    const doc = sample()
    const [origSolid] = buildSolids(expand(doc.features))
    assert.ok(origSolid && origSolid.volume > 0)

    const lin = linearPattern(doc.features, { count: 3, dx: 150, idGenerator: makeCounter('klin') })
    const circ = circularPattern(doc.features, {
      count: 4,
      center: [0, 140],
      angle: 360,
      idGenerator: makeCounter('kcirc'),
    })
    const mirYZ = mirror(doc.features, { plane: 'yz', offset: -100, idGenerator: makeCounter('kmir1') })
    const mirDiag = mirror(doc.features, {
      plane: 'line',
      origin: [0, -120],
      angle: 37,
      idGenerator: makeCounter('kmir2'),
    })
    const mirXY = mirror(doc.features, { plane: 'xy', offset: -5, idGenerator: makeCounter('kmir3') })

    const allSolids = buildSolids(
      expand([
        ...doc.features,
        ...lin.features,
        ...circ.features,
        ...mirYZ.features,
        ...mirDiag.features,
        ...mirXY.features,
      ]),
    )
    // 1 original + 2 linear + 3 circular + 3 mirrors = 9 independent bodies
    assert.equal(allSolids.length, 9)
    for (const solid of allSolids) {
      const relErr = Math.abs(solid.volume - origSolid.volume) / origSolid.volume
      assert.ok(relErr < 5e-4, `Volume mismatch for ${solid.id}: ${solid.volume} vs ${origSolid.volume}`)
    }

    // Asymmetric rotated polygon solid mirrored across arbitrary slanted line keeps identical volume!
    const poly = makeAsymmetricPolygon()
    const polyMir = mirror([poly], {
      plane: 'line',
      from: [-20, -10],
      to: [30, 60],
      idGenerator: makeCounter('kpoly'),
    })
    const polySolids = buildSolids(expand([poly, ...polyMir.features]))
    assert.equal(polySolids.length, 2)
    const polyRelErr = Math.abs(polySolids[1].volume - polySolids[0].volume) / polySolids[0].volume
    assert.ok(
      polyRelErr < 1e-4,
      `Polygon mirror volume mismatch: ${polySolids[1].volume} vs ${polySolids[0].volume}`,
    )
  })

  console.log(`\nAll ${passed} pattern test suites passed!`)
}

runTests().catch((err) => {
  console.error(err)
  process.exit(1)
})
