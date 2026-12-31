// Generate the downloadable classroom files using the actual importer,
// modeling kernel, export paths and report builder. No third-party assets.
import { strToU8, unzipSync, zipSync } from 'fflate'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { expand, readDrawing } from '../src/model.ts'
import { exportProject, openFile } from '../src/files.ts'
import { exportSTEP, importSTEP } from '../src/step.ts'
import { exportScene, exportLayeredSculpt } from '../src/exchange/glbExport.ts'
import { export3MF, exportSTL } from '../src/printFile.ts'
import { starters } from '../src/agent/templates.ts'
import { reviewRecipe } from '../src/agent/review.ts'
import { readRecipeFile, recipeText } from '../src/agent/transfer.ts'
import { partsCSV, reviewPage } from '../src/review/packet.ts'
import { demonstrations, workshops } from '../src/workshops.ts'
import { sceneExercises } from './scene-exercises.mjs'
import { recoverPlate } from '../src/plateRecovery.ts'
import { dialModel, sampleReport } from './sample-models.mjs'

const filename = 'PlaneToPart-workshops.zip'
const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer())
const escape = (text) =>
  String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const demoFiles = ['08-Controller', '11-Watch', '10-V8']
const starterFile = (id) => 'Models/' + id + '.planetopart'
function readme() {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Model workshops · PlaneToPart</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:860px;padding:4vw;color:#15284b;font:16px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
header{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #c4d2e7;padding:10px 0}
header b{font-size:22px;letter-spacing:-.04em}header span,a,h3{color:#154fc3}
h1,h2{margin:1em 0 .45em;letter-spacing:-.035em;line-height:1.17}h1{font-size:clamp(30px,5vw,42px)}h3{margin:0}
p{margin:.4em 0}a{text-underline-offset:3px}li{margin-bottom:14px}article,li{break-inside:avoid}
article{border-top:1px solid #cfdbef;padding:14px 0}article p:last-child{font-size:15px}
aside{padding:16px 20px;border-radius:12px;background:#edf4ff;margin:18px 0}
@media print{body{font-size:10pt;padding:0}header b{font-size:16pt}h1{font-size:23pt}h2{break-after:avoid}aside{break-inside:avoid}article p:last-child{font-size:10pt}#submit{break-before:page}}
</style></head><body>
<header><b>PlaneTo<span>Part</span></b>Workshop files</header>
<main><h1>Make one change you can explain</h1>
<p>Unzip the folder. Open PlaneToPart, choose <b>Open file</b> on Home and select a <b>.planetopart</b> project. All five models are ready to edit without AI. Keep your own copy when you finish.</p>
<aside><b>First session · 20 minutes</b><p>Try a demo for five minutes. Spend ten on one design change. Leave five to exchange reviews. Have a partner open the project and change one more dimension without your help.</p></aside>
<h2>1 · Try a tool</h2>
<p>Choose <b>Demo</b> on a Home card for guided feedback, or open the matching project in <b>Demos</b> and try the same edit on your own.</p>
<ol>${demonstrations.map((d, i) => `<li><strong>${escape(demoFiles[i].slice(3))} · ${escape(d.tool)}</strong><br>${escape(d.goal)}</li>`).join('')}</ol>
<h2>2 · Pick a project in Models</h2>
<p>Open <b>Learn → Workshops</b> for live checks. When working from the files, take a screenshot or write down your prediction before each change.</p>
${workshops
  .map(
    (w, i) => `<article><h3>${i + 1}. ${escape(w.title)}</h3>
<p><b>${escape(w.id)}.planetopart · ${escape(w.tool)}</b></p>
<p>${escape(w.goal)} ${escape(w.predict)}</p><p><b>Try it</b>  ${escape(w.edit)}</p>
<p><b>Check</b>  ${escape(w.verify)}</p>
<p><b>Go further</b>  ${escape(w.challenge)}</p></article>`,
  )
  .join('')}
<h2 id="submit">3 · Hand the design to someone else</h2>
<p>Open <b>Design review</b>. Describe your intent, identify the part that should stay unchanged and ask one question. Compare your edited design with the original project file. Check the report, then decide whether to include the editable project or formulas before sharing.</p>
<aside><b>Example · Larger shaft</b><p><a href="Review/review.html">Read the sample review</a> and check <a href="Review/parts.csv">the parts list</a>. In PlaneToPart, open <b>Review/dial-36.planetopart</b>. Both openings should measure 36.5 mm. Can you explain the 0.5 mm difference?</p></aside>
<h2>Which file should I use?</h2>
<ul>
<li><b>Models and Demos</b> keep the bodies, features and supported dimensions editable. Opening a project does not award lesson credit.</li>
<li><b>Drafts</b> contains JSON for a fresh 3D review, plus five prompts to try with an agent. Drafts contain the design. Check your sharing rules first.</li>
<li><b>Scenes</b> includes seven GLBs. Try the <a href="Scenes/Exercises.html">three studio labs</a> to compare clearances, recover an editable mounting plate and adjust a speaker’s shape keys. Each exercise works in PlaneToPart alone.</li>
<li><b>Exchange</b> includes STEP solids for four designs. STEP preserves geometry. Keep the PlaneToPart project for formulas and feature history. The speaker uses a mesh. Use its 3MF for separate objects or its STL for triangles.</li>
</ul>
<p>These are learning and shape studies. Check dimensions and fit independently before making anything.</p></main></body></html>`
}

export async function workshopFiles(out) {
  await initKernel()
  const files = { 'Start here.html': strToU8(readme()) }
  for (const name of demoFiles) {
    const data = await readFile(new URL('../examples/files/' + name + '.planetopart', import.meta.url))
    const doc = readDrawing(JSON.parse(data.toString()))
    assert.ok(doc.features.length)
    files['Demos/' + name + '.planetopart'] = new Uint8Array(data)
  }
  const mounting = readDrawing(
    JSON.parse(
      await readFile(new URL('../examples/artwork/Mounting plate.planetopart', import.meta.url), 'utf8'),
    ),
  )
  const flat = { doc: mounting, meshes: buildSolids(expand(mounting.features), mounting.combines) }
  const sceneFile = exportScene(mounting.features, flat.meshes)
  const rebuilt = recoverPlate(await openFile(new File([sceneFile], 'mounting-plate.glb')))
  assert.equal(rebuilt.holes.length, 2)
  assert.equal(rebuilt.thickness, 4)
  files['Scenes/mounting-plate.glb'] = await bytes(sceneFile)
  const prompts = []
  let before
  const pack = async (path, doc, id) => {
    const project = exportProject({ ...doc, id: 'workshop-' + id })
    const saved = await openFile(new File([project], path))
    assert.equal(saved.features.length, doc.features.length)
    assert.equal(saved.parameters?.links.length, doc.parameters?.links.length)
    files[path] = await bytes(project)
  }
  for (const { id, title, prompt, model } of starters) {
    const reviewed = await reviewRecipe(model)
    const { doc, meshes, notices } = reviewed
    assert.deepEqual(
      notices.filter((n) => id !== 'pebble' || !n.startsWith('Sculpted forms are meshes.')),
      [],
      id + ' ' + notices.join('. '),
    )
    if (id === 'dial') before = reviewed
    await pack(starterFile(id), doc, id)
    const recipe = new Blob([recipeText(model) + '\n'])
    assert.deepEqual(await readRecipeFile(recipe), model)
    files['Drafts/' + id + '.draft.json'] = await bytes(recipe)
    prompts.push(title + '\n' + prompt)
    const scene = exportScene(doc.features, meshes)
    const returned = await openFile(new File([scene], id + '.glb'))
    assert.deepEqual(
      returned.features.map((f) => f.name),
      meshes.map((m) => doc.features.find((f) => f.id === m.id).name),
    )
    assert.ok(returned.features.every((f) => f.mesh && !f.mesh.layers))
    files['Scenes/' + id + '.glb'] = await bytes(scene)
    if (id === 'pebble') {
      const shell = doc.features.find((f) => f.id === 'shell')
      const surface = exportLayeredSculpt(shell)
      const copy = await openFile(new File([surface], 'pebble-layers.glb'))
      assert.deepEqual(
        copy.features[0].mesh.layers.items.map((l) => l.name),
        shell.mesh.layers.items.map((l) => l.name),
      )
      files['Scenes/pebble-layers.glb'] = await bytes(surface)
      files['Scenes/Exercises.html'] = strToU8(sceneExercises(flat, reviewed, before))
      const mf = await bytes(export3MF(doc, meshes))
      const xml = new TextDecoder().decode(unzipSync(mf)['3D/3dmodel.model'])
      assert.equal((xml.match(/<object /g) || []).length, meshes.length)
      const stl = await bytes(exportSTL(meshes))
      assert.equal(
        stl.length,
        84 + 50 * new DataView(stl.buffer, stl.byteOffset, stl.length).getUint32(80, true),
      )
      files['Exchange/' + id + '.3mf'] = mf
      files['Exchange/' + id + '.stl'] = stl
    } else {
      const solid = await exportSTEP(expand(doc.features), doc.combines)
      const imported = await importSTEP(solid)
      assert.equal(imported.bounds.length, meshes.length, id + ' body count after STEP round trip')
      files['Exchange/' + id + '.step'] = await bytes(solid)
    }
    console.log(title, meshes.length, 'bodies. Project, recipe and exchange files checked.')
  }
  files['Drafts/Prompts.txt'] = strToU8(
    'Connect PlaneToPart in your agent first. Ask it to use create_example with the matching starter and return the entire review link. Only share design data you are allowed to share.\n\n' +
      prompts.join('\n\n') +
      '\n',
  )
  const after = await reviewRecipe(dialModel(36))
  const report = sampleReport(before, after)
  assert.equal(report.comparison.bodies.length, 3)
  await pack('Review/dial-36.planetopart', after.doc, 'dial')
  files['Review/review.html'] = strToU8(reviewPage(report))
  files['Review/parts.csv'] = strToU8(partsCSV(report.current))
  const zip = zipSync(files, { level: 6 })
  const verify = unzipSync(zip)
  for (const [path, data] of Object.entries(files)) assert.deepEqual(verify[path], data, path)
  await mkdir(out, { recursive: true })
  await writeFile(join(out, filename), zip)
  console.log(filename, Object.keys(files).length, 'files', zip.length, 'bytes')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await workshopFiles(process.argv[2] || 'dist/guides')
