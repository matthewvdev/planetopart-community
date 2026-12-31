import engine from '../examples/files/10-V8.planetopart?raw'
import { v8Steps, type V8Step } from './v8Steps.ts'
import { assemblyStage } from './guidedAssemblies.ts'
import { assemblyModel } from './guidedAssemblyModel.ts'
import { ed } from './store'

let loaded: ReturnType<typeof assemblyModel> | undefined
export function modelFor(_task: V8Step) {
  return (loaded ??= assemblyModel(engine, v8Steps))
}

export function frameAssembly(task: V8Step) {
  const s = ed.stage
  if (!s) return
  s.motion++
  // Leave room for the full extrusion and frame the small badge at the end.
  if (task === 'v8-pin' || task === 'v8-badge') {
    const pin = task === 'v8-pin'
    s.az = pin ? 0.72 : 0.13
    s.el = pin ? 0.45 : 0.12
    if (pin) s.target.set(7.778, -64.5, 43.778)
    else s.target.set(0, -102, 73)
    s.scale = Math.min(s.width - (ed.compact ? 0 : 90), s.height) / (pin ? 34 : 52)
    s.setZoom()
    s.refresh()
    return
  }
  // Look into the piston and pan from below, then over the open banks.
  const left = ['v8-bank', 'v8-head', 'v8-ribs'].includes(task)
  const exhaust = task === 'v8-port' || task === 'v8-collector'
  s.az = left || exhaust ? -0.9 : task === 'v8-drive' || task === 'v8-case' ? 0.2 : 0.68
  s.el = task === 'v8-sump' || task === 'v8-piston' ? -0.6 : left ? 0.8 : exhaust ? 0.25 : 0.55
  s.fit()
}

export function v8Selection(task: V8Step) {
  const edit = assemblyStage(task).edits?.find(({ part, field, goal }) => {
    const f = ed.fs.find((f) => f.id === part)
    if (
      !f ||
      (field === 'h' && f.through) ||
      (field === 'size' && (f.finish !== 'chamfer' || f.rim !== 'both'))
    )
      return true
    return (field === 'angle' ? f.revolve?.angle : f[field]) !== goal
  })
  const part = task === 'v8-bore' ? 'pistonB1' : task === 'v8-ribs' ? 'finB1' : edit?.part
  return { part, edit }
}

export function startV8Step(task: V8Step, mode: 'next' | 'open' = 'open') {
  ed.use('select')
  ed.select('')
  ed.excluded = new Set()
  if (ed.compact) ed.sideOpen = false
  // Reviewing an instruction or resuming a paused project only changes the view.
  if (mode === 'next') {
    const changes = modelFor(task).prepare(task, ed.doc)
    if (changes) ed.update(changes)
  }
  const { part } = v8Selection(task)
  if (part && ed.fs.some((f) => f.id === part)) ed.select(part)
  frameAssembly(task)
}
