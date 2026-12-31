// Build classroom sheets from the same steps, goals and explanations as the CAD editor.
// The optional directory replaces dist, e.g. node scripts/build-guides.mjs /tmp/preview
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { workshopCSS, workshopPages } from './workshop-sheets.mjs'
import { workshops } from '../src/workshops.ts'
import { watchChapters, watchDiagram } from './watch-guide.mjs'
import { courses } from '../src/courseCatalog.ts'
import { chapters, practiceGroups } from '../src/curriculum.ts'
import { lesson } from '../src/lessons.ts'
import { checks, challenges } from '../src/lessonNotes.ts'
import { labKeys } from '../src/tutorialPart.ts'

const app = fileURLToPath(new URL('../', import.meta.url))
const out = process.argv[2] ? resolve(process.argv[2]) : join(app, 'dist')
const art = (path, mime) => 'data:' + mime + ';base64,' + readFileSync(join(app, path)).toString('base64')
const logo = art('src/brand.svg', 'image/svg+xml')
const escape = (s) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
const number = (n) => String(n).padStart(2, '0')
const css = `
*{box-sizing:border-box}
:root{--ink:#122644;--blue:#1655d6;--line:#dce4ef;--quiet:#495f7c;--green:#076957}
body{margin:0;color:var(--ink);background:#f6f8fc;font:16px/1.5 Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
a{color:var(--blue);text-decoration:none}
a:hover{text-decoration:underline}
a:focus-visible,button:focus-visible{outline:3px solid #3984ff;outline-offset:4px}
main,header>div,footer{width:min(980px,100% - 64px);margin-inline:auto}
header{background:white;border-bottom:1px solid var(--line)}
header>div,.brand,.actions,.label,footer{display:flex;align-items:center;gap:16px}
header>div{min-height:74px}
header a,.actions a,footer a{font-weight:620;font-size:15px;padding-block:10px}
.brand{gap:10px;margin-right:auto;color:var(--ink);font-size:24px;letter-spacing:-.055em;font-weight:750}
.brand b{color:var(--blue);font-weight:inherit}
.brand:hover{text-decoration:none}
button,.start{border:0;padding:11px 16px;border-radius:10px;font:inherit;font-size:15px;font-weight:630;cursor:pointer}
button{background:#ebf1ff;color:var(--blue)}
button:hover{background:#dae7ff}
.start{color:white;background:var(--blue)}
.start:hover{background:#1042ae;text-decoration:none}
h1,h2,h3,p{margin:0}
h1,h2,h3{line-height:1.15;text-wrap:balance;letter-spacing:-.035em}
.intro,.chapter{background:white;border-radius:18px;border:1px solid var(--line);overflow:hidden}
.intro{display:grid;grid-template-columns:1.4fr 1fr;align-items:center;margin:34px 0 24px}
.intro>div{padding:clamp(24px,4vw,42px)}
.intro img{width:100%;height:100%;object-fit:cover}
.meta{font-size:14px;font-weight:650;color:var(--blue);margin-bottom:10px}
h1{font-size:clamp(36px,4.5vw,52px);letter-spacing:-.05em;line-height:1.03}
.description{margin:15px 0 22px;max-width:40ch;color:var(--quiet);font-size:17px}
.actions{flex-wrap:wrap;gap:4px 20px}
.basics{margin:0 auto 22px;color:var(--quiet);font-size:15px}
.basics b{color:var(--ink)}
nav{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
nav a{display:flex;align-items:center;gap:10px;padding:12px 14px;background:#e8efff;border-radius:10px;font-size:15px;font-weight:620}
nav span,.index{font:600 14px ui-monospace,monospace}
.chapter{margin-top:26px}
h2{padding:22px 28px;font-size:24px}
section{display:grid;grid-template-columns:auto 1fr;gap:20px;scroll-margin:16px;padding:22px 28px;border-top:1px solid var(--line)}
figure{margin:0 24px 18px;border-radius:12px;background:#f2f7ff;display:flex;align-items:center;gap:24px;overflow:hidden}
figure img{width:160px;height:160px}
figcaption{display:grid;gap:4px;color:var(--quiet);padding-right:12px;font-size:15px}
figcaption b{color:var(--ink)}
@media(max-width:520px){figure{margin:0 12px 12px;gap:9px}figure img{width:32%;height:auto}figcaption{padding-block:8px;font-size:13px}}
section:target{background:#eff5ff;box-shadow:inset 4px 0 var(--blue)}
.index{display:grid;place-items:center;align-self:start;width:38px;height:38px;border:1px solid #c8d9f5;border-radius:50%}
.label{justify-content:space-between;flex-wrap:wrap;gap:6px}
h3{font-size:20px}
.label span{color:var(--quiet);font-size:14px}
.label b{color:var(--blue)}
section p{margin-top:7px}
.hint,.check{font-size:15px}
.hint{color:var(--quiet)}
.check{color:var(--green)}
.hint b,.check b{margin-right:5px}
footer{flex-wrap:wrap;justify-content:space-between;gap:4px;padding:22px 0 36px;color:var(--quiet);font-size:14px}
@media(max-width:800px){
  main,header>div,footer{width:calc(100% - 32px)}
  .intro{grid-template-columns:1.3fr 1fr}
  .intro img{height:auto;object-fit:contain}
  nav{grid-template-columns:auto;gap:5px}
  nav a{padding-block:11px}
}
@media(max-width:640px){
  .intro{display:flex;flex-direction:column-reverse;margin:18px 0}
  .intro img{height:clamp(150px,50vw,230px);background:#f6f8fc}
  .intro>div{width:100%;padding:20px}
  .brand{font-size:20px;gap:6px}
  .brand img{width:30px;height:30px}
  header>div{min-height:62px;gap:6px}
  header a,button{font-size:14px}
  button{padding:10px}
  h1{font-size:34px}
  h2{font-size:21px;padding:18px}
  .description{font-size:16px;margin:12px 0 16px}
  section{gap:11px;padding:19px 16px}
  .index{width:30px;height:30px;font-size:13px}
  .label{align-items:start;flex-direction:column}
  h3{font-size:18px}
  .chapter{margin-top:18px}
}
@media(max-width:420px){
  header>div{flex-wrap:wrap;gap:0}
  header .catalog{order:3;width:100%;padding:2px 0 10px}
}
@media print{
  @page{margin:13mm}
  body{background:white;color:#122644;font-size:10pt;line-height:1.26}
  main,header>div,footer{width:auto}
  nav,.actions,header .catalog,button,footer a,.description{display:none}
  header>div{min-height:0}
  .brand{font-size:14pt;gap:6pt;padding:0 0 5pt}
  .brand img{width:19pt;height:19pt}
  .intro,.chapter{border:0;border-radius:0;overflow:visible}
  .intro{display:grid;grid-template-columns:1fr auto;margin:4pt 0}
  .intro>div{padding:0}
  .intro img{height:53pt;width:75pt;object-fit:contain}
  .meta{margin:0 0 3pt;font-size:9pt}
  h1{font-size:20pt}
  .basics{font-size:9.5pt;margin-bottom:3pt}
  .chapter{margin:0}
  .chapter+.chapter{break-before:page}
  .chapter+.chapter::before{content:attr(data-sheet);display:block;font-weight:650;font-size:10pt;color:var(--blue);border-bottom:1px solid var(--line);padding-bottom:6pt;margin-bottom:4pt}
  h2{font-size:14pt;padding:6pt 0;break-after:avoid}
  section{gap:9pt;break-inside:avoid;padding:6pt 0}
  section:target{box-shadow:none;background:white}
  .index{width:17pt;height:17pt;border-radius:2pt;font-size:9pt}
  .label{flex-direction:row;align-items:center}
  h3{font-size:11pt}
  section p{margin-top:2pt}
  footer,.hint,.check,.label span{font-size:9.5pt}
  .watch figure{margin:0 0 5pt;gap:15pt;break-inside:avoid}
  .watch figure img{width:79pt;height:79pt}
  .watch figcaption{font-size:10pt;gap:3pt}
  .watch section{padding:5pt 0}
  .watch section p{margin-top:2pt;font-size:9.5pt;line-height:1.22}
  .watch h3{font-size:11pt}
  footer{padding:7pt 0 0;border-top:1px solid var(--line)}
}`

const chapterArt = (first) => art('src/studio/chapters/' + first + '.png', 'image/png')
const guides = [
  ...courses.map((c) => ({ ...c, groups: chapters(c) })),
  {
    id: 'practice',
    title: 'Skill practice',
    description: 'Try a new technique on a working part. Each exercise opens its own copy.',
    steps: labKeys,
    groups: practiceGroups.map((g) => ({
      ...g,
      first: g.tasks[0],
      start: labKeys.indexOf(g.tasks[0]),
      end: labKeys.indexOf(g.tasks.at(-1)) + 1,
    })),
  },
]
const covers = { controller: '08-Controller', v8: '10-V8' }
function cover(g) {
  if (g.id === 'watch') return watchDiagram(5, true)
  if (covers[g.id]) return art('examples/cards/' + covers[g.id] + '.jpg', 'image/jpeg')
  if (g.id === 'practice') return art('src/studio/practice.webp', 'image/webp')
  return chapterArt(g.steps[0])
}
const extra = `
nav a {min-width:0;overflow-wrap:anywhere}
.label a,.practice-link {font-size:14px;display:inline-block;font-weight:600}
.label a:hover,.practice-link:hover {text-decoration:underline}
details {background:#f3f7fb;padding:11px 14px;margin:11px 0 4px;font-size:15px;border-radius:8px;color:var(--quiet)}
summary {cursor:pointer;color:#1552ba;font-weight:600}
.actions a,.label a,summary {min-height:34px;align-content:center}
figure:not(.watch-ref) img {width:200px;height:130px;object-fit:contain}
.takeaway {border-top:1px solid #dde8fb;background:#f1f6ff;color:#153760;font-size:15px;padding:18px 28px}
.takeaway b {color:#154fca}
.list-hero {padding:40px 0 16px}
.list-hero p {margin:10px 0;color:#455e7c}
.catalog-grid {display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:12px 0}
.catalog-grid article {background:#fff;border:1px solid #d9e3f1;padding:18px;display:flex;gap:12px;border-radius:14px;align-items:center}
.catalog-grid h2{padding:0;font-size:19px}
.catalog-grid img{width:32%;max-height:120px;object-fit:contain}
.catalog-grid p{font-size:14px;line-height:1.4;margin:5px 0 9px;color:var(--quiet)}
.catalog-grid a{display:block}
.catalog-grid small{font-weight:610;color:var(--green)}
.cover-link.kit{margin-right:18px;margin-top:10px}.list-hero .cover-link:first-of-type{margin-right:18px}
.cover-link{display:inline-flex;align-items:center;gap:8px;font-size:14px;font-weight:630}
.print-stack,.print-note {display:none}
@media(max-width:730px){.catalog-grid{grid-template-columns:1fr}.catalog-grid article{padding:12px}figure:not(.watch-ref) img{width:32%;height:auto}}
@media print{
 @page{margin:12mm 14mm}
 *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
 body{font:10.5pt/1.34 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
 header,.intro,.basics,nav,footer,details,.practice-link,.actions,.cover-link{display:none}
 .print-stack,.print-note{display:block}
 .print-stack .chapter:first-child{break-before:page}
 .list-hero{padding:2pt 0 7pt;border-bottom:1px solid #dce4ef}
 .list-hero h1 {font-size:25pt}
 .catalog-grid{gap:10pt 16pt;grid-template-columns:1fr 1fr}
 .catalog-grid article{border:none;border-radius:0;border-bottom:1px solid #dee4f0;padding:5pt 0 11pt;gap:7pt}
 .catalog-grid img{width:31%;max-height:64pt}
 .catalog-grid h2{font-size:13pt}
 .catalog-grid p{font-size:9.5pt;line-height:1.32}
 .catalog-grid small{font-size:9pt}
 .chapter::before,.chapter+.chapter::before{content:attr(data-sheet);display:block;font-weight:640;font-size:10pt;color:#1653bf;border-bottom:1px solid #afc4e0;padding:3pt 0 7pt;margin:0}
 h2{padding:11pt 0 7pt;font-size:17pt}
 .chapter figure,.watch .chapter figure{background:#f5f8fc;margin:0 0 6pt;gap:14pt;padding:3pt 9pt;border-radius:6pt}
 .chapter figure:not(.watch-ref) img,.watch .chapter figure img,.chapter figure img{width:129pt;height:86pt;object-fit:contain}
 .chapter figcaption,.watch .chapter figcaption{font-size:10.5pt;gap:2pt;padding:0}
 .chapter section,.watch .chapter section{padding:9pt 0;gap:10pt}
 .chapter section p,.watch .chapter section p{font-size:10.5pt;line-height:1.3;margin-top:3pt}
 .chapter .label h3,.watch .chapter h3{font-size:12pt}
 .chapter .label span{font-size:9pt}
 .index{border:0;border-radius:4pt;color:#164eb1;background:#e8f1ff;width:21pt;height:21pt;font-size:10pt}
 .takeaway{padding:8pt 12pt;font-size:10pt;break-inside:avoid;border-radius:5pt}
 .chapter.dense h2 {font-size:15pt;padding:6pt 0}
 .chapter.dense figure img,.chapter.dense figure:not(.watch-ref) img {width:98pt;height:60pt}
 .chapter.dense section {padding:5pt 0;gap:8pt}
 .chapter.dense section p {font-size:9.5pt;line-height:1.23;margin-top:2pt}
 .chapter.dense .label h3 {font-size:11pt}
 .chapter.dense .takeaway {font-size:9pt;padding:6pt 9pt}
 .print-note{font-size:10.5pt;color:#385570}
}
`
const exerciseLink = (task) => '/?tutorial=' + task
function step(task, i, practice) {
  const s = lesson(task)
  const [tool, question, answer] = checks[task]
  return `<section id="${task}" aria-labelledby="${task}-title">
    <a class="index" aria-label="Link to step ${i}" href="#${task}">${number(i)}</a>
    <div>
      <div class="label"><h3 id="${task}-title">${escape(s.title)}</h3><span>Use <b>${escape(tool)}</b></span></div>
      <p>${escape(s.instruction)}</p>
      <p class="hint"><b>Hint</b> ${escape(s.hint)}${task === 'art' ? ' <a class="practice-link" href="' + art('examples/artwork/Direction marker.svg', 'image/svg+xml') + '" download="Direction marker.svg">Practice SVG</a>' : ''}</p>
      <p class="check"><b>Check</b> ${escape(s.success)}</p>
      <details><summary>${escape(question)}</summary><p>${escape(answer)}</p></details>
      <a class="practice-link" href="${exerciseLink(task)}">${practice ? 'Start exercise' : 'Practice this step in a new copy'} →</a>
    </div>
  </section>`
}
function sheet(g, group, i) {
  const { id, title, groups } = g
  const { start, end, first, tasks } = group
  const lab = id === 'practice'
  const last = i === groups.length - 1
  const watch = id === 'watch'
  const notes = watch
    ? watchChapters[i].slice(2)
    : [group.note, checks[tasks.at(-1)][1], checks[tasks.at(-1)][2]]
  const figure = lab
    ? ''
    : `<figure class="${watch ? 'watch-ref' : 'chapter-ref'}"><img src="${watch ? watchDiagram(i) : chapterArt(first)}" alt="${escape(title)} after step ${end}"><figcaption><b>After step ${end}</b>${notes.map((t) => '<span>' + escape(t) + '</span>').join('')}</figcaption></figure>`
  const follow = lab ? challenges[tasks.at(-1)] : last ? challenges[id] : checks[tasks[0]][1]
  const label = lab || last ? 'Try it on your own' : 'Discuss'
  return `<div class="chapter ${tasks.length >= 5 ? 'dense' : ''}" id="${id}-chapter-${i + 1}" data-sheet="PlaneToPart   /   ${escape(title)}   ·   ${i + 1} of ${groups.length}">
    <h2>${escape(group.title)}</h2>${figure}
    ${tasks.map((t, j) => step(t, start + j + 1, lab)).join('\n')}
    <p class="takeaway"><b>${label}</b> &nbsp;${escape(follow)}</p>
  </div>`
}
function page(title, description, body, id = 'catalog') {
  const dir = join(out, 'guides', id === 'catalog' ? '' : id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} · PlaneToPart</title>
<meta name="description" content="${escape(description)}"><link rel="icon" href="${logo}">
<style>${css}${extra}${workshopCSS}</style></head>
<body class="${id}">
<header><div>
  <a class="brand" href="/?home=1" aria-label="PlaneToPart CAD home"><img src="${logo}" width="37" height="37" alt=""><span>PlaneTo<b>Part</b></span></a>
  <a class="catalog" href="${id === 'catalog' ? '/?tutorial=builds' : '/guides/'}">${id === 'catalog' ? 'Guided builds' : 'All guides'}</a>
  <button hidden type="button">${id === 'catalog' ? 'Print workbook' : 'Print guide'}</button>
</div></header>
<main>${body}</main>
<footer><span>PlaneToPart · ${escape(title)}</span><a href="/?tutorial=builds">All guided builds →</a></footer>
<script>
const button = document.querySelector('button')
button.hidden = false
button.addEventListener('click', () => window.print())
</script></body></html>`,
  )
}
const sheets = []
for (const g of guides) {
  const { id, title, description, steps, groups } = g
  const practice = id === 'practice'
  const content = groups.map((group, i) => sheet(g, group, i)).join('\n')
  sheets.push(content)
  const intro = practice
    ? 'Choose an exercise below. Each starts with its own editable part.'
    : id === 'v8'
      ? 'Each step introduces unfinished stock. Use the regular CAD tools to finish it.'
      : 'Choose the tools and enter the dimensions in the editor. In a guided sketch, tap the numbered targets in order.'
  const meta = practice ? steps.length + ' exercises' : 'Guided build · ' + steps.length + ' steps'
  page(
    title,
    description,
    `
  <div class="intro">
    <div><p class="meta">${meta}</p><h1>${escape(title)}</h1><p class="description">${escape(description)}</p>
    <div class="actions"><a class="start" href="/?tutorial=${id}">${practice ? 'Open practice' : 'Start guided build'} →</a>
      ${['watch', 'v8', 'controller'].includes(id) ? '<a href="/?demo=' + id + '">Try a demo</a><a href="/?example=' + id + '">' + (id === 'watch' ? 'Explore the detailed example' : 'Open finished model') + '</a>' : ''}
    </div></div>
    <img src="${cover(g)}" alt="${escape(title)}">
  </div>
  <p class="basics">${intro} Dimensions are in millimeters. On a phone, open <b>Items and properties</b> for the sidebar. Choose <b>Next</b> or <b>Finish</b> to record each check. <a href="/?tutorial=${practice ? 'practice' : 'builds'}">Resume from Learn</a> on this device.</p>
  <nav aria-label="Jump to a chapter">
    ${groups.map((group, i) => `<a href="#${id}-chapter-${i + 1}"><span>${number(group.start + 1)}–${number(group.end)}</span>${escape(group.title)}</a>`).join('')}
  </nav>
  ${content}`,
    id,
  )
}
const workshopContent = workshopPages({ art, esc: escape })
page(
  'Design workshops',
  'Use a real tool, revise a part and share a review with a classmate or teammate.',
  `
  <div class="list-hero">
    <p class="meta">PlaneToPart · 3 demos · 5 workshops · Peer review</p>
    <h1>Design workshops</h1>
    <p>Begin with a working model. Predict, edit and compare. Every activity works without an agent or an account.</p>
    <a class="cover-link" href="/?tutorial=workshops">Open Workshops in the editor →</a>
    <a class="cover-link kit" href="/guides/PlaneToPart-workshops.zip" download>Download project files (ZIP) ↓</a>
  </div>
  <nav class="brief-index" aria-label="Choose an activity">
    <a href="#demos">Demos</a>
    ${workshops.map((w) => '<a href="#' + w.id + '">' + escape(w.title) + '</a>').join('')}
    <a href="#handoff">Peer review</a>
  </nav>
  ${workshopContent}`,
  'workshops',
)
page(
  'CAD workbook',
  'Hands-on CAD projects and skill practice.',
  `
 <div class="list-hero">
  <p class="meta">PlaneToPart · 7 guided builds · 15 exercises</p>
  <h1>CAD workbook</h1><p>Start with a key tag or jump to a technique. Every project uses the same tools you can use on your own designs.</p>
  <a class="cover-link" href="/?tutorial=builds">Open the lesson catalog →</a>
 </div>
 <div class="catalog-grid">
 ${guides
   .map(
     (g) => `<article><img src="${cover(g)}" alt=""><div>
  <h2><a href="/guides/${g.id}/">${escape(g.title)}</a></h2>
  <p>${escape(g.description)}</p><small>${g.steps.length} ${g.id === 'practice' ? 'exercises' : 'steps'}</small>
 </div></article>`,
   )
   .join('')}
 </div>
 <div class="workshop-link"><span>Try three demos, five design changes and a peer review.</span><a href="/guides/workshops/">Workshop sheets →</a></div>
 <p class="print-note"><b>In the editor</b> Open Learn and choose the project. Use the numbered targets and type dimensions in millimeters. Choose Next or Finish after each check. For a fresh copy of a step, use Tutorial steps. Save your editable project as a .planetopart file.</p>
 <div class="print-stack">${sheets.join('')}${workshopContent}</div>`,
)
