import assert from 'node:assert/strict'
import test from 'node:test'
import { chapters, allTasks, progressCsv, practiceGroups, searchLessons } from '../src/curriculum.ts'
import { challenges, checks } from '../src/lessonNotes.ts'
import { courses } from '../src/courseCatalog.ts'
import { labKeys } from '../src/tutorialPart.ts'
import { lesson, titles } from '../src/lessons.ts'

test('every guided action and practice skill has an instruction, hint, success cue and concept check', () => {
  assert.equal(allTasks.length, 98)
  assert.equal(new Set(allTasks).size, 98)
  assert.deepEqual(new Set(allTasks), new Set(Object.keys(checks)))
  for (const t of allTasks) {
    const { title, instruction, hint, success } = lesson(t)
    assert.equal(title, titles[t])
    assert.ok(
      [instruction, hint, success, ...checks[t]].every((x) => x?.trim().length > 1),
      t,
    )
    assert.ok(checks[t][1].endsWith('?'), t)
  }
})
test('chapter bookmarks partition seven guided builds in order and include extension challenges', () => {
  assert.equal(courses.length, 7)
  for (const course of courses) {
    assert.ok(challenges[course.id])
    const rows = chapters(course)
    assert.deepEqual(
      rows.flatMap((c) => c.tasks),
      course.steps,
    )
    for (const row of rows) {
      assert.equal(row.tasks[0], row.first)
      assert.equal(row.tasks.length, row.end - row.start)
      assert.ok(row.start >= 0 && row.title && row.note)
    }
  }
  assert.deepEqual(
    practiceGroups.flatMap((c) => c.tasks),
    labKeys,
  )
  assert.ok(labKeys.every((t) => challenges[t]))
})
test('drawings, decimal dimensions and project-specific tool requests return the right activity', () => {
  for (const [q, t] of [
    ['Ø5 mm', 'measure'],
    ['R2', 'round'],
    ['6.35mm', 'spacing'],
    ['crankpin', 'v8-pin'],
    ['Loft', 'loft'],
    ['watch mirror', 'watch-reflect'],
  ]) {
    assert.equal(searchLessons(q)[0]?.task, t, q)
  }
  assert.ok(searchLessons('5.5 mm').every((h) => h.task !== 'measure'))
  assert.deepEqual(searchLessons('??!  '), [])
  assert.ok(searchLessons('variables', labKeys).every((h) => labKeys.some((t) => h.task === t)))
})
test('local progress exports one static row per task and distinguishes checked work from unopened tasks', () => {
  const csv = progressCsv((t) => t === 'combine' || t === 'v8-pin')
  assert.ok(csv.startsWith('\uFEFF"Activity","Step","Title","Tool","Status"\r\n'))
  assert.equal(csv.trim().split('\r\n').length, 99)
  assert.equal(csv.split('"Complete"').length - 1, 2)
  assert.equal(csv.split('"Open"').length - 1, 96)
  assert.ok(!csv.includes('http'))
  assert.doesNotMatch(csv, /(?:^|,)"[+=@-]/m)
})
