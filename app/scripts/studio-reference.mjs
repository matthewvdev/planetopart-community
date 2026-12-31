// Generate the answer sheet from the same parts the learner opens.
// Keep reference measurements out of the student handout and project download.
import assert from 'node:assert/strict'
import { initKernel } from '../src/kernel.ts'
import { openFile } from '../src/files.ts'
import { studyCSV, studyValues } from '../src/review/study.ts'
import { measureOptions } from '../src/review/pairStudy.ts'
import { fitLabels } from '../src/fitReport.ts'
import { recoverPlate } from '../src/plateRecovery.ts'
import { holeLayout, spaceHoles } from '../src/holeSpacing.ts'
import { dimension } from '../src/dimension.ts'

export async function studioReference(files, put) {
  await initKernel()
  const open = (path) => openFile(new File([files[path]], path.split('/').at(-1)))
  const doc = await open('Models/dial.planetopart')
  const study = async (key, options, expected) => {
    const values = studyValues(doc, key, options.join('\n'))
    const check = await measureOptions(doc, values, { a: 'base', b: 'stem', gap: 0.25 })
    assert.deepEqual(
      check.rows.map((r) => r.fit?.kind),
      expected,
    )
    put('Studio results/' + key + '.csv', studyCSV(values, check))
    return check.rows.slice(1).map(({ fit }, i) => {
      const show = Number((fit.volume ?? fit.gap).toFixed(3)) + (fit.volume ? ' mm³' : ' mm')
      const input = values.rows[i + 1].result.value
      return { input, show, kind: fit.kind }
    })
  }
  const bore = await study(
    'Bore',
    [29.8, 30, 30.2, 30.5, 31],
    ['clear', 'overlap', 'contact', 'gap', 'clear', 'clear'],
  )
  const shaft = await study('Shaft', [24, 36, 42], ['clear', 'clear', 'clear', 'clear'])
  assert.ok(shaft.every((r) => r.show === '0.25 mm'))
  const { copy } = recoverPlate(await open('Scenes/mounting-plate.glb'))
  const original = holeLayout(copy)
  const next = {
    ...copy,
    ...spaceHoles(copy, original, {
      first: 0,
      second: 1,
      diameter: dimension('1/4 in'),
      anchor: 'middle',
      span: 55,
    }),
  }
  const holes = holeLayout(next).holes
  const centers = holes.map((h) => Number(h.at[0].toFixed(3))).sort((a, b) => a - b)
  assert.deepEqual(centers, [-27.5, 27.5])
  assert.ok(holes.every((h) => Math.abs(h.diameter - 6.35) < 1e-7))
  const speaker = await open('Scenes/pebble-layers.glb')
  assert.equal(speaker.features[0]?.mesh?.layers?.items.length, 2)
  const result = bore
    .map(
      (row) =>
        `<tr><th scope="row">${row.input} mm</th><td data-fit="${row.kind}">${fitLabels[row.kind]}</td><td>${row.show}</td></tr>`,
    )
    .join('')
  return `<article class="studio-ref">
  <p class="kicker">PlaneToPart · Studio labs · Reference sheet</p>
  <h1>Check your work</h1>
  <p>Compare these results after you try each lab. A good review includes an editable file, a measurement and a reason for the next change.</p>
  <nav class="calls"><a href="Workshop%20files/Scenes/Exercises.html">Open the exercises</a><a href="PlaneToPart.html?starter=dial">Try the dial</a></nav>
  <section><h2>01 &nbsp; Move two mounting holes</h2>
  <p>The spacing grows by 5 mm. With a fixed midpoint each center moves <b>2.5 mm outward</b>. Check X at <b>−${Math.abs(centers[0])} mm</b> and <b>+${centers[1]} mm</b>. Each ¼-inch bore is <b>${holes[0].diameter} mm</b> in diameter.</p>
  <p><b>Look for</b> a new project with a sketch and two hole features. Moving one hole by 5 mm gives the right spacing but shifts the midpoint. Keep the project to edit the spacing again. Reopen the STEP to verify the exchanged shape.</p></section>
  <section><h2>02 &nbsp; Soften a speaker grip</h2>
  <p>The assembly has a shell, a grille and a knob. The layered file has just the shell before the pocket cuts. <b>Carve</b> and <b>Smooth</b> can change independently. A lower Carve strength softens the grooves.</p>
  <p><b>Look for</b> an explanation of the preferred strength, evidence that the layers reopened and a fit check on the assembly. Several strengths can make sense. A rendering cannot establish comfort in the hand.</p></section>
  <section><h2>03 &nbsp; Will the shaft fit?</h2>
  <p>For these concentric parts, subtract 30 mm from the opening and divide by two. The smallest tested bore that leaves at least 0.25 mm on each side is <b>30.5 mm</b>. When parts overlap, the result shows their shared volume.</p>
  <table><caption>Mounting plate and dial shaft · Minimum gap 0.25 mm</caption><thead><tr><th scope="col">Bore</th><th scope="col">Fit</th><th scope="col">Gap or overlap</th></tr></thead><tbody>${result}</tbody></table>
  <p><b>Look for</b> a 0.25 mm gap on all three shaft sizes, with matching bores of 24.5, 36.5 and 42.5 mm. A fixed bore loses its link to the shaft and gap. Preserve the formula when future changes should resize both openings.</p>
  <nav class="calls"><a download href="Studio%20results/Bore.csv">Bore results CSV</a><a download href="Studio%20results/Shaft.csv">Shaft results CSV</a></nav>
  </section>
  <aside>These are measurements of the model. A real fit also depends on fabrication, tolerances, materials and loads. Check the other parts separately.</aside>
 </article>`
}
