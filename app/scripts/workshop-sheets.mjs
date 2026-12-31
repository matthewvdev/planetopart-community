import { workshops, demonstrations } from '../src/workshops.ts'

export const workshopCSS = `
.workshop-link{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:20px 0 24px;background:#e5efff;color:#25436f;padding:16px 18px;border-radius:13px}
.workshop-link a{font-weight:650}
.brief{background:white;border:1px solid var(--line);border-radius:18px;margin-top:24px;padding:26px 32px;scroll-margin:14px}
.brief h2{padding:0 0 15px}
.brief figure{margin:0 0 16px;align-items:center}
.brief .activity{border-top:1px solid var(--line);padding:16px 0;break-inside:avoid}
.activity h3{display:flex;gap:12px;align-items:center;margin:0 0 8px}
.activity h3 span{color:var(--blue);font:600 15px ui-monospace,monospace}
.activity p{margin-top:4px}
.activity small{display:block;color:var(--quiet);font-size:15px;margin-top:6px}
.brief .takeaway{margin:9px 0 0;border:none;border-radius:9px;padding:13px 15px}
.brief .response{display:none}
.brief .demo-entry{display:grid;grid-template-columns:26% minmax(0,1fr);gap:18px;align-items:center}
.demo-entry img{width:100%;max-height:145px;object-fit:contain}
.brief .show{color:#11654e}
.brief .start{display:inline-flex;margin:0 0 10px;min-height:42px;align-items:center}
.brief-index{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:15px}
.brief-index a{flex:auto;justify-content:center}
@media(max-width:550px){.brief{padding:16px}.brief .demo-entry{grid-template-columns:1fr;gap:10px}.demo-entry img{height:115px}.workshop-link{display:block}.workshop-link a{display:block;margin-top:7px}.activity h3{font-size:17px}}
@media print{
 .brief{margin:0;padding:0;border:none;break-before:page}
 body.workshops .brief:first-of-type{break-before:auto}
 .brief::before{display:block;content:attr(data-sheet);border-bottom:1px solid #afc4e0;color:#1653bf;font-weight:640;padding:3pt 0 7pt;margin:0 0 10pt;font-size:10pt}
 .brief h2{font-size:19pt;padding:1pt 0 10pt}
 .brief figure{margin:0 0 5pt;gap:13pt;padding:6pt 9pt;border-radius:5pt}
 .brief figure:not(.watch-ref) img{width:132pt;height:93pt}
 .brief figcaption{font-size:11pt;line-height:1.38;padding:0}
 .brief .activity{padding:10pt 0}
 .activity h3{font-size:12.5pt;margin:0 0 3pt;gap:7pt}
 .activity h3 span{font-size:10pt}
 .activity p,.activity small{font-size:10.5pt;line-height:1.32;margin-top:3pt}
 .brief .response{display:block;color:#455e78;margin:7pt 0 0;font-size:10pt}
 .brief .response i{height:20pt;border-bottom:1px solid #b5c6df;display:block}
 .brief .start,.brief .cover-link,.brief-index,.workshops .list-hero {display:none}
 .brief .takeaway{margin-top:8pt;font-size:10.5pt;line-height:1.38;padding:10pt 11pt}
 .brief .demo-entry{gap:15pt;grid-template-columns:23% 1fr;padding:16pt 0}
 .demo-entry img{height:93pt}
 .workshop-link{display:block;background:none;margin:0;padding:5pt 0 10pt;font-size:10pt}
 .workshop-link a{margin-left:4pt}
}
`

export function workshopPages({ art, esc }) {
  const page = (
    i,
    id,
    title,
    content,
  ) => `<article class="brief" id="${id}" data-sheet="PlaneToPart   /   Workshops   ·   ${i + 1} of 7">
   <h2>${esc(title)}</h2>${content}
 </article>`
  const write = (label, n = 2) => '<div class="response">' + esc(label) + '<i></i>'.repeat(n) + '</div>'
  const step = (n, title, content) =>
    `<div class="activity"><h3><span>0${n}</span>${esc(title)}</h3>${content}</div>`
  const paragraph = (t) => '<p>' + esc(t) + '</p>'
  const demo = page(
    0,
    'demos',
    'Three edits to try first',
    paragraph(
      'Open Learn, choose Workshops and pick a demo. Each starts from a fresh copy. Predict the result before you use the tool.',
    ) +
      demonstrations
        .map(
          (d, i) => `<div class="activity demo-entry">
    <img alt="" src="${art('examples/cards/' + ['08-Controller', '11-Watch', '10-V8'][i] + '.jpg', 'image/jpeg')}">
    <div><h3><span>0${i + 1}</span><a href="/?demo=${d.id}">${esc(d.title)}</a></h3>
    <p><b>${esc(d.tool)}</b> · ${esc(d.goal)}</p>
    <p class="show">${esc(d.result)}</p></div>
    </div>`,
        )
        .join('') +
      '<p class="takeaway"><b>Compare the edits.</b> Two demos change geometry. One changes how you look at it. Choose a tool to inspect a hidden hole without cutting a finished model.</p>' +
      write('My choice and why'),
  )
  const exercises = workshops
    .map((b, i) =>
      page(
        i + 1,
        b.id,
        b.title,
        `
   <figure><img alt="${esc(b.title)}" src="${art('src/studio/starters/' + b.id + '.png', 'image/png')}">
   <figcaption><b>Workshop ${i + 1} · ${esc(b.tool)}</b><span>${esc(b.goal)}</span></figcaption></figure>
   <a class="start" href="/?workshop=${b.id}">Open workshop →</a>
   ${step(1, 'Predict the result', paragraph(b.predict) + write('My prediction and reasoning'))}
   ${step(2, 'Make the change', paragraph('In Learn → Workshops, choose “' + b.title + '”. Start the workshop and open ' + b.tool + '. ' + b.edit))}
   ${step(3, 'Check the model', '<p class="show">' + esc(b.result) + '</p>' + paragraph(b.explain))}
   ${step(4, 'Explain your decision', paragraph(b.verify) + write('Evidence from the model'))}
   <p class="takeaway"><b>Try another revision.</b> ${esc(b.challenge)}</p>
   ${write('One question I would ask a reviewer', 1)}`,
      ),
    )
    .join('')
  const team = page(
    6,
    'handoff',
    'Hand off an editable design',
    `
   <p>Use this sheet with a classmate or teammate. Work alone by reopening your own project later and repeating the check.</p>
   ${step(1, 'Set a requirement', paragraph('Pick a part and name one dimension that should change and one that should stay fixed. Write both in millimeters. Save a .planetopart copy before you edit.') + write('Requirement and fixed dimension', 1))}
   ${step(
     2,
     'Choose your starting point',
     paragraph(
       'Use a workshop or open Start with AI. If your team allows it, connect an agent and ask for separate bodies and named dimensions. Inspect the preview before accepting it. The workshops also work without an agent.',
     ) +
       '<small>Anyone with a draft link can read the design. Use an approved tool and share only permitted data. To continue offline, look for Offline ready before disconnecting.</small>',
   )}
   ${step(3, 'Check the revision', paragraph('Change one value. Inspect the affected bodies and open Design review. Compare the opened draft, the last edit or your earlier file. Check interference where parts meet. Record what remains uncertain.') + write('Observed result, units and one remaining risk'))}
   ${step(4, 'Prepare the handoff', paragraph('Save a review ZIP. It includes a printable report and parts CSV. Formulas and the full project are optional. The project includes hidden items. Check the contents before sharing. For a class activity, Learn also offers a separate Progress CSV.'))}
   ${step(5, 'Review it together', paragraph('Ask the reviewer to identify the edited feature, reproduce the change on a copy, check the fixed dimension and explain whether the fit is acceptable. Record a question if anything is unclear.') + write('Reviewer feedback or next change', 1))}
   <p class="takeaway"><b>Suggested assessment</b> · One point each for a clear requirement, a reproducible edit, evidence with units and a handoff the reviewer can use. Measurements are approximate. Validate real materials, tolerances and loads separately.</p>`,
  )
  return demo + exercises + team
}
