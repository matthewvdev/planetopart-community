import { picture } from './sample-models.mjs'

// Pair the import steps with the exact models that ship beside the handout.
export function sceneExercises(plate, speaker, dial) {
  const image = (model, apart) =>
    'data:image/png;base64,' + picture(model, { apart, width: 660, height: 430 }).toString('base64')
  const writing = '<div class="writing" aria-hidden="true"><i></i><i></i><i></i></div>'
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Studio labs · PlaneToPart</title>
<style>
*{box-sizing:border-box}
:root{color-scheme:light;--ink:#102547;--blue:#154ed0;--line:#d4dfef}
body{margin:0 auto;max-width:970px;padding:20px;background:#edf3fb;color:var(--ink);font:16px/1.49 system-ui,sans-serif}
html{overflow-wrap:anywhere}
article{margin:0 auto 28px;padding:5%;background:white;border-radius:18px;box-shadow:0 12px 36px #163f7610}
header,footer{display:flex;justify-content:space-between;align-items:center;gap:18px;padding-bottom:11px;border-bottom:1px solid var(--line)}
header b{font-size:20px;letter-spacing:-.04em}
header span,.eyebrow{color:var(--blue)}
header,footer{font-size:14px}
.intro{display:grid;grid-template-columns:minmax(0,1.22fr) minmax(0,1fr);gap:5%;align-items:center;padding:24px 0 18px}
.eyebrow{font-size:12px;font-weight:680;letter-spacing:.08em;text-transform:uppercase}
h1,h2,h3,p,ol{margin:0}
h1,h2,h3{letter-spacing:-.036em;line-height:1.18}
h1,h2{margin:8px 0;font-size:clamp(30px,4vw,42px)}
h3{margin:21px 0 6px;font-size:20px}
img{width:100%;aspect-ratio:660/430;display:block;border-radius:14px}
li{margin-bottom:7px;padding-left:6px}
li::marker{font-weight:650;color:var(--blue)}
ol{padding-left:23px}
aside{background:#f0f5ff;border-radius:9px;padding:13px 16px;margin:15px 0 0}
.writing{margin-top:6px}
.writing i{display:block;height:27px;border-bottom:1px solid #b6c8df}
footer{margin-top:20px;padding:11px 0 0;border:none;border-top:1px solid var(--line)}
nav{display:flex;flex-wrap:wrap;justify-content:space-between;gap:14px;padding:4px 0 18px}
a{color:var(--blue);font-weight:620}
@media screen and (max-width:620px){
 body{padding:10px;font-size:15px}
 nav{padding:9px 4px 15px}header,footer{align-items:start;gap:8px;flex-direction:column}
 .intro{grid-template-columns:1fr;gap:10px;padding-bottom:0}
 img{max-width:310px;margin:auto}
}
@page{margin:14mm}
@media print{
 body{padding:0;background:white;font:10.6pt/1.38 Arial,sans-serif;print-color-adjust:exact;-webkit-print-color-adjust:exact}
 nav{display:none}article{margin:0;padding:0;box-shadow:none}article+article{break-before:page}
 header,footer{font-size:10pt}header b{font-size:15pt}header{padding-bottom:7pt}
 .intro{padding:10pt 0 7pt;grid-template-columns:1.36fr 1fr;gap:14pt}
 .eyebrow{font-size:9pt}
 h1,h2{font-size:22pt;margin:4pt 0 6pt}h3{font-size:13pt;margin:12pt 0 4pt}
 .writing i{height:17pt}li{margin-bottom:5pt}aside{margin-top:9pt;padding:8pt 10pt}
 footer{padding-top:8pt;margin-top:12pt}
}
</style></head><body>
<nav aria-label="Exercises"><a href="../Start%20here.html">All workshops</a><a href="#plate">01 · Plate</a><a href="#speaker">02 · Speaker</a><a href="#dial">03 · Fit</a></nav>
<main>
<article id="plate">
<header><b>PlaneTo<span>Part</span> / Studio lab</b><span>Name or team ______________________</span></header>
<div class="intro"><div><div class="eyebrow">01 · Mesh to CAD · 20 minutes</div>
<h1>Move two mounting holes</h1>
<p>A teammate sent a triangle mesh. Its two holes are 50 mm apart. Fit a 55 mm mounting pattern with ¼-inch holes while keeping the plate centered.</p></div>
<img src="${image(plate)}" alt="Flat blue mounting plate with two round through holes and rounded ends"></div>
<h3>Predict the movement</h3>
<p>If the midpoint stays fixed, how far and in what direction does each hole move?</p>${writing}
<h3>Recover a working copy</h3>
<ol>
<li>On Home, choose <b>Open file</b> and select <b>Scenes/mounting-plate.glb</b>. Leave the scale unchanged. Verify the plate is about 75 × 30 × 4 mm.</li>
<li>Choose <b>Open editable copy</b>. In Properties, choose <b>Edit GLB plate</b>. On a phone, open <b>Items and properties</b> first. Look for two round holes.</li>
<li>Keep <b>Open Hole spacing next</b> checked. Choose <b>Create editable copy</b>. Select <b>Midpoint</b>, set <b>Center spacing</b> to <b>55</b> and <b>Both diameters</b> to <b>1/4 in</b>. Apply the spacing.</li>
<li>Select each hole in Items. Check its X position and diameter. Save the editable project, then export STEP. Reopen the STEP in a new copy and inspect both holes.</li>
</ol>
<aside><b>Check your assumptions.</b> A mesh approximates curves. Compare the estimated diameters with the requested size. Recovery works for flat, straight-sided plates with round through holes. Check every recovered feature.</aside>
<h3>Record your evidence</h3>
<p>Write the two center positions and the final diameter in millimeters. Which file would you send to someone who wants to change the spacing again? Why?</p>${writing}
<footer><span>□ Midpoint checked</span><span>□ Diameter converted</span><span>□ STEP reopened</span></footer>
</article>
<article id="speaker">
<header><b>PlaneTo<span>Part</span> / Studio lab</b><span>Name or team ______________________</span></header>
<div class="intro"><div><div class="eyebrow">02 · Shape keys · 20 minutes</div>
<h2>Soften a speaker grip</h2>
<p>The first draft has deep finger grooves. Compare a finished assembly with its layered shell, then soften the grip without changing the grille or the knob.</p></div>
<img src="${image(speaker, 'pebble')}" alt="Exploded speaker with a sculpted shell, round grille and gold volume knob"></div>
<h3>Choose the right file</h3>
<p>Which parts need to stay separate? What would someone need to change the sculpt itself?</p>${writing}
<h3>Try both handoffs</h3>
<ol>
<li>In PlaneToPart, open <b>Scenes/pebble.glb</b>. Choose <b>Explode</b> and find the shell, grille and volume knob. This file shows the final cuts. Choose <b>Cancel</b>.</li>
<li>Open <b>Scenes/pebble-layers.glb</b>. Keep both layers, choose <b>Open editable copy</b>, then <b>Edit sculpt → Layers</b>. This is the shell before the CAD pockets were cut.</li>
<li>Select <b>Carve · X mirror</b>. Compare 100%, 35% and hidden. Leave <b>Smooth</b> alone. Orbit to a low angle so you can see the change. Keep the version you prefer.</li>
<li>Choose <b>Save sculpt GLB</b>. Reopen it in PlaneToPart and check the layer strength. If you have Blender, import the same file and try the matching slider under <b>Object Data Properties → Shape Keys</b>.</li>
</ol>
<aside><b>For an assembly revision,</b> open <b>Models/pebble.planetopart</b> and repeat the strength change there. Use <b>Check fit</b> before applying. A sculpt GLB includes hidden layers and leaves out other objects and CAD cuts. Save the project to keep the full design.</aside>
<h3>Explain the trade-off</h3>
<p>Which strength did you choose? What changed in the grip, and what did the separate grille let you preserve?</p>${writing}
<footer><span>□ Three parts identified</span><span>□ Strength compared</span><span>□ Layers reopened</span></footer>
</article>
<article id="dial">
<header><b>PlaneTo<span>Part</span> / Studio lab</b><span>Name or team ______________________</span></header>
<div class="intro"><div><div class="eyebrow">03 · Fit and clearance · 20 minutes</div>
<h2>Will the shaft fit?</h2>
<p>The dial has a 30 mm shaft. The plate needs at least 0.25 mm of space on each side. Find the smallest opening in the test set that meets this target.</p></div>
<img src="${image(dial, 'dial')}" alt="Exploded indexing dial showing the plate, bearing ring, shaft and indicator"></div>
<h3>Predict the closest gap</h3>
<p>Sketch the shaft inside the hole. Mark the diameter of each. How much space does a 30.2 mm bore leave on each side?</p>${writing}
<h3>Compare the options</h3>
<ol>
<li>Open <b>Models/dial.planetopart</b>. In <b>Variables</b>, read the formula for <b>Bore</b>. Choose <b>Compare values</b> and select <b>Bore</b> as the variable.</li>
<li>Enter <b>29.8</b>, <b>30</b>, <b>30.2</b>, <b>30.5</b> and <b>31</b> on separate lines. Choose <b>Compare options → Check a fit</b>.</li>
<li>Choose <b>Mounting plate</b> and <b>Dial shaft</b>. Set the minimum gap to <b>0.25 mm</b>. Choose <b>Measure every option</b>. Inspect the red overlap. Find contact, a tight gap and two sizes that meet the target.</li>
<li>Choose <b>Save CSV</b>. Leave the options unapplied. Switch the variable to <b>Shaft</b>. Compare <b>24</b>, <b>36</b> and <b>42</b>. Measure the same pair again. What stayed constant?</li>
</ol>
<aside><b>Check the assumption.</b> The target is for this exercise. A modeled gap alone cannot tell you how real materials, tolerances or loads will affect motion. Other parts may also touch.</aside>
<h3>Recommend a change</h3>
<p>What opening did you choose? Why might you leave <b>Bore</b> linked to <b>Shaft</b> and <b>Gap</b> instead of entering a fixed diameter?</p>${writing}
<footer><span>□ Target checked</span><span>□ CSV saved</span><span>□ Linked sizes compared</span></footer>
</article>
</main></body></html>`
}
