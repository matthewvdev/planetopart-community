import { printMesh, faceNormal } from './printMesh.ts'
import { zipSync, strToU8 } from 'fflate'
import type { SolidMesh, Drawing } from './model.ts'
type PrintMesh = Pick<SolidMesh, 'id' | 'positions'>
type PrintModel = Pick<Drawing, 'name' | 'features'>

const header = '<?xml version="1.0" encoding="UTF-8"?>'
const types =
  header +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'
const rels =
  header +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'
const escapeXml = (s: string) =>
  s
    .replace(/[^\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
// One indexed mesh per finished body. Weld identical coordinates within
// each object so separate pieces that touch still have distinct topology.
function indexed(m: PrintMesh) {
  const p = m.positions
  const { vertices, triangles } = printMesh(p)
  const verts: string[] = [],
    tris: string[] = []
  for (const i of vertices) verts.push('<vertex x="' + p[i] + '" y="' + p[i + 1] + '" z="' + p[i + 2] + '"/>')
  for (let i = 0; i < triangles.length; i += 3)
    tris.push(
      '<triangle v1="' + triangles[i] + '" v2="' + triangles[i + 1] + '" v3="' + triangles[i + 2] + '"/>',
    )
  return '<mesh><vertices>' + verts.join('') + '</vertices><triangles>' + tris.join('') + '</triangles></mesh>'
}

export function export3MF(doc: PrintModel, meshes: PrintMesh[]) {
  if (!meshes.length) throw Error('Show a solid before exporting 3MF.')
  const count = meshes.reduce((s, m) => s + m.positions.length / 9, 0)
  if (count > 500000) throw Error('Export one body at a time for 3MF files over 500,000 triangles.')
  const features = meshes.map((m) => doc.features.find((f) => f.id === m.id))
  const material = features
    .map((f, i) => {
      const color = f?.color && /^#[a-fA-F0-9]{6}$/.test(f.color) ? f.color.toUpperCase() : '#B3C1D3'
      return '<base name="Finish ' + (i + 1) + '" displaycolor="' + color + '"/>'
    })
    .join('')
  const objects = meshes
    .map(
      (m, i) =>
        '<object id="' +
        (i + 2) +
        '" type="model" name="' +
        escapeXml(features[i]?.name || m.id) +
        '" pid="1" pindex="' +
        i +
        '">' +
        indexed(m) +
        '</object>',
    )
    .join('')
  const items = meshes.map((m, i) => '<item objectid="' + (i + 2) + '"/>').join('')
  const xml =
    header +
    '<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Title">' +
    escapeXml(doc.name) +
    '</metadata><metadata name="Application">PlaneToPart</metadata><resources><basematerials id="1">' +
    material +
    '</basematerials>' +
    objects +
    '</resources><build>' +
    items +
    '</build></model>'
  const data = zipSync(
    { '[Content_Types].xml': strToU8(types), '_rels/.rels': strToU8(rels), '3D/3dmodel.model': strToU8(xml) },
    { level: 5 },
  )
  return new Blob([data.slice().buffer], { type: 'model/3mf' })
}

export function exportSTL(meshes: PrintMesh[]): Blob {
  if (!meshes.length) throw Error('Show a solid before exporting STL.')
  const clean = meshes.map((m) => ({ positions: m.positions, offsets: printMesh(m.positions).offsets }))
  const count = clean.reduce((n, m) => n + m.offsets.length, 0)
  const data = new ArrayBuffer(84 + 50 * count)
  const view = new DataView(data)
  new Uint8Array(data).set(new TextEncoder().encode('CAD model in millimeters'))
  view.setUint32(80, count, true)
  const normal = new Float32Array(3)
  let pos = 84
  for (const { positions: p, offsets } of clean) {
    for (const i of offsets) {
      faceNormal(p, i, normal, 0)
      for (let j = 0; j < 3; ++j) view.setFloat32(pos + 4 * j, normal[j], true)
      for (let j = 0; j < 9; ++j) view.setFloat32(pos + 12 + 4 * j, p[i + j], true)
      pos += 50 // two trailing attribute bytes default to zero
    }
  }
  return new Blob([data], { type: 'model/stl' })
}
