import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inspectScene, sceneDrawing, selectionBox, placement } from '../src/exchange/scene.ts'
import { exportScene, exportLayeredSculpt } from '../src/exchange/glbExport.ts'
import { readScene } from '../src/exchange/glbImport.ts'
import { glbReader } from '../src/exchange/glbRead.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { base, readDrawing, expand } from '../src/model.ts'
import { exportProject, openFile, appendDrawing } from '../src/files.ts'
import { exportLimit } from '../src/exportLimits.ts'
import { startBody } from '../src/sculpt/draft.ts'
import { editLayer } from '../src/sculpt/layers.ts'
import { reviewRecipe } from '../src/agent/review.ts'
import { starters } from '../src/agent/templates.ts'
import { recoverPlate, isSTLPlateCandidate } from '../src/plateRecovery.ts'
import { holeLayout, spaceHoles } from '../src/holeSpacing.ts'
import { exportSTEP, importSTEP } from '../src/step.ts'
import { boundingBox } from '../src/measurements.ts'

await initKernel()
const asFile = (blob, name = 'Test.glb') => new File([blob], name, { type: 'model/gltf-binary' })
const example = (id) => reviewRecipe(starters.find((s) => s.id === id).model)
const close = (a, b, eps = 1e-4) =>
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < eps, String(a) + ' vs ' + String(b))
const dims = (a, b, eps) => {
  assert.equal(a.length, b.length)
  a.forEach((v, i) => close(v, b[i], eps))
}
const plate = { ...base, w: 80, d: 40, h: 4, radius: 0, size: 0, color: '#d54854', name: 'Bracket • façade' }
const circle = { ...plate, id: 'hole', shape: 'circle', op: 'cut', x: -25, w: 6, d: 6, h: 6, z: -1 }
const second = { ...circle, id: 'second', x: 25 }
const flat = [plate, circle, second]
const boxData = async () => exportScene([plate], buildSolids([plate])).arrayBuffer()
const parsed = (bytes) => readScene(bytes, 'Assembly.glb')

// Build independent GLBs for non-default accessor layouts and return trips.
function make(doc, buffer) {
  const json = Buffer.from(JSON.stringify(doc))
  const length = Math.ceil(json.length / 4) * 4
  const size = Math.ceil(buffer.byteLength / 4) * 4
  const bytes = new ArrayBuffer(28 + length + size)
  const v = new DataView(bytes)
  const init = [0x46546c67, 2, bytes.byteLength, length, 0x4e4f534a]
  init.forEach((x, i) => v.setUint32(i * 4, x, true))
  new Uint8Array(bytes, 20, length).fill(32).set(json)
  v.setUint32(20 + length, size, true)
  v.setUint32(24 + length, 0x004e4942, true)
  new Uint8Array(bytes, 28 + length).set(new Uint8Array(buffer))
  return bytes
}
function modify(bytes, change) {
  const doc = glbReader(bytes).document
  const bin = bytes.slice(28 + new DataView(bytes).getUint32(12, true))
  change(doc, bin)
  return make(doc, bin)
}

test('GLB uses metres, right-handed Y up, one closed indexed object per visible result', async () => {
  const pivot = [-11, 17, 5]
  const moved = { ...plate, x: pivot[0], y: pivot[1], z: pivot[2] - 2 }
  const hidden = { ...plate, id: 'extra', body: 'extra', name: 'Private hidden material', hidden: true }
  const all = [moved, hidden]
  const data = await exportScene(all, buildSolids(all)).arrayBuffer()
  const { document: doc, accessor } = glbReader(data)
  assert.equal(doc.nodes.length, 1)
  assert.equal(doc.nodes[0].name, plate.name)
  assert.deepEqual(doc.nodes[0].translation, [-0.011, 0.005, -0.017])
  assert.equal(doc.buffers[0].uri, undefined)
  assert.ok(!JSON.stringify(doc).includes(hidden.name))
  const prim = doc.meshes[0].primitives[0]
  assert.equal(accessor(prim.attributes.POSITION, 3).length, 24)
  assert.equal(accessor(prim.indices, 1).length, 36)
  const preview = await inspectScene(asFile(data))
  const result = sceneDrawing(preview).features[0]
  assert.equal(result.color, plate.color)
  assert.equal(result.mesh.format, 'glb')
  dims(selectionBox(preview.parts).size, [80, 40, 4])
  dims([result.x, result.y, result.z + result.h / 2], pivot)
})
test('dial selection maintains body names and spacing, optional single scale and recenter, IDs are isolated', async () => {
  const { doc, meshes } = await example('dial')
  const file = asFile(exportScene(doc.features, meshes))
  const scene = await inspectScene(file)
  const original = await openFile(file)
  assert.equal(original.features.length, 4)
  assert.deepEqual(
    original.features.map((f) => f.name),
    meshes.map((m) => doc.features.find((f) => f.id === m.id).name),
  )
  assert.ok(original.features.every((f) => !f.mesh.layers))
  assert.equal(original.parameters, undefined)
  const selected = new Set(scene.parts.slice(1, 3).map((p) => p.id))
  const pick = sceneDrawing(scene, { selected, length: 42, keepPosition: false })
  const box = selectionBox(buildSolids(pick.features).map((m) => ({ box: boundingBox(m.positions) })))
  dims([box.center[0], box.center[1], box.min[2]], [0, 0, 0])
  close(Math.max(...box.size), 42)
  const merged = appendDrawing(doc, pick)
  assert.equal(merged.features.length, doc.features.length + 2)
  assert.equal(new Set(merged.features.map((f) => f.id)).size, merged.features.length)
  assert.throws(() => sceneDrawing(scene, { selected: new Set() }), /at least one/)
  assert.throws(() => sceneDrawing(scene, { length: Infinity }), /positive/)
  assert.throws(() => placement(scene.parts, { length: 0.01 }), /Resize/)
})
test('flat GLB becomes an independent CAD plate with editable bores and re-openable STEP', async () => {
  const file = asFile(exportScene(flat, buildSolids(expand(flat))))
  const original = await openFile(file)
  assert.ok(isSTLPlateCandidate(original))
  const { copy, holes } = recoverPlate(original)
  assert.equal(holes.length, 2)
  assert.ok(copy.features.every((f) => !f.mesh))
  const changed = readDrawing({
    ...copy,
    ...spaceHoles(copy, holeLayout(copy), { first: 0, second: 1, span: 55, anchor: 'middle', diameter: 6.35 }),
  })
  dims(
    holeLayout(changed).holes.map((h) => Math.abs(h.at[0])),
    [27.5, 27.5],
  )
  assert.equal(original.features.length, 1)
  assert.equal(original.features[0].mesh.format, 'glb')
  const imported = await importSTEP(await exportSTEP(changed.features))
  assert.equal(imported.bounds.length, 1)
})
test('editable sculpt GLB preserves masks of visibility and strengths while a normal scene omits layers', async () => {
  const { doc, meshes } = await example('pebble')
  const shell = structuredClone(doc.features.find((f) => f.id === 'shell'))
  shell.rotation = 34
  shell.plane = 'xz'
  const layer = shell.mesh.layers.items[1]
  const shaped = startBody({ ...doc, features: [shell] }, shell.id).surface
  editLayer(shaped, { kind: 'amount', index: 1, amount: 47 })
  editLayer(shaped, { kind: 'visibility', index: 1 })
  const { newForm } = await import('../src/sculpt/surface.ts')
  const model = newForm(shell.name, shell.color, shaped, [shell.x, shell.y, shell.z + shell.h / 2], shell)
  const file = asFile(exportLayeredSculpt(model))
  const scene = await inspectScene(file)
  const reopened = sceneDrawing(scene)
  const f = reopened.features[0]
  assert.equal(f.mesh.layers.items[1].amount, 47)
  assert.equal(f.mesh.layers.items[1].visible, false)
  assert.equal(f.mesh.layers.items[1].name, layer.name)
  assert.ok(!isSTLPlateCandidate(reopened))
  const originalBox = boundingBox(buildSolids([model])[0].positions)
  const currentBox = boundingBox(buildSolids([f])[0].positions)
  dims(originalBox.center, currentBox.center, 0.0001)
  dims(originalBox.size, currentBox.size, 0.0001)
  const drawing = readDrawing(JSON.parse(await exportProject(reopened).text()))
  const surf = startBody(drawing, drawing.selected).surface
  const before = surf.positions.slice()
  editLayer(surf, { kind: 'visibility', index: 1 })
  assert.ok(surf.positions.some((v, i) => Math.abs(v - before[i]) > 1e-5))
  editLayer(surf, { kind: 'visibility', index: 1 })
  for (let i = 0; i < before.length; i++) close(surf.positions[i], before[i])
  assert.equal(sceneDrawing(scene, { keepLayers: false }).features[0].mesh.layers, undefined)
  const standard = glbReader(await exportScene(doc.features, meshes).arrayBuffer()).document
  assert.ok(standard.meshes.every((m) => !m.weights && !m.primitives[0].targets && !m.extras))
})
test('node hierarchy, scale, reflection and scene selection survive import', async () => {
  const bytes = modify(await boxData(), (doc) => {
    doc.nodes.push({ matrix: [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.002, 0.003, -0.004, 1], children: [0, 2] })
    doc.nodes.push({ mesh: 0, name: 'Sister', scale: [2, 1, 1], translation: [0.15, 0.002, 0] })
    doc.scenes = [{ nodes: [0] }, { nodes: [1] }]
    doc.scene = 1
  })
  const scene = await inspectScene(asFile(bytes))
  assert.equal(scene.parts.length, 2)
  dims(scene.parts[0].box.center, [2, 4, 5])
  dims(scene.parts[1].box.center, [-148, 4, 5])
  dims(scene.parts[1].box.size, [160, 40, 4])
  const moved = sceneDrawing(scene)
  for (const mesh of buildSolids(moved.features)) assert.ok(mesh.volume > 0)
})
test('open surfaces can be left out of a solid assembly, with no silent import of partial data', async () => {
  const bytes = modify(await boxData(), (doc) => {
    doc.accessors.push({ ...doc.accessors[1], count: 3 })
    doc.meshes.push({ primitives: [{ attributes: { POSITION: 0 }, indices: 2 }] })
    doc.nodes.push({ name: 'Display floor', mesh: 1 })
    doc.scenes[0].nodes.push(1)
  })
  const file = asFile(bytes)
  const scene = await inspectScene(file)
  assert.equal(scene.meshes.length, 1)
  assert.ok(scene.parts[1].issue)
  assert.equal(sceneDrawing(scene).features.length, 1)
  await assert.rejects(() => openFile(file), /separately/)
  const flat = modify(bytes, (doc) => {
    doc.scenes[0].nodes = [1]
  })
  await assert.rejects(() => inspectScene(asFile(flat)), /no closed solids/)
})
test('dense, interleaved, sparse, and 8/16/32 bit index accessors stay bounded', async () => {
  const data = new ArrayBuffer(64)
  new Float32Array(data, 0, 8).set([1, 2, 3, 0, 4, 5, 6, 0])
  new Uint8Array(data, 32, 1).set([1])
  new Float32Array(data, 36, 3).set([-2, 3, 5])
  new Uint16Array(data, 48, 3).set([0, 1, 2])
  const doc = {
    asset: { version: '2.0' },
    buffers: [{ byteLength: 64 }],
    bufferViews: [
      { buffer: 0, byteLength: 32, byteStride: 16 },
      { buffer: 0, byteLength: 1, byteOffset: 32 },
      { buffer: 0, byteLength: 12, byteOffset: 36 },
      { buffer: 0, byteLength: 6, byteOffset: 48 },
    ],
    accessors: [
      { bufferView: 0, componentType: 5126, type: 'VEC3', count: 2 },
      {
        type: 'VEC3',
        componentType: 5126,
        count: 2,
        sparse: { count: 1, indices: { bufferView: 1, componentType: 5121 }, values: { bufferView: 2 } },
      },
      { bufferView: 3, componentType: 5123, type: 'SCALAR', count: 3 },
      { bufferView: 1, componentType: 5121, type: 'SCALAR', count: 1 },
    ],
  }
  const { accessor } = glbReader(make(doc, data))
  assert.deepEqual([...accessor(0, 3)], [1, 2, 3, 4, 5, 6])
  assert.deepEqual([...accessor(1, 3)], [0, 0, 0, -2, 3, 5])
  assert.deepEqual([...accessor(2, 1)], [0, 1, 2])
  assert.deepEqual([...accessor(3, 1)], [1])
  new Uint8Array(data)[32] = 2
  assert.throws(() => glbReader(make(doc, data)).accessor(1, 3))
})
test('rejects external resources, malformed buffers, excessive allocations, cycles and unsupported geometry', async () => {
  const ok = await boxData()
  for (const edit of [
    (d) => {
      d.buffers[0].uri = 'https://example.invalid/model.bin'
    },
    (d) => {
      d.images = [{ uri: 'other.png' }]
    },
    (d) => {
      d.extensionsRequired = ['KHR_draco_mesh_compression']
    },
    (d) => {
      d.meshes[0].primitives[0].extensions = { KHR_draco_mesh_compression: {} }
    },
    (d) => {
      d.nodes[0].children = [0]
    },
    (d) => {
      d.scenes[0].nodes = [0, 0]
    },
    (d) => {
      d.nodes[0].skin = 0
    },
    (d) => {
      d.nodes[0].scale = [0, 1, 1]
    },
    (d) => {
      d.nodes[0].rotation = [3, 0, 0, 1]
    },
    (d) => {
      d.accessors[0].count = 1000000000
    },
    (d) => {
      d.accessors[1].count = 200
    },
    (d) => {
      d.accessors[1].byteOffset = 1
    },
    (d) => {
      d.bufferViews[0].byteLength = 2
    },
    (d) => {
      d.bufferViews[0].byteStride = 3
    },
    (d) => {
      d.meshes[0].primitives[0].mode = 1
    },
    (d) => {
      d.meshes[0].primitives[0].attributes.POSITION = 1
    },
    (d, b) => {
      new DataView(b).setFloat32(0, NaN, true)
    },
    (d, b) => {
      new DataView(b).setUint32(d.bufferViews[1].byteOffset, 99999, true)
    },
  ])
    assert.throws(() => parsed(modify(ok, edit)), undefined, edit.toString())
  for (const cut of [0, 4, 23, 32, ok.byteLength - 1]) assert.throws(() => parsed(ok.slice(0, cut)))
  assert.throws(() => parsed(new ArrayBuffer(16 * 1024 * 1024 + 1)), /16 MB/)
  assert.equal(exportLimit('glb', 100, 150000), undefined)
  assert.match(exportLimit('glb', 100, 150001).limits, /triangles/)
})
