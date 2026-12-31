// node scripts/render-chapters.mjs from app. Use the editor's orthographic renderer
// and kernel so that the chapter pictures match the actual training projects.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { png } from './render-png.mjs'
import { courseFor, courses } from '../src/courseCatalog.ts'
import { chapters } from '../src/curriculum.ts'
import { buildSolids, initKernel } from '../src/kernel.ts'
import { renderMiniature } from '../src/illustrate.ts'
import { expand, readDrawing } from '../src/model.ts'
import { makeCheckpoint } from '../src/tutorialPart.ts'
import { buildChanges, buildCheckpoint } from '../src/guidedBuilds.ts'
import { watchCheckpoint } from '../src/watchModel.ts'
import { v8Steps } from '../src/v8Steps.ts'

const controller = readFileSync('examples/files/08-Controller.planetopart', 'utf8')
const engine = readDrawing(JSON.parse(readFileSync('examples/files/10-V8.planetopart')))
function finished(task) {
  const course = courseFor(task)
  const next = course.steps[course.steps.indexOf(task) + 1]
  if (course.id === 'controller') return makeCheckpoint(controller, next ?? 'finished')
  if (course.id === 'watch') return watchCheckpoint(next)
  if (course.id === 'v8') {
    const last = v8Steps.find((s) => s.id === task).through
    return {
      ...engine,
      features: engine.features.slice(0, 1 + engine.features.findIndex((f) => f.id === last)),
    }
  }
  const d = buildCheckpoint(task)
  return { ...d, ...buildChanges(task, d) }
}
const output = 'src/studio/chapters'
mkdirSync(output, { recursive: true })
await initKernel()
for (const course of courses)
  for (const group of chapters(course)) {
    const doc = finished(group.tasks.at(-1))
    const meshes = buildSolids(expand(doc.features), doc.combines)
    if (!meshes.length) throw Error(group.title)
    const colors = new Map(
      doc.features.map((f) => [
        f.id,
        f.color
          .slice(1)
          .match(/../g)
          .map((n) => parseInt(n, 16)),
      ]),
    )
    const angle = course.id === 'watch' ? (group.end === 27 ? 53 : 7) : course.id === 'v8' ? -31 : 30
    const tilt = course.id === 'watch' ? 68 : course.id === 'v8' ? 27 : group.first === 'shell' ? -36 : 37
    const width = 480,
      height = 312
    const data = renderMiniature(meshes, { colors, angle, tilt, width, height })
    writeFileSync(output + '/' + group.first + '.png', png(width, height, data))
    console.log(group.title, meshes.length, 'bodies')
  }
