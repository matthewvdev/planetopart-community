import { courses } from '../src/courseCatalog.ts'
import { labKeys } from '../src/tutorialPart.ts'
import { lesson, titles } from '../src/lessons.ts'
import { checks } from '../src/lessonNotes.ts'

export const activities = [...courses, { id: 'practice', title: 'Skill practice', steps: labKeys }].map(
  (course) => ({
    id: course.id,
    title: course.title,
    steps: course.steps.map((id, i) => {
      const { instruction, success } = lesson(id)
      const [tool, question, answer] = checks[id]
      return { id, index: i + 1, title: titles[id], instruction, success, tool, question, answer }
    }),
  }),
)

// Only recognize the exported catalog and two statuses. Reject extra columns,
// duplicate entries and mixed catalogs. Never display any text from a file.
export function readProgress(text, catalog) {
  if (typeof text !== 'string' || text.length > 131072) throw Error('size')
  const lines = text
    .replace(/^\ufeff/, '')
    .trimEnd()
    .split(/\r\n?|\n/)
  function columns(line) {
    const fields = []
    let i = 0
    while (i < line.length) {
      const quoted = line[i] === '"'
      if (quoted) i++
      let value = '',
        closed = !quoted
      while (i < line.length) {
        const c = line[i]
        if (quoted && c === '"') {
          if (line[i + 1] === '"') {
            value += '"'
            i += 2
            continue
          }
          closed = true
          i++
          break
        }
        if (!quoted && c === ',') break
        if (!quoted && c === '"') throw Error('quote')
        value += c
        i++
      }
      if (!closed || fields.length === 5) throw Error('format')
      fields.push(value)
      if (i === line.length) break
      if (line[i] !== ',' || ++i === line.length) throw Error('format')
    }
    if (fields.length !== 5) throw Error('columns')
    return fields
  }
  if (columns(lines.shift()).join(',') !== 'Activity,Step,Title,Tool,Status') throw Error('header')
  const known = new Map(catalog.map((c) => [c.title, c.steps]))
  if (lines.length !== catalog.reduce((n, c) => n + c.steps.length, 0)) throw Error('count')
  const complete = new Set(),
    seen = new Set()
  for (const line of lines) {
    const [name, number, title, tool, status] = columns(line)
    const step = known.get(name)?.[Number(number) - 1]
    if (
      !step ||
      number !== String(step.index) ||
      step.title !== title ||
      step.tool !== tool ||
      !['Complete', 'Open'].includes(status) ||
      seen.has(step.id)
    )
      throw Error('catalog')
    seen.add(step.id)
    if (status === 'Complete') complete.add(step.id)
  }
  return complete
}

// This is a report count, not a grade. A report has just one first open
// step per activity. No learner ID is present or inferred.
export function summarize(catalog, reports) {
  return catalog.map((c) => {
    const items = c.steps.map((step) => ({ step, done: 0, next: 0 }))
    let complete = 0,
      started = 0
    for (const report of reports) {
      let first = true,
        checks = 0
      for (const cell of items) {
        if (report.has(cell.step.id)) {
          cell.done++
          checks++
        } else if (first) {
          cell.next++
          first = false
        }
      }
      if (first) complete++
      if (checks) started++
    }
    const priority = items.reduce((best, item) => (item.next > best.next ? item : best), items[0])
    return {
      id: c.id,
      title: c.title,
      items,
      priority: priority.step.id,
      started,
      complete,
      total: reports.length,
    }
  })
}

export function totalsCSV(summary, prior) {
  const rows = [['Activity', 'Step', 'Title', 'Tool', 'Reports', 'Complete', 'First open step']]
  if (prior) rows[0].push('Earlier reports', 'Earlier complete', 'Earlier first open step')
  for (const [i, course] of summary.entries()) {
    for (const [j, row] of course.items.entries()) {
      const line = [
        course.title,
        row.step.index,
        row.step.title,
        row.step.tool,
        course.total,
        row.done,
        row.next,
      ]
      if (prior) line.push(prior[i].total, prior[i].items[j].done, prior[i].items[j].next)
      rows.push(line)
    }
  }
  const quote = (x) =>
    '"' +
    String(x)
      .replace(/^(\s*[=+\-@])/, "'$1")
      .replaceAll('"', '""') +
    '"'
  return '\ufeff' + rows.map((row) => row.map(quote).join(',')).join('\r\n') + '\r\n'
}
