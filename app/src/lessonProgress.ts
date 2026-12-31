import { guidedStep, courses } from './courseCatalog.ts'
import { readMarker, writeMarker, temporaryProgress } from './progressStorage.ts'
import { libraryId } from './libraryId.ts'
import { isLab, labKeys, type Task, type Session } from './tutorialPart.ts'

// Save each bookmark alongside its own local design. Opening a practice link in
// a second tab must never replace the unfinished controller in the first one.
const older = 'planetopart.lesson.v1'
const key = (id: string) => 'planetopart.lesson.v2:' + id
function decode(data: string | null, id: string): Session | undefined {
  if (!data) return
  try {
    const item = JSON.parse(data)
    if (item?.id !== id || !(guidedStep(item.task) || isLab(item.task))) return
    return {
      id,
      task: item.task,
      compact: item.compact === true,
      paused: item.paused === true,
      events: Array.isArray(item.events) ? item.events.filter((e: unknown) => typeof e === 'string') : [],
    }
  } catch {
    return
  }
}

export function bookmark(id: string): Session | undefined {
  return decode(readMarker(key(id)), id) || decode(readMarker(older), id)
}

export function saveLesson(s: Session) {
  const persistent = writeMarker(key(s.id), JSON.stringify(s))
  if (persistent && decode(readMarker(older), s.id)) writeMarker(older, null)
}

export function forgetLesson(id: string) {
  writeMarker(key(id), null)
  if (decode(readMarker(older), id)) writeMarker(older, null)
}

// Completion belongs to the learner, not the practice file. Per-step keys let
// independent tabs finish different steps without overwriting one another.
const prefix = libraryId + '.learn.completed.v1:'
export function credit(task: Task) {
  writeMarker(prefix + task, '1')
}

export function completed(task: Task) {
  return readMarker(prefix + task) === '1'
}

export function progress() {
  return {
    builds: courses.filter((c) => c.steps.every(completed)).length,
    practice: labKeys.filter(completed).length,
    temporary: temporaryProgress(),
  }
}
