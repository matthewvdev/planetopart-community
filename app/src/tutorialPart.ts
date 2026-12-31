import { isBuildStep, buildTargets } from './guidedBuilds.ts'
import { isWatchStep } from './watchSteps.ts'
import { watchProfiles, watchTargets } from './watchModel.ts'
import { readDrawing, type Drawing, type Feature } from './model.ts'
import { type Pt } from './sketchTools.ts'
import { extrudeRegions } from './regionTool.ts'
import { pathRegions } from './paths.ts'

export const steps = [
  'outline',
  'height',
  'bevel',
  'triangle',
  'close',
  'raise',
  'recess',
  'button',
  'dial',
  'round',
  'shell',
  'mounts',
  'grips',
  'slot',
  'slider',
  'lights',
  'route',
  'sweep',
  'measure',
  'section',
  'drawing',
  'export',
] as const
export type Step = (typeof steps)[number]
export const labKeys = [
  'combine',
  'edge',
  'plane',
  'rules',
  'loft',
  'turn',
  'align',
  'fit',
  'art',
  'split',
  'variables',
  'offset',
  'text',
  'ring',
  'spacing',
] as const
export type Lab = (typeof labKeys)[number]
export type Task =
  Step | Lab | import('./guidedBuilds.ts').BuildStep | import('./guidedAssemblies.ts').AssemblyStep
export type Session = {
  id: string
  task: Task
  paused?: boolean
  compact?: boolean
  // Only events on the active practice design can complete an exercise.
  events?: string[]
}
export const firstTriangle: Pt[] = [
  [-35, -10],
  [-10, 5],
  [-35, 20],
]
export const outline: Pt[] = [
  [-55, 35],
  [55, -35],
]
export const cable: Pt[] = [
  [15, 35],
  [15, 45],
  [25, 55],
  [50, 55],
]
export const checkpointOrder = [
  ['outline', 'Shape the housing', 'Rectangle, dimensions and chamfer'],
  ['triangle', 'Make a play button', 'Path on face, closed profiles, raise and cut'],
  ['dial', 'Shape the volume dial', 'Circle, New body and fillet'],
  ['shell', 'Hollow and drill the case', 'Shell, mirrored counterbores and a bolt circle'],
  ['slot', 'Add a slider and lights', 'Slots, pockets, copies, position and color'],
  ['route', 'Route a cable', 'A tangent arc and a round sweep'],
  ['measure', 'Check and share the design', 'Measure, section, drawing sheet and export'],
] as const

export function isStep(task: string): task is Step {
  return steps.some((id) => id === task)
}
export function isLab(task: string): task is Lab {
  return labKeys.some((id) => id === task)
}

export function makeCheckpoint(source: string, task: Step | 'finished'): Drawing {
  // Clone only the source model. Never rebuild or overwrite the open project.
  const m = JSON.parse(source) as Drawing
  const index = task === 'finished' ? steps.length : steps.indexOf(task)
  const after = (key: Step) => index > steps.indexOf(key)
  const show = (id: string) => m.features.find((f) => f.id === id)!
  const shell = show('case')
  if (!after('shell')) delete shell.shell
  if (!after('bevel')) {
    shell.size = 0
    shell.radius = 0
  }
  if (!after('height')) shell.h = 0
  const include: string[] = after('outline') ? ['case'] : []
  const keep: string[] = []
  if (after('close')) keep.push('play')
  if (after('button')) include.push('button')
  if (after('dial')) include.push('dial')
  if (!after('round')) show('dial').size = 0
  if (after('mounts')) include.push('mount0', 'mount1', 'mount2', 'mount3')
  if (after('grips')) include.push('dot0')
  if (after('slot')) {
    include.push('pocket')
    keep.push('track')
  }
  if (after('slider')) include.push('slider')
  if (after('lights')) include.push('lamp0', 'lamp1', 'lamp2')
  if (after('route')) keep.push('wire')
  if (after('sweep')) include.push('cable')
  m.features = m.features.filter((f) => include.includes(f.id))
  m.paths = m.paths?.filter((p) => keep.includes(p.id))
  for (const s of m.paths || []) {
    if (s.id === 'play' && !after('button')) s.hidden = false
    if (s.id === 'wire' && !after('sweep')) s.hidden = false
  }
  if (task === 'recess' || task === 'button') {
    // A fresh checkpoint has no undo history. Replaying the operation in the
    // editor on launch provides the same undo path as drawing it by hand.
    const sketch = m.paths!.find((p) => p.id === 'play')!
    const draft = pathRegions(m, sketch)
    draft.picked.add(0)
    Object.assign(
      m,
      extrudeRegions(m, {
        ...draft,
        op: task === 'recess' ? 'join' : 'cut',
        height: task === 'recess' ? 6 : 3,
      }),
    )
  }
  m.selected =
    task === 'height' || task === 'bevel' || task === 'shell'
      ? 'case'
      : task === 'round'
        ? 'dial'
        : task === 'button' || task === 'recess'
          ? m.selected
          : ''
  m.name = task === 'finished' ? 'Desktop controller' : 'Controller · practice'
  return readDrawing(m)
}

export function triangleHistory(doc: Drawing): Drawing | undefined {
  const f = findKey(doc)
  if (
    !f ||
    f.op === 'new' ||
    doc.features.length !== 2 ||
    doc.combines?.length ||
    doc.parameters?.links.length ||
    doc.paths?.some((p) => p.support === f.id)
  )
    return
  return {
    ...doc,
    selected: '',
    features: doc.features.filter((a) => a !== f),
    paths: doc.paths?.map((p) => (p.id === f.pathLink?.path ? { ...p, hidden: false } : p)),
  }
}

export function findKey(doc: Drawing) {
  const root = doc.features[0]
  const isFace = (id?: string) => !!id && doc.paths?.some((p) => p.id === id && p.support === root?.id)
  return doc.features.find((f) => f.points?.length === 3 && f.h > 0 && isFace(f.pathLink?.path))
}
// Check both walls. A disk of the right diameter, or a cut with its hole
// off-center, is a different part even if its outside bounds match.
export function practiceRing(f: Feature) {
  const centered = (loop: Feature['curveLoop'], r: number) =>
    !!loop?.length &&
    loop.every((c) => c.kind !== 'line' && Math.hypot(...c.c) < 0.05 && Math.abs(c.r - r) < 0.05)
  return (
    Math.abs(f.w - 40) < 0.1 &&
    Math.abs(f.d - 40) < 0.1 &&
    centered(f.curveLoop, 20) &&
    f.outlines?.length === 1 &&
    f.outlines[0].kind === 'hole' &&
    centered(f.outlines[0].curveLoop, 10)
  )
}
export function dialOf(doc: Drawing) {
  return doc.features.find((f) => f.shape === 'circle' && f.op !== 'cut' && f.w >= 15 && f.h > 0)
}
export function keyPath(doc: Drawing) {
  return doc.paths?.find(
    (p) =>
      p.support === doc.features[0]?.id &&
      p.on?.key === 'top' &&
      p.curves.length === 3 &&
      p.curves.every((c) => c.kind === 'line'),
  )
}

export function guidedTargets(task: Task, doc: Drawing, tool: string, chain: number, hasFace: boolean): Pt[] {
  if (isWatchStep(task)) return watchTargets(task, doc, tool)
  if (isBuildStep(task)) return buildTargets(task, doc, tool)
  const housing = doc.features[0]
  if (task === 'outline' && tool === 'rect' && !housing) return outline
  if (!housing?.h) return []
  if ((task === 'triangle' || task === 'art') && tool === 'select' && !hasFace) return [[housing.x, housing.y]]
  if (tool === 'select' && !hasFace) {
    if (task === 'grips') {
      const dial = dialOf(doc)
      return dial ? [[dial.x, dial.y]] : []
    }
    if (['dial', 'slot', 'slider', 'lights', 'mounts', 'plane', 'ring', 'text', 'offset'].includes(task))
      return [[-2, -8]]
  }
  if (task === 'measure' && tool === 'measure') {
    const hole = doc.features.find((f) => f.drill && f.body === housing.id && f.x < 0 && f.y < 0)
    if (hole) return [[hole.x + hole.w / 2, hole.y]]
  }
  if (task === 'text' && tool === 'path' && !doc.paths?.some((p) => p.curves.length)) return [[-20, -5]]
  if (task === 'ring' && tool === 'path') {
    const n = doc.paths?.find((p) => !p.hidden)?.curves.filter((c) => c.kind === 'circle').length ?? 0
    return n >= 2
      ? []
      : [
          [0, 0],
          [n ? 10 : 20, 0],
        ]
  }
  if (task === 'edge' && tool === 'select' && !housing.hidden && !housing.edgeFinish && !housing.sourceSTEP)
    return [[0, -35]]
  if (task === 'rules' && tool === 'path' && !doc.paths?.[0]?.sketch?.constraints?.length) return [[-35, 5]]
  if (task === 'close' && tool === 'path' && !keyPath(doc)) return firstTriangle
  if (task === 'dial' && tool === 'circle')
    return [
      [20, 5],
      [36, 5],
    ]
  if (task === 'slot' && tool === 'slot')
    return [
      [-30, -20],
      [5, -20],
    ]
  if (task === 'slider' && tool === 'rect')
    return [
      [-20, -14],
      [-10, -26],
    ]
  if (task === 'lights' && tool === 'circle')
    return [
      [20, -20],
      [22, -20],
    ]
  if (task === 'route' && tool === 'path' && chain < 5) return cable
  return []
}
export function overlayShapes(points: Pt[], project: (p: Pt) => Pt, task: Task, chain: number) {
  if (!points.length) return ''
  const coords = points.map(project)
  if (coords.some((p) => !p.every(Number.isFinite))) return ''
  let svg = '<g data-tutorial="' + task + '" pointer-events="none">'
  if (
    points.length >= 2 &&
    (task === 'outline' ||
      task === 'slider' ||
      task === 'tray-left' ||
      (isWatchStep(task) && watchProfiles[task]?.shape === 'rect'))
  ) {
    const [[x, y], [u, v]] = points
    const poly = [coords[0], project([u, y]), coords[1], project([x, v])]
    svg +=
      '<polygon points="' +
      poly.join(' ') +
      '" fill="#2264f408" stroke="#1d59ef" stroke-width="1.8" stroke-dasharray="5 5"/>'
  } else if (task === 'close') {
    svg +=
      '<polygon points="' +
      coords.join(' ') +
      '" fill="#2762ee0c" stroke="#225cf3" stroke-width="1.6" stroke-dasharray="5 4"/>'
  } else if (
    coords.length >= 2 &&
    (task === 'dial' || task === 'lights' || task === 'ring' || task === 'spacer-shoulder' || isWatchStep(task))
  ) {
    const [[x, y], [u, v]] = coords
    svg +=
      '<circle cx="' +
      x +
      '" cy="' +
      y +
      '" r="' +
      Math.hypot(u - x, v - y) +
      '" fill="none" stroke="#225cf3" stroke-width="1.6" stroke-dasharray="4 4"/>'
  }
  coords.forEach(([x, y], i) => {
    const done = (task === 'close' || task === 'route') && i < chain
    const label = task === 'lights' && i === 1 ? '' : i + 1
    const color = done ? '#128361' : '#2357d8'
    if (
      isWatchStep(task) ||
      isBuildStep(task) ||
      task === 'close' ||
      task === 'route' ||
      task === 'outline' ||
      task === 'dial' ||
      task === 'slot' ||
      task === 'text' ||
      task === 'ring' ||
      task === 'slider'
    ) {
      // The number itself is the snap target. Keep precision dots for tasks
      // that need to reveal a physical edge, hole, or small light underneath.
      svg +=
        '<g transform="translate(' +
        x +
        ' ' +
        y +
        ')" data-target="' +
        (i + 1) +
        '"><circle r="11.75" stroke="white" stroke-width="2.2" fill="' +
        color +
        '"/><text x="0" y=".35em" text-anchor="middle" fill="white" font-family="Inter,system-ui" font-size="13" font-weight="700">' +
        label +
        '</text></g>'
      return
    }
    const dx = i === 1 ? 17 : -17
    const dy = 16
    svg +=
      '<g transform="translate(' +
      x +
      ' ' +
      y +
      ')" data-target="' +
      (i + 1) +
      '"><circle r="7.2" stroke="white" stroke-width="2.3" fill="' +
      color +
      '"/><circle r="2.1" fill="white"/>'
    if (label)
      svg +=
        '<g transform="translate(' +
        dx +
        ' ' +
        dy +
        ')"><circle r="10" fill="white" stroke="' +
        color +
        '" stroke-width="1.4"/><text x="0" y=".35em" text-anchor="middle" fill="' +
        color +
        '" font-family="Inter,system-ui" font-size="12" font-weight="700">' +
        label +
        '</text></g>'
    svg += '</g>'
  })
  return svg + '</g>'
}
