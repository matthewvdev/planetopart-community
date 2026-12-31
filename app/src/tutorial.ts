import { isWatchStep } from './watchSteps.ts'
import { watchCheckpoint, watchDone } from './watchModel.ts'
import { startWatchStep } from './watchActions.ts'
import { isAssemblyStep } from './guidedAssemblies.ts'
import { startV8Step, modelFor } from './guidedModels.ts'
import { buildCheckpoint, isBuildStep, buildDone } from './guidedBuilds.ts'
import { courseFor, courses, guidedStep, sequence, type Course, type GuidedStep } from './courseCatalog.ts'
import { bookmark, completed, forgetLesson, saveLesson, credit } from './lessonProgress.ts'
import { ed } from './store'
import { readDrawing, type Drawing, type Tool } from './model.ts'
import { closedAreas } from './sketchAreas.ts'
import {
  dialOf,
  findKey,
  isStep,
  isLab,
  keyPath,
  makeCheckpoint,
  practiceRing,
  triangleHistory,
  type Task,
  type Session,
} from './tutorialPart.ts'
import ready from '../examples/files/08-Controller.planetopart?raw'
import overlap from '../examples/files/01-Overlap.planetopart?raw'
import guide from '../examples/files/04-Guide.planetopart?raw'
import assembled from '../examples/files/05-Assembled.planetopart?raw'
import plate from '../examples/artwork/Mounting plate.planetopart?raw'
import { frameOf } from './planes.ts'
import { dimension } from './dimension.ts'
import { holeLayout } from './holeSpacing'

// Compare the applied alignment against the same reference assembly used in the
// fit exercise. Undo, a reversed moving part or a missing twist must re-lock Finish.
const fittedStem = (JSON.parse(assembled) as Drawing).features.find((f) => f.name === 'Gauge stem')!
export const activeLesson = () =>
  ed.tutorial?.id === ed.doc.id && !ed.tutorial?.paused ? ed.tutorial : undefined
function store(s: Session) {
  ed.tutorial = s
  saveLesson(s)
  ed.notify()
}
// Both Home and Learn should resume the same copy, including an active lesson
// whose latest checkpoint has not yet reached persistent storage.
export function savedLessons() {
  const saved = new Map<string, Session>()
  for (const d of ed.library) {
    const copy = ed.tutorial?.id === d.id ? ed.tutorial : bookmark(d.id)
    if (!copy) continue
    const id = courseFor(copy.task)?.id ?? copy.task
    if (!saved.has(id)) saved.set(id, copy)
  }
  return saved
}
export function buildProgress(course: Course, saved?: Session) {
  const passed = course.steps.filter(completed).length
  const complete = passed === course.steps.length
  const start = course.steps.find((t) => !completed(t)) || course.steps[0]
  return { passed, complete, launch: () => (saved ? resume(saved) : exercise(start)) }
}
export function recentLesson(practice?: boolean) {
  // The current design comes first in the library, followed by earlier work.
  for (const { id } of ed.library) {
    const prior = ed.tutorial?.id === id ? ed.tutorial : bookmark(id)
    if (prior && (practice === undefined || isLab(prior.task) === practice)) return prior
  }
}
// Look straight into the counterbore. In an isometric view the outer edge at
// Z 28 can cover the inner one at Z 25. Keep normal edge picking and measurement.
function frameHole() {
  const stage = ed.stage
  const hole = ed.fs.find((f) => f.drill && f.body === ed.fs[0]?.id && f.x < 0 && f.y < 0)
  if (!stage || !hole) return
  stage.motion++
  stage.az = 0
  stage.el = Math.PI / 2
  stage.scale = Math.min(stage.width, stage.height) / 34
  stage.target.set(hole.x, hole.y, hole.z + hole.h - hole.drill!.depth)
  stage.setZoom()
  stage.refresh()
}
export function resume(found: Session) {
  if (found.id !== ed.doc.id) {
    const earlier = ed.library.find((d) => d.id === found.id)
    if (!earlier) return
    ed.open(earlier)
  }
  ed.leaveHome()
  ed.panel = null
  store({ ...found, paused: false, compact: false })
  if (guidedStep(found.task)) ed.keepDrawing = false
  // Reload clears undo. Reconstruct just the immediately preceding triangle
  // sketch so the learner can still use the ordinary Undo command.
  if ((found.task === 'recess' || found.task === 'button') && !ed.past.length && !done(found.task)) {
    const prior = triangleHistory(ed.doc)
    if (prior) {
      ed.past.push(prior)
      ed.notify()
    }
  }
  if (isWatchStep(found.task)) startWatchStep(found.task)
  else if (isAssemblyStep(found.task)) startV8Step(found.task)
  if (found.task === 'measure') frameHole()
  if (found.task === 'close' && !keyPath(ed.doc) && !ed.path) beginTriangle()
  if (found.task === 'height' && !ed.fs[0]?.h && ed.fs.length) ed.select(ed.fs[0].id)
}
export function pause() {
  const s = activeLesson()
  if (!s) return
  ed.panel = null
  store({ ...s, paused: true })
  ed.toast('Tutorial paused. Resume from Learn in the project menu.')
}
export function shrink() {
  const s = activeLesson()
  if (s) store({ ...s, compact: !s.compact })
}
export function stepTo(task: GuidedStep) {
  const s = activeLesson()
  if (!s || !sequence(s.task).includes(task)) return
  const advancing = guidedStep(s.task) && task === nextStep(s.task)
  if (advancing) {
    if (!done(s.task)) return
    credit(s.task)
  }
  ed.panel = null
  if (ed.tool === 'section' || ed.tool === 'measure') ed.use('select')
  store({ id: s.id, task })
  if (isWatchStep(task)) return startWatchStep(task)
  if (isAssemblyStep(task)) return startV8Step(task, advancing ? 'next' : undefined)
  if (task === 'measure') frameHole()
  if (task === 'section' || s.task === 'measure') ed.stage?.reset()
  if (task === 'triangle') {
    ed.use('select')
    ed.select('')
    ed.stage?.reset()
  }
  if (task === 'close' && !ed.path && !keyPath(ed.doc)) beginTriangle()
  if (['dial', 'mounts', 'grips', 'slot', 'slider', 'lights', 'route'].includes(task)) {
    if (ed.tool !== 'select') ed.use('select')
    ed.select('')
    ed.stage?.fit()
  }
  if (task === 'sweep' && ed.compact) ed.stage?.fit()
  if (task === 'shell' && ed.fs[0]) {
    ed.use('select')
    ed.select(ed.fs[0].id)
  }
}
export function end() {
  const active = activeLesson()
  if (!active || (guidedStep(active.task) && nextStep(active.task)) || !done(active.task)) return
  credit(active.task)
  if (ed.fitCheck) ed.finishFit()
  if (ed.tool === 'section' || ed.tool === 'measure') ed.use('select')
  forgetLesson(active.id)
  ed.tutorial = undefined
  if (active.task === 'v8-badge' || active.task === 'watch-hole-row') ed.stage?.fit()
  ed.lessonResult = active.task
  ed.show('learn')
}
export function exercise(task: Task | 'finished') {
  let doc: Drawing
  if (isWatchStep(task)) doc = watchCheckpoint(task)
  else if (isAssemblyStep(task)) doc = modelFor(task).checkpoint(task)
  else if (isBuildStep(task)) doc = buildCheckpoint(task)
  else if (isStep(task) || task === 'finished') doc = makeCheckpoint(ready, task)
  else if (task === 'spacing') doc = readDrawing(JSON.parse(plate))
  else if (task === 'align' || task === 'fit' || task === 'combine') {
    doc = readDrawing(JSON.parse(task === 'align' ? guide : task === 'fit' ? assembled : overlap))
    if (task === 'combine') {
      doc.features = doc.features.slice(0, 2)
      Object.assign(doc.features[1], { x: 27, w: 56, d: 56 })
      doc.combines = []
      doc.selected = ''
    }
  } else {
    doc = makeCheckpoint(ready, task === 'turn' || task === 'loft' ? 'height' : 'triangle')
    if (task === 'rules') {
      doc = makeCheckpoint(ready, 'raise')
      doc.selected = ''
    }
    if (task === 'edge') {
      doc.features[0].radius = 0
      doc.features[0].size = 0
    }
    if (task === 'turn' || task === 'loft') Object.assign(doc.features[0], { w: 30, d: 24 })
    if (task === 'variables' || task === 'split') doc.selected = 'case'
  }
  if (task !== 'finished') {
    const named = isBuildStep(task) || isAssemblyStep(task)
    const prefix = named ? doc.name + ' ' : isStep(task) ? 'Media pad ' : 'Practice · ' + task + ' '
    const names = new Set(ed.library.map((d) => d.name))
    let number = named
      ? 1
      : ed.library.filter((d) => d.name.startsWith('Media pad ') || d.name.startsWith('Practice · ')).length + 1
    while (names.has(prefix + number)) number++
    doc.name = prefix + number
  }
  ed.tutorial = undefined
  ed.open(doc, task === 'outline' || task === 'watch-outline')
  if (task === 'finished') return
  store({ id: doc.id, task })
  if (guidedStep(task)) ed.keepDrawing = false
  if (isWatchStep(task)) return startWatchStep(task)
  if (isAssemblyStep(task)) return startV8Step(task)
  if (isBuildStep(task)) {
    ed.stage?.fit()
    return
  }
  const past = triangleHistory(doc)
  if (past) {
    ed.past.push(past)
    ed.notify()
  }
  if (task === 'close') beginTriangle()
  if (task === 'height' || task === 'loft' || task === 'turn') ed.select(doc.features[0].id)
  if (task === 'rules') ed.openPath(doc.paths![0])
  ed.stage?.reset(task === 'outline')
  if (task === 'measure') frameHole()
  if (ed.path) ed.stage?.workView()
}
export function launchLesson(standalone: boolean) {
  const url = new URL(location.href)
  const target = standalone && url.searchParams.get('tutorial')
  const course = courses.find((c) => c.id === target)
  const task =
    course?.steps[0] ??
    (target && (target === 'finished' || guidedStep(target) || isLab(target)) ? target : undefined)
  const catalog = target === 'workshops' || target === 'learn' || target === 'builds' || target === 'practice'
  if (task || catalog) {
    url.searchParams.delete('tutorial')
    try {
      history.replaceState(history.state, '', url.pathname + url.search + url.hash)
    } catch {}
    if (task) exercise(task)
    else {
      ed.show('home')
      ed.learnTab =
        target === 'workshops'
          ? 'workshops'
          : target === 'practice'
            ? 'practice'
            : target === 'builds'
              ? 'builds'
              : undefined
      ed.show('learn')
    }
    return
  }
  const saved = bookmark(ed.doc.id)
  // Older editor tabs have no Home flag. Keep the open project when those tabs reload to update.
  const navigation = performance.getEntriesByType?.('navigation')?.[0] as
    PerformanceNavigationTiming | undefined
  const home = standalone && url.searchParams.get('home') === '1'
  if (home) {
    url.searchParams.delete('home')
    try {
      history.replaceState({ ...history.state, ptpEditing: false }, '', url.pathname + url.search)
    } catch {}
  }
  const editing =
    !home && (url.hash === '#editor' || (history.state?.ptpEditing ?? navigation?.type === 'reload'))
  if (saved && !saved.paused && editing) resume(saved)
  else ed.tutorial = saved
  // A reload in the editor restores the active design. A fresh visit opens Home.
  if (standalone && !editing) ed.show('home')
  if (!home && url.hash === '#editor') {
    try {
      history.replaceState(history.state, '', url.pathname + url.search)
    } catch {}
  }
}
export function topTool(tool: Tool, root = ed.fs[0]) {
  if (!root) return
  ed.use('select')
  ed.select(root.id, false, undefined, { of: root.id, key: 'top' })
  ed.keepDrawing = false
  if (tool === 'slot') ed.slotWidth = 6
  if (tool !== 'select') ed.use(tool)
}
export function beginTriangle() {
  const previous = ed.doc.paths?.find(
    (p) => p.support === ed.fs[0]?.id && p.on?.key === 'top' && !p.hidden && p.curves.length <= 3,
  )
  if (previous) ed.openPath(previous)
  else topTool('path')
}
const about = (a: number, b: number, tolerance = 0.02) => Math.abs(a - b) <= tolerance
export function done(task: Task): boolean {
  const f = ed.fs,
    root = f[0],
    session = activeLesson(),
    d = ed.doc
  const play = findKey(d),
    dial = dialOf(d)
  const event = (id: string) => !!session?.events?.includes(id)
  const key = keyPath(d)
  if (ed.visibleError || ed.start) return false
  if (isWatchStep(task)) return watchDone(task, d)
  if (isAssemblyStep(task)) return modelFor(task).done(task, d)
  if (isBuildStep(task)) return buildDone(task, d)
  switch (task) {
    case 'outline':
      return (
        !!root &&
        root.shape === 'rect' &&
        about(root.w, 110) &&
        about(root.d, 70) &&
        about(root.x, 0) &&
        about(root.y, 0)
      )
    case 'height':
      return !!root && about(root.h, 28)
    case 'bevel':
      return (
        !!root &&
        root.finish === 'chamfer' &&
        root.rim === 'top' &&
        about(root.size, 2) &&
        about(root.radius, 7)
      )
    case 'triangle':
      return !!key || (!!ed.path && ed.path.item.on?.of === root?.id && ed.path.item.on.key === 'top')
    case 'close':
      return !!key && !!closedAreas(key).length
    case 'raise':
      return !!play && !play.hidden && play.op === 'join' && play.body === root.id && about(play.h, 6)
    case 'recess':
      return (
        !!play &&
        !play.hidden &&
        play.op === 'cut' &&
        play.body === root.id &&
        !play.through &&
        about(play.h, 3)
      )
    case 'button':
      return !!play && !play.hidden && play.op === 'new' && play.body === play.id && about(play.h, 6)
    case 'dial':
      return (
        !!dial &&
        !dial.hidden &&
        dial.op === 'new' &&
        about(dial.w, 32) &&
        about(dial.h, 10) &&
        about(dial.z, 28) &&
        about(dial.x, 20) &&
        about(dial.y, 5)
      )
    case 'round':
      return (
        !!dial &&
        ((dial.finish === 'fillet' && dial.rim === 'top' && about(dial.size, 2)) ||
          (dial.edgeFinish?.kind === 'fillet' && about(dial.edgeFinish.size, 2)))
      )
    case 'shell':
      return !!root?.shell && root.shell.open === 'bottom' && about(root.shell.wall, 6)
    case 'mounts':
      return [-45, 45].every((x) =>
        [-25, 25].every((y) =>
          f.some(
            (i) =>
              !i.hidden &&
              i.op === 'cut' &&
              i.body === root?.id &&
              i.drill?.style === 'bore' &&
              i.through &&
              about(i.w, 5) &&
              about(i.drill.head, 10) &&
              about(i.drill.depth, 3) &&
              about(i.x, x) &&
              about(i.y, y),
          ),
        ),
      )
    case 'grips':
      return (
        !!dial &&
        f.some(
          (i) =>
            !i.hidden &&
            i.op === 'cut' &&
            i.body === dial.id &&
            i.drill?.style === 'plain' &&
            about(i.x, dial.x) &&
            about(i.y, dial.y) &&
            i.pattern?.count === 10 &&
            !i.through &&
            about(i.h, 1.5) &&
            about(i.w, 2.5) &&
            about(i.pattern.diameter, 22),
        )
      )
    case 'slot':
      return f.some(
        (i) =>
          i.body === root?.id &&
          i.op === 'cut' &&
          !i.drill &&
          !i.through &&
          !i.hidden &&
          about(i.w, 41) &&
          about(i.d, 6) &&
          about(i.x, -12.5) &&
          about(i.y, -20) &&
          about(i.z, 24) &&
          about(i.h, 4),
      )
    case 'slider':
      return f
        .slice(1)
        .some(
          (i) =>
            !i.sweep &&
            i.op === 'new' &&
            i.shape === 'rect' &&
            !i.hidden &&
            about(i.x, -15) &&
            about(i.y, -20) &&
            about(i.h, 5) &&
            about(i.z, 28) &&
            about(i.w, 10) &&
            about(i.d, 12),
        )
    case 'lights':
      return [20, 28, 36].every((x) =>
        f.some(
          (i) =>
            i.op === 'new' &&
            i.shape === 'circle' &&
            !i.hidden &&
            about(i.z, 28) &&
            about(i.y, -20) &&
            about(i.x, x) &&
            about(i.w, 4) &&
            about(i.h, 1.5),
        ),
      )
    case 'route':
      return (
        !ed.path?.chain.length &&
        !!d.paths?.some(
          (i) =>
            !i.support &&
            (i.plane ?? 'xy') === 'xy' &&
            about(i.level, 14) &&
            i.curves.length === 3 &&
            i.curves[0].kind === 'line' &&
            i.curves[1].kind === 'arc' &&
            i.curves[2].kind === 'line' &&
            about(i.curves[1].r, 10) &&
            about(Math.abs(i.curves[1].sweep), 90),
        )
      )
    case 'sweep':
      return f.some((i) => i.sweep?.profile === 'round' && about(i.sweep.width, 5))
    case 'measure':
      return (
        ed.tool === 'measure' &&
        ed.measureMode === 'edges' &&
        ed.inspections.some(
          (p) => p.id === root?.id && p.kind === 'edge' && !!p.diameter && about(p.diameter, 5, 0.05),
        )
      )
    case 'section':
      return !!ed.section && ed.tool === 'section' && ed.section.axis === 1 && about(ed.section.offset, 25, 0.4)
    case 'drawing':
      return !!d.sheets?.length || event('pdf') || event('svg')
    case 'export':
      return event('planetopart')
    case 'combine':
      return !!d.combines?.some((c) => !c.hidden)
    case 'edge':
      return !ed.direct && f.some((i) => !i.hidden && !!i.edgeFinish && i.edgeFinish.size > 0)
    case 'plane':
      return !!d.planes?.some(({ plane }) =>
        about(Math.abs(frameOf(plane).z[2]), Math.cos((25 * Math.PI) / 180), 0.0001),
      )
    case 'rules':
      return !!d.paths?.some((p) =>
        p.sketch?.constraints.some((c) => c.type === 'length' && !c.reference && about(c.value, 31)),
      )
    case 'loft':
      return f.some((i) => {
        const top = i.loft?.sections.at(-1)
        return !i.hidden && top?.shape === 'circle' && about(top.w, 16) && about(top.z, 24)
      })
    case 'turn':
      return f.some((i) => i.revolve?.angle === 270 && i.revolve.offset === 8)
    case 'align':
      return (
        event('aligned') &&
        f.some(
          (part) =>
            !part.hidden &&
            part.id === fittedStem.id &&
            about(part.x, fittedStem.x) &&
            about(part.y, fittedStem.y) &&
            about(part.z, fittedStem.z) &&
            about(part.rotation, fittedStem.rotation) &&
            part.plane === fittedStem.plane,
        )
      )
    case 'fit':
      return event('fit-0.25')
    case 'text':
      return f.some(
        (i) =>
          i.op === 'cut' &&
          !!i.pathLink &&
          i.body === root?.id &&
          !i.hidden &&
          !i.through &&
          about(i.h, 1) &&
          !!d.paths?.some(
            (p) =>
              p.id === i.pathLink?.path &&
              i.pathLink.picks.some(({ id }) => {
                const c = p.sketch?.curves[id]
                return c?.kind === 'text' && !!c.words.text.trim() && c.words.text.trim() !== 'Text'
              }),
          ),
      )
    case 'spacing': {
      const layout = holeLayout(d, root)
      if (!layout?.source || layout.holes.length !== 2 || !about(root.h, 4)) return false
      const [a, b] = layout.holes
      return (
        layout.holes.every((h) => about(h.diameter, 6.35, 0.0006) && about(h.at[1], 0)) &&
        about(Math.abs(a.at[0] - b.at[0]), 55, 0.001) &&
        about(a.at[0] + b.at[0], 0, 0.005)
      )
    }
    case 'ring':
      return f.some(
        (i) =>
          i.op === 'cut' && i.body === root?.id && !i.hidden && !i.through && about(i.h, 4) && practiceRing(i),
      )
    case 'art':
      return (
        f.some((i) => !!i.pathLink && about(i.h, 0.8)) && !!d.combines?.some((i) => !i.hidden && i.op === 'cut')
      )
    case 'split':
      return (
        !!root?.hidden &&
        f.filter(
          (i) =>
            i.op === 'new' &&
            !i.hidden &&
            i.mesh &&
            about(i.w, root.w / 2) &&
            about(i.d, root.d) &&
            about(i.h, root.h),
        ).length === 2
      )
    case 'variables': {
      const pitch = d.parameters?.variables.find((v) => v.name.toLowerCase() === 'pitch')
      const width = d.parameters?.links.find((b) => b.target === 'part:case:w')
      return (
        !!pitch &&
        !!width &&
        about(dimension(pitch.formula), 15) &&
        /\bpitch\b/i.test(width.formula) &&
        !!root &&
        about(root.w, 105)
      )
    }
    case 'offset':
      // A 4 mm inset contracts each span by 8 mm. Measure the selected top
      // face, since the 2 mm chamfer has already shortened that boundary.
      return (
        !!root &&
        f
          .slice(1)
          .some(
            (i) =>
              !i.hidden &&
              i.support === root.id &&
              i.on?.key === 'top' &&
              i.h === 0 &&
              about(i.w, root.w - 12) &&
              about(i.d, root.d - 12) &&
              about(i.x, root.x) &&
              about(i.y, root.y),
          )
      )
  }
}
export const numberOf = (task: Task) => sequence(task).findIndex((id) => id === task) + 1
export function nextStep(task: GuidedStep): GuidedStep | undefined {
  return sequence(task)[numberOf(task)]
}
