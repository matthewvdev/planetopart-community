import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bookmark, saveLesson, forgetLesson } from '../src/lessonProgress.ts'
import { practiceRing } from '../src/tutorialPart.ts'
import { type Feature } from '../src/model.ts'
import { circle } from '../src/sketchTools.ts'
import { findRegions, regionAt } from '../src/regions.ts'
import { joinProfile } from '../src/profileOutlines.ts'

test('Resume a legacy controller and a practice design independently, including checked events', () => {
  const data = new Map<string, string>()
  const initial = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => data.set(k, v),
        removeItem: (k: string) => data.delete(k),
      },
    })
    const legacy = 'planetopart.lesson.v1'
    data.set(legacy, JSON.stringify({ id: 'case', task: 'close', paused: true }))
    saveLesson({ id: 'trial', task: 'fit', events: ['fit'] })
    assert.equal(bookmark('case')?.paused, true)
    assert.deepEqual(bookmark('trial')?.events, ['fit'])
    saveLesson({ id: 'case', task: 'raise' })
    assert.ok(!data.has(legacy))
    forgetLesson('trial')
    assert.equal(bookmark('trial'), undefined)
    assert.equal(bookmark('case')?.task, 'raise')
    for (const value of ['invalid', '{"task":"missing","id":"case"}', '{"id":"other","task":"triangle"}']) {
      data.set('planetopart.lesson.v2:case', value)
      assert.equal(bookmark('case'), undefined)
    }
    data.clear()
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get: () => {
        throw Error('Disabled')
      },
    })
    saveLesson({ id: 'local', task: 'ring', compact: true })
    assert.equal(bookmark('local')?.task, 'ring')
    forgetLesson('local')
    assert.equal(bookmark('local'), undefined)
  } finally {
    if (initial) Object.defineProperty(globalThis, 'localStorage', initial)
    else Reflect.deleteProperty(globalThis, 'localStorage')
  }
})
test('The ring lesson checks the inner radius and center in addition to outer size', () => {
  function part(r: number, x = 0) {
    const areas = findRegions([circle([0, 0], 20, 'outside'), circle([x, 0], r, 'inside')])
    return joinProfile([regionAt(areas, [-15, 0])!]) as Feature
  }
  assert.ok(practiceRing(part(10)))
  assert.ok(!practiceRing(part(9)))
  assert.ok(!practiceRing(part(10, 1)))
  assert.ok(!practiceRing({ ...part(10), outlines: undefined }))
  assert.ok(!practiceRing({ ...part(10), d: 38 }))
})
