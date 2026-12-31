import test from 'node:test'
import assert from 'node:assert/strict'
import { courses, courseFor, sequence } from '../src/courseCatalog.ts'
import { bookmark, completed, credit, forgetLesson, progress, saveLesson } from '../src/lessonProgress.ts'
import { labKeys } from '../src/tutorialPart.ts'

test('completion is idempotent and independent of checkpoints and practice files', () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const values = new Map<string, string>()
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, data: string) => values.set(key, data),
        removeItem: (key: string) => values.delete(key),
      },
    })
    const tag = courseFor('tag-start')!
    const all = [...courses.flatMap((c) => c.steps), ...labKeys]
    assert.equal(new Set(all).size, all.length)
    assert.deepEqual(
      courses.map((c) => c.id),
      ['tag', 'tray', 'spacer', 'gears', 'controller', 'watch', 'v8'],
    )
    assert.equal(labKeys.length, 15)
    assert.deepEqual(sequence('export').at(-1), 'export')
    for (const task of all) {
      saveLesson({ id: 'scratch', task, paused: true })
      assert.equal(bookmark('scratch')?.task, task)
      assert.equal(completed(task), false)
    }
    credit('tag-bevel')
    credit('tag-bevel')
    credit('spacing')
    credit('spacing')
    forgetLesson('scratch')
    assert.equal(completed('tag-bevel'), true)
    assert.equal(completed('tag-hole'), false)
    assert.deepEqual(progress(), { builds: 0, practice: 1, temporary: false })
    tag.steps.forEach(credit)
    saveLesson({ id: 'new', task: 'tag-start' })
    assert.deepEqual(progress(), { builds: 1, practice: 1, temporary: false })
    all.forEach(credit)
    assert.deepEqual(progress(), { builds: courses.length, practice: 15, temporary: false })
    values.clear()
    assert.equal(progress().practice, 0)
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw Error('private')
      },
    })
    credit('edge')
    assert.deepEqual(progress(), { builds: 0, practice: 1, temporary: true })
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})
