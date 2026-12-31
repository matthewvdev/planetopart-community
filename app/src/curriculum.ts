import { courseFor, courses, type Course } from './courseCatalog.ts'
import { checkpointOrder, labKeys, type Task } from './tutorialPart.ts'
import { checks } from './lessonNotes.ts'
import { lesson, titles } from './lessons.ts'

// Chapter starts are stable step IDs, so rearranging a step cannot corrupt a bookmark.
type Chapter = readonly [first: Task, title: string, note: string]
const projects: Partial<Record<Course['id'], readonly Chapter[]>> = {
  controller: checkpointOrder,
  watch: [
    ['watch-outline', 'Case and dial', 'Circle, recess and separate dial'],
    ['watch-paint', 'Open-heart window', 'Body color, through cuts and a wheel pattern'],
    ['watch-index', 'Hour and minute marks', 'Two circular patterns around one axis'],
    ['watch-hour-hand', 'Hands and pivot', 'Stack and rotate separate bodies'],
    ['watch-winder', 'Crown and lugs', 'Side plane, union and mirror'],
    ['watch-strap', 'Strap and sizing holes', 'Mirror a band and repeat a through cut'],
  ],
  v8: [
    ['v8-pin', 'Crankshaft and pistons', 'Crankpin, rod clearance and a shared bore'],
    ['v8-eight', 'Block and cylinder head', 'Shaft lengths, through cuts and linked ribs'],
    ['v8-port', 'Intake, exhaust and drive', 'Revolved pipes, bank spacing and a belt opening'],
  ],
}
export function chapters(course: Course) {
  const rows = projects[course.id] ?? [[course.steps[0], course.title, course.description] as const]
  const index = (id: Task) => course.steps.findIndex((t) => t === id)
  return rows.map(([first, title, note], i) => {
    const start = index(first)
    const end = rows[i + 1] ? index(rows[i + 1][0]) : course.steps.length
    return { first, title, note, start, end, tasks: course.steps.slice(start, end) }
  })
}
export const practiceGroups = [
  { title: 'Solids and sketches', tasks: labKeys.slice(0, 4) },
  { title: 'Shape and fit', tasks: labKeys.slice(4, 8) },
  { title: 'Detail and control', tasks: labKeys.slice(8, 12) },
  { title: 'Profiles and spacing', tasks: labKeys.slice(12) },
]
export const allTasks: Task[] = [...courses.flatMap((c) => c.steps), ...labKeys]
// Match CAD notation as entered on a drawing. Keep decimals together so
// "5 mm" cannot silently match a counterbore of 15 mm or a slot of 5.5 mm.
const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[ø⌀]/g, ' diameter ')
    .replace(/\br(?=\d)/g, ' radius ')
    .replace(/(\d)(?=mm\b)/g, '$1 ')
    .replace(/\bmillimet(?:er|re)s?\b/g, 'mm')
    .replace(/\b(radius|diameter) (?:to|is|of) (?=\d)/g, '$1 ')
    .replace(/[×]/g, ' x ')
    .match(/\d+(?:\.\d+)?|[a-z]+[0-9]*/g)
    ?.join(' ') || ''
const match = (phrase: string, term: string) =>
  /^\d/.test(term) ? (' ' + phrase + ' ').includes(' ' + term + ' ') : phrase.includes(term)
export function searchLessons(query: string, tasks: readonly Task[] = allTasks) {
  const phrase = normalize(query)
  if (!phrase) return []
  const terms = [...new Set(phrase.split(' '))]
  return tasks
    .map((task) => {
      const course = courseFor(task)
      const { instruction, hint } = lesson(task)
      const [tool, question, answer] = checks[task]
      const label = normalize([titles[task], tool, course?.title ?? 'Skill practice'].join(' '))
      const detail = normalize([instruction, hint].join(' '))
      const extra = normalize(question + ' ' + answer)
      const score = terms.reduce(
        (n, term) => n + (match(label, term) ? 4 : match(detail, term) ? 2 : match(extra, term) ? 1 : -10000),
        0,
      )
      return { task, course, score: score + (match(label, phrase) ? 8 : match(detail, phrase) ? 5 : 0) }
    })
    .filter((hit) => hit.score > 0)
    .sort((a, b) => b.score - a.score)
}

// Only catalog labels and checked steps leave the device in this opt-in export.
// Project names, account information and drawing geometry are deliberately absent.
export function progressCsv(completed: (task: Task) => boolean) {
  const rows = [
    ['Activity', 'Step', 'Title', 'Tool', 'Status'],
    ...allTasks.map((task) => {
      const course = courseFor(task)
      return [
        course?.title ?? 'Skill practice',
        String((course?.steps ?? labKeys).findIndex((t) => t === task) + 1),
        titles[task],
        checks[task][0],
        completed(task) ? 'Complete' : 'Open',
      ]
    }),
  ]
  return (
    '\uFEFF' +
    rows.map((row) => row.map((v) => '"' + v.replaceAll('"', '""') + '"').join(',')).join('\r\n') +
    '\r\n'
  )
}
