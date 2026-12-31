// Build the teaching model with the same operations as the interactive tool.
// Run from the app directory with Node 24. The file is bundled for offline use.
import { writeFile } from 'node:fs/promises'
import { base, readDrawing, expand } from '../src/model.ts'
import { add, curves as drawCurves, newSketch } from '../src/sketch.ts'
import { line, arc, slot } from '../src/sketchTools.ts'
import { pathRegions, startSweep, sweepFeature } from '../src/paths.ts'
import { extrudeRegions } from '../src/regionTool.ts'
import { initKernel, buildSolids } from '../src/kernel.ts'
import { holePlan, startHoles, mirrorHolePlacement, checkHoles } from '../src/holes.ts'
import { exportSTEP } from '../src/step.ts'

await initKernel()
const make = (id, name, values) => ({ ...base, id, body: id, name, size: 0, radius: 0, rim: 'top', ...values })
const body = make('case', 'Housing', {
  w: 110,
  d: 70,
  h: 28,
  radius: 7,
  size: 2,
  color: '#c3d2e5',
  shell: { wall: 6, open: 'bottom' },
})
const model = {
  id: 'controller',
  name: 'Desktop controller',
  selected: '',
  features: [body],
  paths: [],
  modified: 0,
}
function path(id, name, curves, level = 28) {
  const sketch = add(newSketch(), curves, { rules: false })
  const s = { id, name, hidden: false, plane: 'xy', level, sketch, curves: drawCurves(sketch), guides: [] }
  if (level === 28) Object.assign(s, { on: { of: 'case', key: 'top' }, support: 'case' })
  model.paths.push(s)
  return s
}
function pull(s, id, name, height, op, color) {
  const draft = pathRegions(model, s)
  draft.picked.add(0)
  const result = extrudeRegions(model, { ...draft, height, op })
  const f = result.features.at(-1)
  Object.assign(f, { id, name, body: op === 'new' ? id : body.id, color: color || body.color })
  model.paths = result.paths
  model.features = result.features
}
const a = [-35, -10],
  b = [-10, 5],
  c = [-35, 20]
pull(
  path('play', 'Play outline', [line(a, b), line(b, c), line(c, a)]),
  'button',
  'Play key',
  6,
  'new',
  '#2964ed',
)
const dial = make('dial', 'Volume dial', {
  x: 20,
  y: 5,
  z: 28,
  w: 32,
  d: 32,
  h: 10,
  shape: 'circle',
  size: 2,
  finish: 'fillet',
  color: '#3a4b68',
})
model.features.push(dial)
function cut(d, id, name) {
  const plan = holePlan(model, d)
  checkHoles(model, plan)
  plan.holes.forEach((h, i) =>
    Object.assign(h, { id: id + i, name: name + (plan.holes.length > 1 ? ' ' + (i + 1) : '') }),
  )
  model.features = plan.features
}
let holes = startHoles(model, body)
holes = mirrorHolePlacement({
  ...holes,
  fromCenter: true,
  centers: [[45, 25]],
  ids: ['mount'],
  diameter: 5,
  drill: { ...holes.drill, head: 10, depth: 3, style: 'bore' },
})
cut(holes, 'mount', 'Mount')
const dots = startHoles(model, dial)
cut(
  {
    ...dots,
    centers: [[20, 5]],
    ids: ['dots'],
    circle: { diameter: 22, count: 10, angle: 0 },
    diameter: 2.5,
    through: false,
    length: 1.5,
  },
  'dot',
  'Dial grips',
)
pull(path('track', 'Fader outline', slot([-30, -20], [5, -20], 6)), 'pocket', 'Slider recess', 4, 'cut')
model.features.push(
  make('slider', 'Slider', {
    x: -15,
    y: -20,
    z: 28,
    w: 10,
    d: 12,
    h: 5,
    radius: 2,
    size: 1,
    finish: 'fillet',
    color: '#089c94',
  }),
)
for (let i = 0; i < 3; i++)
  model.features.push(
    make('lamp' + i, 'Indicator ' + (i + 1), {
      x: 20 + i * 8,
      y: -20,
      z: 28,
      w: 4,
      d: 4,
      h: 1.5,
      size: 0.6,
      finish: 'fillet',
      shape: 'circle',
      color: i === 0 ? '#ff8936' : '#4884da',
    }),
  )
const wire = path(
  'wire',
  'Cable route',
  [line([15, 35], [15, 45]), arc([25, 45], 10, 180, -90), line([25, 55], [50, 55])],
  14,
)
const cable = startSweep(wire)
const lead = await sweepFeature({ ...cable, id: 'cable', spec: { ...cable.spec, width: 5, depth: 5 } })
wire.hidden = true
model.features.push({ ...lead, name: 'USB lead', color: '#3a4b68' })
const data = JSON.stringify(model)
const loaded = readDrawing(JSON.parse(data))
const meshes = buildSolids(expand(loaded.features))
console.log(
  'Bodies and volume',
  meshes.map((m) => [m.id, Math.round(m.volume)]),
)
if (holes.centers.length !== 4 || meshes.length !== 8 || meshes.some((m) => m.volume <= 0))
  throw Error('Invalid geometry')
console.log(
  'Features',
  model.features.map((f) => f.id),
  data.length,
)
await writeFile(new URL('./files/08-Controller.planetopart', import.meta.url), data)
if (process.argv[2]) {
  const step = await exportSTEP(loaded.features)
  await writeFile(process.argv[2], new Uint8Array(await step.arrayBuffer()))
  console.log('STEP bytes', step.size)
}
