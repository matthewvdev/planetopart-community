import { ed } from './store'
import { frameWatch } from './watchView'
import { type WatchStep } from './watchSteps.ts'
import { seeds, watchDone, watchPart, watchProfiles } from './watchModel.ts'

// The lesson only frames the model and selects the workpiece. Shape creation,
// dimensions and operations belong to the same tools as an unguided project.
export function startWatchStep(task: WatchStep) {
  ed.use('select')
  ed.select('')
  ed.excluded = new Set()
  ed.keepDrawing = false
  if (ed.compact) ed.sideOpen = false
  const f = watchPart(task, ed.doc)
  const p = watchProfiles[task]
  if (!watchDone(task, ed.doc)) {
    const seed = task in seeds ? watchPart(seeds[task as keyof typeof seeds], ed.doc) : undefined
    const support = p?.from && watchPart(p.from, ed.doc)
    const selected = task === 'watch-reflect' && ed.fs.length === 91 ? f : (seed ?? f ?? support)
    if (selected) ed.select(selected.id)
  }
  if (task === 'watch-outline' && !ed.fs.length) {
    ed.stage?.reset(true)
    return
  }
  if (['watch-reflect-strap', 'watch-hole', 'watch-hole-row', 'watch-strap'].includes(task))
    return frameWatch('straps')
  if (['watch-wheel-bore', 'watch-rotor', 'watch-jewel', 'watch-wheel-pattern'].includes(task))
    return frameWatch('movement')
  frameWatch()
}
