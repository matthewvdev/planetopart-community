import { useMemo } from 'react'
import { courses } from './courseCatalog'
import { buildProgress, numberOf, savedLessons } from './tutorial'
import { CheckCircle2, MousePointerClick, X } from 'lucide-react'
import { toWorld } from './planes'
import { ed } from './store'
import { TutorialPointer } from './TutorialPointer'
import type { Cue } from './lessonGuide'
import './exampleDemo.css'

type Slug = NonNullable<typeof ed.demo>['slug']

const demos = {
  controller: {
    title: 'Raise the volume dial',
    question: 'Will the grips follow a taller dial?',
    result: 'The dial grew by 2 mm. Its grips moved up by the same amount. Undo to compare.',
    id: 'dial',
  },
  watch: {
    title: 'Widen the hour markers',
    question: 'Can one variable resize 26 features?',
    result: 'All 13 markers and 13 inserts widened. Each insert still has a 0.24 mm border on each side.',
    id: 'bar1',
  },
  v8: {
    title: 'Look inside the V8',
    question: 'Find a piston without removing any material.',
    result:
      'This slice crosses piston B1. Try Face plane for a straight view. Close Section to see the whole engine.',
    id: 'pistonB1',
  },
}

export function offerDemo(slug: string, start = false) {
  if (slug !== 'controller' && slug !== 'watch' && slug !== 'v8') return
  ed.demo = { slug, started: start }
  if (start) {
    ed.use('select')
    ed.select(demos[slug].id)
    if (ed.compact) ed.sideOpen = false
  }
  ed.notify()
}

const closeSide = { targets: ['[title="Close sidebar"]'], text: 'Close the sidebar to reach the toolkit.' }
const openSide = () => ({
  targets: [ed.compact ? '[title="Items and properties"]' : '[title="Open sidebar"]'],
  text: ed.compact
    ? 'Open Items and properties with the layers button.'
    : 'Open the sidebar to see Properties.',
})
const vars = ['.dialog [aria-label="Expression 2"]', '=Apply changes']
const variableTip = 'Enter 1.35 mm for IndexWidth. Choose Apply changes.'

// Read the resulting geometry, including dependent features. The hint never writes
// model data or awards course credit. Undo and Redo change the verdict immediately.
function nextEdit(slug: Slug): Cue | undefined {
  const byId = new Map(ed.fs.map((f) => [f.id, f]))
  const near = (n: number | undefined, target: number) => n !== undefined && Math.abs(n - target) < 0.001
  const id = demos[slug].id
  const item = byId.get(id)
  const recover = { targets: ['[title="Undo"]'], text: 'Choose Undo to bring back the example features.' }
  if (!item) return recover
  if (slug === 'v8') {
    if (ed.compact && ed.sideOpen) return closeSide
    if (!ed.section)
      return ed.tool === 'measure'
        ? {
            targets: ['[title="Section view (X)"]'],
            text: 'Choose Section to slide a plane through the engine.',
          }
        : { targets: ['.toolbar [data-help-tool="Measure"]'], text: 'Choose Measure to find the Section tool.' }
    if (ed.section.axis !== 1)
      return { targets: ['=XZ'], text: 'Choose XZ for a cross section across the crankshaft.' }
    const y = Math.round(toWorld(item.plane, [item.x, item.y, item.z + item.h / 2])[1] * 1000) / 1000
    if (!near(ed.section.offset, y))
      return {
        targets: ['[aria-label="Section position"]'],
        text: 'Enter ' + y + ' mm for Y position and press Enter. Look for the piston inside the bore.',
      }
    return
  }
  if (slug === 'controller') {
    if (near(item.h, 12)) return near(byId.get('dot0')?.z, 38.5) ? undefined : recover
    if (ed.compact && ed.sideOpen && ed.sel?.id === id) return closeSide
  } else {
    const links = ed.doc.parameters?.links.filter((l) => l.formula.startsWith('IndexWidth'))
    if (links?.length !== 26 || ed.doc.parameters?.variables[1]?.name !== 'IndexWidth') return recover
    if (links.every((l) => near(byId.get(l.target.split(':')[1])?.w, l.formula === 'IndexWidth' ? 1.35 : 0.87)))
      return
    if (ed.panel === 'variables') return { targets: vars, text: variableTip }
  }
  if (ed.sel?.id !== id || ed.selectedBody)
    return ed.sideOpen
      ? { targets: ['.entry[data-item-id="' + id + '"]'], text: 'Select ' + item.name + ' in Items.' }
      : openSide()
  if (slug === 'watch') {
    if (!ed.sideOpen) return openSide()
    return {
      targets: ['.properties .formula-button'],
      text: 'Open Variables (ƒx) in Properties. Find IndexWidth.',
    }
  }
  if (ed.tool !== 'extrude')
    return {
      targets: ['.toolbar [data-help-tool="Extrude"]'],
      text: 'Choose Extrude with the volume dial selected.',
    }
  return {
    targets: ['.context [aria-label="Tool amount"]'],
    text: 'Change Height from 10 to 12 mm and press Enter. Watch the grips.',
  }
}

// Use the same saved checkpoint as Home. Starting a build opens a separate
// practice design. The demo itself never counts as a completed step.
function DemoLesson({ slug }: { slug: Slug }) {
  const { course, build, saved } = useMemo(() => {
    const course = courses.find((c) => c.id === slug)!
    const saved = savedLessons().get(slug)
    return { course, build: buildProgress(course, saved), saved }
  }, [slug])
  const label = saved ? 'Resume' : build.complete ? 'Replay' : build.passed ? 'Continue' : 'Tutorial'
  const count = saved ? numberOf(saved.task) + '/' + course.steps.length : course.steps.length + ' steps'
  const title = label + ' · ' + course.title + ' · ' + count
  return (
    <button
      className="demo-next"
      title={title}
      aria-label={title}
      onClick={() => {
        ed.endDirect()
        build.launch()
      }}
    >
      {label}
      <span> · {count}</span>
    </button>
  )
}

export function ExampleDemo() {
  const { slug, started } = ed.demo!
  const demo = demos[slug]
  const cue = started ? nextEdit(slug) : undefined
  const done = started && !cue
  const dismiss = () => {
    ed.demo = undefined
    ed.notify()
  }
  return (
    <section
      className={'example-demo' + (done ? ' complete' : started ? ' running' : '')}
      data-demo={slug}
      aria-label="Quick demo"
      inert={!!ed.panel}
    >
      {done ? <CheckCircle2 size={19} /> : <MousePointerClick size={19} />}
      <div role="status" aria-live="polite">
        <strong>{done ? (slug === 'v8' ? 'Piston in view' : 'Change verified') : demo.title}</strong>
        <span>{done ? demo.result : cue?.text || demo.question}</span>
      </div>
      {!started && (
        <button className="demo-try" onClick={() => offerDemo(slug, true)}>
          Try it
        </button>
      )}
      {done && <DemoLesson slug={slug} />}
      {done && (
        <button className="demo-try" onClick={dismiss}>
          Done
        </button>
      )}
      {!done && (
        <button className="icon" aria-label="Dismiss quick demo" onClick={dismiss}>
          <X size={17} />
        </button>
      )}
      {cue && (!ed.panel || ed.panel === 'variables') && <TutorialPointer task={`demo-${slug}`} cue={cue} />}
    </section>
  )
}
