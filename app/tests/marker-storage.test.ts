import assert from 'node:assert/strict'
import { test } from 'node:test'
import { saveLesson, forgetLesson, bookmark, completed, credit, progress } from '../src/lessonProgress.ts'
import { readMarker, writeMarker, temporaryProgress } from '../src/progressStorage.ts'

test('quota preserves an earlier checkpoint, retries persistent storage and cleans up the tab copy', () => {
  const initial = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage')
  const local = new Map<string, string>()
  const tab = new Map<string, string>()
  let denied = true
  const storage = (values: Map<string, string>) => ({
    getItem: (k: string) => values.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (values === local && denied) throw new DOMException('full', 'QuotaExceededError')
      values.set(k, v)
    },
    removeItem: (k: string) => values.delete(k),
    get length() {
      return values.size
    },
    key: (i: number) => [...values.keys()][i] ?? null,
  })
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage(local) })
    Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: storage(tab) })
    const legacy = 'planetopart.lesson.v1'
    local.set(legacy, JSON.stringify({ id: 'old', task: 'outline' }))
    tab.set('other-editor', 'leave alone')
    saveLesson({ id: 'old', task: 'raise' })
    assert.equal(bookmark('old')?.task, 'raise')
    assert.ok(local.has(legacy))
    credit('edge')
    assert.ok(completed('edge'))
    assert.equal(progress().temporary, true)
    assert.equal(tab.size, 3)
    denied = false
    saveLesson({ id: 'old', task: 'recess' })
    assert.equal(bookmark('old')?.task, 'recess')
    assert.ok(!local.has(legacy))
    credit('edge')
    assert.equal(tab.size, 1)
    assert.equal(progress().temporary, false)
    assert.ok(completed('edge'))
    forgetLesson('old')
    assert.equal(bookmark('old'), undefined)
    local.set('selection', 'previous')
    tab.set('planetopart.tab-marker.v1:selection', 'updated')
    assert.equal(readMarker('selection'), 'updated')
    assert.ok(temporaryProgress())
    writeMarker('selection', 'saved')
    assert.equal(readMarker('selection'), 'saved')
    assert.equal(temporaryProgress(), false)
    assert.equal(tab.get('other-editor'), 'leave alone')
  } finally {
    if (initial) Object.defineProperty(globalThis, 'localStorage', initial)
    else Reflect.deleteProperty(globalThis, 'localStorage')
    if (prior) Object.defineProperty(globalThis, 'sessionStorage', prior)
    else Reflect.deleteProperty(globalThis, 'sessionStorage')
  }
})
