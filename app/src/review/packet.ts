import { strToU8, zip, type AsyncZippable } from 'fflate'
import { quoted } from '../fitReport.ts'
import { comparisonText, dimensions, limitsText, titles, type Snapshot, type Difference } from './snapshot.ts'

export type Report = {
  current: Snapshot
  intent: string
  ask: string
  image: string
  includeVariables: boolean
  comparison?: { name: string; bodies: Difference[]; variables: Difference[] }
}
export function partsCSV(snapshot: Snapshot) {
  const header =
    'Item,Body,Type,Color,Features,Size X (mm),Size Y (mm),Size Z (mm),Bounds center X (mm),Bounds center Y (mm),Bounds center Z (mm),Approximate volume (mm^3),Approximate area (mm^2)'
  const rows = snapshot.parts.map((p, i) =>
    [
      i + 1,
      quoted(p.name),
      quoted(p.type),
      quoted(p.color),
      p.count,
      ...p.size,
      ...p.center,
      p.volume,
      p.area,
    ].join(','),
  )
  return '\ufeff' + [header, ...rows].join('\r\n') + '\r\n'
}
const esc = (s: unknown) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const table = (heading: string[], rows: (string | number)[][]) =>
  '<div class="table"><table><thead><tr>' +
  heading.map((t) => '<th>' + esc(t) + '</th>').join('') +
  '</tr></thead><tbody>' +
  rows.map((row) => '<tr>' + row.map((v) => '<td>' + esc(v) + '</td>').join('') + '</tr>').join('') +
  '</tbody></table></div>'
const changeTable = (name: string, rows: Difference[]) =>
  rows.length
    ? table(
        [name, 'Change', 'Details'],
        rows.map((row) => [row.name, titles[row.kind], row.description]),
      )
    : '<p>No measured changes to ' + name.toLowerCase() + ' entries.</p>'
const text = (name: string, value: string) =>
  value.trim() ? '<h2>' + name + '</h2><p class="note">' + esc(value.trim()) + '</p>' : ''
const style = `
*{box-sizing:border-box}
body{margin:0 auto;max-width:980px;padding:4vw;color:#102444;font:15px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #cfddec;padding-bottom:12px;color:#1c52bb;font-size:14px}
header b{font-size:23px;letter-spacing:-.05em;color:#0c1f42}header b span{color:#195ae3}
main{display:grid;grid-template-columns:1.4fr 1fr;gap:15px;align-items:center;padding-block:18px}
img{max-height:215px;width:100%;object-fit:contain;border-radius:14px;background:#f5f8fd}
h1{font-size:clamp(25px,5vw,36px);line-height:1.2;margin:0 0 12px;letter-spacing:-.04em}
h2{font-size:19px;margin:24px 0 8px;letter-spacing:-.02em;break-after:avoid}
strong{color:#1456bd}p{margin:6px 0;color:#405578}p.note{white-space:pre-line;color:#21385d}
.table{overflow-x:auto;margin:0 0 9px}table{width:100%;border-collapse:collapse;font-size:14px;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:9px 10px;vertical-align:top;border-bottom:1px solid #dde4ee;min-width:6em;}th{color:#1c4e9c;background:#eaf2ff;font-weight:620}
tr{break-inside:avoid}td:first-child{font-weight:620}td:last-child{width:40%}
footer{font-size:13px;color:#425b7d;padding:14px 0;break-inside:avoid}
@media(max-width:590px){main{grid-template-columns:1fr}img{height:170px}main img{grid-row:1}header b{font-size:20px}}
@media print{@page{margin:15mm}body{padding:0;font-size:10pt}.keep{break-inside:avoid}main{grid-template-columns:1.4fr 1fr;padding:12pt 0 0}main img{grid-column:2;grid-row:1;max-height:125pt}h1{font-size:21pt}h2{font-size:14pt;margin:13pt 0 5pt}table{font-size:9.5pt;table-layout:auto}th,td{padding:5pt;min-width:0}td{max-width:155pt}td:last-child{width:auto}footer{font-size:9pt}.table{overflow:visible}}
`
export function reviewPage(r: Report) {
  const { current: s, comparison: c, includeVariables } = r
  if (r.image && !/^data:image\/png;base64,[a-zA-Z0-9+/=]+$/.test(r.image))
    throw Error('Expected a local PNG preview.')
  return `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${esc(s.name)} · Design review</title><style>${style}</style></head><body>
<header><b>PlaneTo<span>Part</span></b> Design review</header>
<main><div><h1>${esc(s.name)}</h1><strong>${s.parts.length} visible ${s.parts.length === 1 ? 'body' : 'bodies'} · ${dimensions(s.size)}</strong>
<p>Total volume ≈ ${s.volume} mm³</p></div>${r.image ? '<img alt="Assembly in this revision" src="' + r.image + '">' : ''}</main>
${text('Design intent', r.intent)}${text('Questions for review', r.ask)}
${c ? '<h2>Changes from ' + esc(c.name) + '</h2>' + changeTable('Body', c.bodies) + (includeVariables && c.variables.length ? changeTable('Variable', c.variables) : '') + '<p>' + comparisonText + '</p>' : ''}
<section class="${s.parts.length <= 9 ? 'keep' : ''}"><h2>Visible parts</h2>
${table(
  ['Body', 'Type', 'Features', 'Volume (mm³)', 'Outside dimensions'],
  s.parts.map((b) => [b.name, b.type, b.count, b.volume, dimensions(b.size)]),
)}</section>
<section class="keep">${
    includeVariables && s.variables.length
      ? '<h2>Named variables</h2>' +
        table(
          ['Name', 'Value', 'Formula'],
          s.variables.map((v) => [v.name, v.value, v.formula]),
        ) +
        '<p>Values use the project’s internal units. Counts and ratios are unitless.</p>'
      : ''
  }</section>
<footer>${limitsText}</footer></body></html>`
}
export async function reviewPack(report: Report, project?: Blob) {
  const files: AsyncZippable = {
    'review.html': strToU8(reviewPage(report)),
    'parts.csv': strToU8(partsCSV(report.current)),
  }
  if (project) files['design.planetopart'] = new Uint8Array(await project.arrayBuffer())
  return new Promise<Blob>((resolve, reject) => {
    zip(files, { level: 4 }, (error, result) => {
      if (error) reject(error)
      else resolve(new Blob([result as Uint8Array<ArrayBuffer>], { type: 'application/zip' }))
    })
  })
}
