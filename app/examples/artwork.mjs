// Generate and validate the SVG practice projects. Run from app/ with Node 24+.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { importSTEP, measureVolume } from 'replicad'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { exportSTEP } from '../src/step.ts'
import { readDrawing, sample, expand } from '../src/model.ts'
import { projectBlob } from '../src/projectIO.ts'
import { openFile } from '../src/files.ts'
import { importArtwork } from '../src/artwork.ts'
import { faceOf } from '../src/faces.ts'
import { faceSelection } from '../src/selection.ts'
import { stampFace, stampArtwork } from '../src/faceArtwork.ts'
const dir = 'examples/artwork/'
await initKernel()
const input = (name) => readFile(dir + name + '.svg', 'utf8')
const volume = async (d) => {
  const file = await exportSTEP(d.features, d.combines)
  const shape = await importSTEP(file)
  try {
    return measureVolume(shape)
  } finally {
    shape.delete()
  }
}
const keep = async (doc, name, want) => {
  const d = readDrawing({ ...doc, name, selected: '' })
  const backup = projectBlob(d)
  const fresh = await openFile(new File([backup], name + '.planetopart'))
  const got = await volume(fresh)
  assert.ok(Math.abs(got - want) < 0.03, got + ' vs ' + want)
  assert.equal(fresh.paths.length, d.paths.length)
  await writeFile(dir + name + '.planetopart', new Uint8Array(await backup.arrayBuffer()))
  console.log(name + ': ' + got.toFixed(4) + ' mm³, project reopened and STEP volume checked')
}
const flange = importArtwork(await input('Drive flange'), 'Drive flange.svg', {
  lift: 3,
  colors: ['#316acd', '#e97332'],
})
assert.equal(flange.features.length, 8)
assert.equal(flange.features.filter((f) => f.op === 'cut' && f.through).length, 6)
assert.equal(buildSolids(flange.features).length, 2)
await keep(flange, 'Flange and washer', 3 * (3240 + 53 * Math.PI))

const d = sample()
const face = faceOf(d.features, { of: 'boss', key: 'top' })
const mesh = buildSolids(expand(d.features))[0]
const idx = mesh.owners.findIndex(
  (o, i) =>
    o === 'boss' &&
    mesh.normals[i * 9 + 2] > 0.99999 &&
    Math.abs(mesh.positions[i * 9 + 2] - face.level) < 1e-5,
)
assert.ok(idx >= 0)
const surface = stampFace(face, faceSelection(mesh, idx, [0, 0, 1], [0, 20, face.level]))
const mark = importArtwork(await input('Direction marker'), 'Direction marker.svg', {
  lift: 0.8,
  intoPage: true,
})
const result = stampArtwork(d, mark, surface, { x: 0, y: 20, angle: 0 }, 'engrave')
const expected = (await volume(d)) - (5.1 * 2 + 3.9 * 2.5) * 0.8
await keep({ ...d, ...result }, 'Indexed bearing', expected)
