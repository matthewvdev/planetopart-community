import test from 'node:test'
import assert from 'node:assert/strict'
import { activities, readProgress, summarize, totalsCSV } from '../scripts/progressData.mjs'
import { progressCsv, allTasks } from '../src/curriculum.ts'

const csv = progressCsv((id) => id.endsWith('-start'))
const parse = (input) => readProgress(input, activities)
const batch = (groups) =>
  summarize(
    activities,
    groups.map((g) => new Set(g)),
  )
const [a, b, c, d] = activities[0].steps.map((s) => s.id)

test('reads all 98 real step records in the export, including reordered rows', () => {
  const records = csv.trim().split('\r\n')
  assert.equal(records.length, 99)
  assert.deepEqual(parse(csv), new Set(allTasks.filter((id) => id.endsWith('-start'))))
  assert.deepEqual(parse([records[0], ...records.slice(1).reverse()].join('\n')), parse(csv))
  assert.deepEqual(parse(progressCsv(() => true)), new Set(allTasks))
  assert.equal(parse(progressCsv(() => false)).size, 0)
  assert.doesNotThrow(() => parse(csv.replaceAll('"Open"', 'Open').replaceAll('\r\n', '\r')))
})

test('rejects mismatched or unsafe inputs as a whole, including duplicate and missing steps', () => {
  const lines = csv.split('\r\n')
  for (const invalid of [
    null,
    '',
    '\0',
    csv.repeat(100),
    csv + 'Different record',
    csv.replace(lines[1], lines[2]),
    csv.replace(lines[2] + '\r\n', ''),
    csv.replace('Key tag', 'My name'),
    csv.replace('Complete', 'Pending'),
    csv.replace('Step', 'Instructor'),
    csv.replace('Open', 'Open","extra'),
    csv.replace('Open', 'Open"'),
    csv.replace('"Open"', 'Open"'),
    csv.replace('Extrude', '=1+1'),
    csv.replace('"1"', '"01"'),
    csv.replace('Raise the tag', '<em>Hello</em>'),
    csv.replace('"Open"', '"Open",'),
  ])
    assert.throws(() => parse(invalid))
})

test('quoted commas and embedded quotes in a future activity title stay within the column', () => {
  const step = { id: 'x', index: 1, title: 'plain text', tool: 'Align' }
  assert.deepEqual(
    readProgress('Activity,Step,Title,Tool,Status\r\n"One, ""two""",1,plain text,Align,Complete', [
      { title: 'One, "two"', steps: [step] },
    ]),
    new Set(['x']),
  )
})
test('counts only one first open step per incomplete report, including partial work out of order', () => {
  const full = batch([[a, b, c, d], [a], [a, c], [a, b, d], [d], []])
  const tag = full[0]
  assert.deepEqual(
    tag.items.map((row) => row.done),
    [4, 2, 2, 3],
  )
  assert.deepEqual(
    tag.items.map((row) => row.next),
    [2, 2, 1, 0],
  )
  assert.deepEqual([tag.total, tag.started, tag.complete, tag.priority], [6, 5, 1, a])
  for (const course of full)
    assert.equal(
      course.items.reduce((n, cell) => n + cell.next, 0),
      course.total - course.complete,
    )
  assert.equal(batch([[a], [a], [a, b, d]])[0].priority, b)
})
test('totals have the same 98-step order for unequal groups and cannot re-enter as learner reports', () => {
  const group = batch([[a, b], [a]]),
    earlier = batch([[a]])
  const saved = totalsCSV(group, earlier)
  const lines = saved.trim().split('\r\n')
  assert.equal(lines.length, 99)
  assert.ok(lines[1].endsWith('"2","2","0","1","1","0"'))
  assert.ok(lines[2].endsWith('"2","1","1","1","0","1"'))
  assert.ok(lines[3].endsWith('"2","0","1","1","0","0"'))
  assert.throws(() => parse(saved))
  assert.throws(() => parse(totalsCSV(group)))
  assert.equal(
    totalsCSV(batch(Array(240).fill([a])))
      .split('\r\n')[2]
      .endsWith('"240","0","240"'),
    true,
  )
})
